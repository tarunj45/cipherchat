"""Promote loopback test configuration without exposing development service credentials."""

import json
import os
import secrets
import subprocess
from pathlib import Path


def main() -> None:
    config = json.loads(subprocess.check_output(["supabase", "status", "-o", "json"], text=True))
    publishable = config.get("PUBLISHABLE_KEY") or config.get("ANON_KEY")
    url = config.get("API_URL")
    if not publishable or not url or "127.0.0.1" not in url:
        raise SystemExit("Expected a locally running Supabase stack.")
    jwt_secret = secrets.token_urlsafe(48)
    print(f"::add-mask::{jwt_secret}")
    print(f"::add-mask::{publishable}")
    environment = {
        "SUPABASE_URL": url, "SUPABASE_PUBLISHABLE_KEY": publishable,
        "VITE_SUPABASE_URL": url, "VITE_SUPABASE_PUBLISHABLE_KEY": publishable,
        "MATRIX_SERVER_NAME": "localhost", "MATRIX_JWT_SECRET": jwt_secret,
        "MATRIX_URL": "http://127.0.0.1:8008", "VITE_MATRIX_URL": "http://127.0.0.1:8008",
        "VITE_API_URL": "http://127.0.0.1:8787", "WEB_ORIGINS": "http://127.0.0.1:5173",
    }
    with Path(os.environ["GITHUB_ENV"]).open("a", encoding="utf-8") as handle:
        for key, value in environment.items():
            handle.write(f"{key}={value}\n")


if __name__ == "__main__":
    main()
