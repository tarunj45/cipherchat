"""Render the Synapse configuration from environment and keep stable server secrets."""

import json
import os
import re
import secrets
import subprocess
from pathlib import Path


def server_settings() -> tuple[str, str, str]:
    name = os.environ.get("MATRIX_SERVER_NAME", "localhost")
    public_url = os.environ.get("MATRIX_PUBLIC_URL", "http://127.0.0.1:8008/")
    jwt_secret = os.environ.get("MATRIX_JWT_SECRET", "")
    if not re.fullmatch(r"[a-z0-9]+(?:[.-][a-z0-9]+)*", name):
        raise SystemExit("MATRIX_SERVER_NAME must be a lowercase hostname.")
    if not public_url.startswith("https://") and name != "localhost":
        raise SystemExit("MATRIX_PUBLIC_URL must use HTTPS outside local development.")
    if len(jwt_secret.encode()) < 32:
        raise SystemExit("MATRIX_JWT_SECRET requires at least 32 bytes of random data.")
    return name, public_url, jwt_secret


def database_config(name: str) -> dict:
    if name == "localhost" and not os.environ.get("MATRIX_DATABASE_HOST"):
        return {"name": "sqlite3", "args": {"database": "/data/homeserver.db"}}

    fields = {key: os.environ.get(f"MATRIX_DATABASE_{variable}") for key, variable in {
        "user": "USER", "password": "PASSWORD", "database": "NAME", "host": "HOST",
    }.items()}
    if not all(fields.values()):
        raise SystemExit("Synapse requires a dedicated Postgres database in production.")
    return {"name": "psycopg2", "args": {
        **fields, "port": int(os.environ.get("MATRIX_DATABASE_PORT", "5432")),
        "sslmode": os.environ.get("MATRIX_DATABASE_SSLMODE", "require"), "cp_min": 1, "cp_max": 8,
    }}


def write_private(path: Path, content: str) -> None:
    temporary = path.with_suffix(".new")
    temporary.unlink(missing_ok=True)
    descriptor = os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        handle.write(content)
    temporary.replace(path)


def configure(data: Path) -> None:
    name, public_url, jwt_secret = server_settings()
    identity_path = data / "instance.json"
    initialized = identity_path.exists()
    identity = json.loads(identity_path.read_text()) if initialized else {
        "server_name": name, "macaroon_secret_key": secrets.token_urlsafe(48),
        "form_secret": secrets.token_urlsafe(48),
    }
    if name != identity["server_name"]:
        raise SystemExit("MATRIX_SERVER_NAME must match this data volume's original name.")

    settings = {
        **identity, "public_baseurl": public_url.rstrip("/") + "/", "report_stats": False,
        "signing_key_path": "/data/homeserver.signing.key", "media_store_path": "/data/media",
        "database": database_config(name), "enable_registration": False, "allow_guest_access": False,
        "password_config": {"enabled": False}, "trusted_key_servers": [],
        "federation_domain_whitelist": [], "allow_public_rooms_over_federation": False,
        "allow_public_rooms_without_auth": False, "url_preview_enabled": False,
        "max_upload_size": "10M", "nonrefreshable_access_token_lifetime": "7d",
        "rc_login": {"address": {"per_second": 0.5, "burst_count": 20}},
        "listeners": [{
            "port": 8008, "tls": False, "type": "http", "x_forwarded": name != "localhost",
            "resources": [{"names": ["client"], "compress": False}],
        }],
        "jwt_config": {
            "enabled": True, "secret": jwt_secret, "algorithm": "HS256", "issuer": "cipherchat-api",
            "audiences": ["cipherchat-matrix"], "display_name_claim": "name",
        },
    }
    if not initialized:
        write_private(identity_path, json.dumps(identity))
    write_private(data / "homeserver.yaml", json.dumps(settings))
    if getattr(os, "getuid", lambda: -1)() == 0:
        owner = (int(os.environ.get("UID", "991")), int(os.environ.get("GID", "991")))
        for path in (data, identity_path, data / "homeserver.yaml"):
            os.chown(path, *owner)


if __name__ == "__main__":
    configure(Path("/data"))
    if not Path("/data/homeserver.signing.key").exists():
        command = ["/usr/local/bin/python3", "-m", "synapse.app.homeserver", "--config-path", "/data/homeserver.yaml", "--generate-keys"]
        if os.getuid() == 0:
            command = ["/usr/sbin/gosu", f"{os.environ.get('UID', '991')}:{os.environ.get('GID', '991')}", *command]
        subprocess.run(command, check=True)
    os.execv("/usr/local/bin/python3", ["python3", "/start.py", "run"])
