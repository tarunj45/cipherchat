import json
import os
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID

import jwt
from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, StringConstraints


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = build_opener(NoRedirect())
app = FastAPI(title="CipherChat API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.environ.get(
        "WEB_ORIGINS", "http://127.0.0.1:5173"
    ).split(",") if origin.strip()],
    allow_methods=["GET", "PUT", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

bearer = HTTPBearer(auto_error=False)
Username = Annotated[str, StringConstraints(pattern=r"^[a-z0-9_]{3,24}$")]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Username
    display_name: DisplayName


def require_token(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> str:
    if credentials is None:
        raise HTTPException(401, "Sign in to continue.", headers={"WWW-Authenticate": "Bearer"})
    return credentials.credentials


def supabase_config() -> tuple[str, str]:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "")
    if not url or not key:
        raise HTTPException(503, "Account service is unavailable.")
    return url, key


def profile_request(token: str, path: str, data: dict | None = None) -> Any:
    url, public_key = supabase_config()
    return account_request(url, public_key, token, f"rest/v1/{path}", data)


def account_request(url: str, public_key: str, token: str, path: str, data: dict | None = None) -> Any:
    request = Request(
        f"{url}/{path}",
        data=json.dumps(data).encode() if data is not None else None,
        headers={
            "apikey": public_key,
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with opener.open(request, timeout=6) as upstream:
            return None if upstream.status == 204 else json.load(upstream)
    except HTTPError as error:
        try:
            if error.code == 401:
                raise HTTPException(401, "Your session has expired.", headers={"WWW-Authenticate": "Bearer"}) from None
            if error.code == 403:
                raise HTTPException(403, "Access denied.") from None
            if error.code == 409 and data is not None:
                raise HTTPException(409, "This username is already taken.") from None
            if error.code == 429:
                raise HTTPException(429, "Too many requests. Try again shortly.") from None
        finally:
            error.close()
        raise HTTPException(502, "Could not complete the profile request.") from None
    except (URLError, TimeoutError, ValueError):
        raise HTTPException(502, "Could not reach the account service.") from None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready")
def ready() -> dict[str, str]:
    supabase_config()
    matrix_config()
    return {"status": "configured"}


@app.get("/api/v1/profile", response_model=Profile | None)
def read_profile(token: Annotated[str, Depends(require_token)], response: Response):
    response.headers["Cache-Control"] = "no-store"
    rows = profile_request(token, "profiles?select=username,display_name&limit=1")
    return rows[0] if rows else None


@app.put("/api/v1/profile", response_model=Profile)
def save_profile(profile: Profile, token: Annotated[str, Depends(require_token)], response: Response):
    response.headers["Cache-Control"] = "no-store"
    return profile_request(token, "rpc/save_profile", {
        "requested_username": profile.username,
        "requested_display_name": profile.display_name,
    })


class DirectoryLookup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: Username


class DirectoryResult(Profile):
    matrix_id: str


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")
    discoverable: bool


@app.get("/api/v1/preferences", response_model=Preferences | None)
def read_preferences(token: Annotated[str, Depends(require_token)], response: Response):
    response.headers["Cache-Control"] = "no-store"
    rows = profile_request(token, "profiles?select=discoverable&limit=1")
    return rows[0] if rows else None


@app.put("/api/v1/preferences", response_model=Preferences)
def save_preferences(body: Preferences, token: Annotated[str, Depends(require_token)], response: Response):
    response.headers["Cache-Control"] = "no-store"
    preferences = profile_request(token, "rpc/set_profile_discoverable", {"visible": body.discoverable})
    if preferences is None:
        raise HTTPException(409, "Save your profile first.")
    return preferences


class MatrixSession(BaseModel):
    user_id: str
    device_id: str
    access_token: str


DeviceId = Annotated[str, StringConstraints(pattern=r"^[A-F0-9]{32}$")]


class DeviceSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device_id: DeviceId


def matrix_localpart(user_id: str) -> str:
    return f"u_{UUID(user_id).hex}"


def matrix_config() -> tuple[str, str, str]:
    origin = os.environ.get("MATRIX_URL", "").rstrip("/")
    server_name = os.environ.get("MATRIX_SERVER_NAME", "")
    secret = os.environ.get("MATRIX_JWT_SECRET", "")
    if not origin or not server_name or len(secret.encode()) < 32:
        raise HTTPException(503, "Messaging service is not configured.")
    return origin, server_name, secret


def require_active_device(token: str, device_id: str) -> None:
    rows = profile_request(token, f"revoked_messaging_devices?select=device_id&device_id=eq.{device_id}&limit=1")
    if rows:
        raise HTTPException(403, "This messaging device has been revoked.")


@app.post("/api/v1/directory", response_model=DirectoryResult | None)
def directory(body: DirectoryLookup, token: Annotated[str, Depends(require_token)], response: Response):
    response.headers["Cache-Control"] = "no-store"
    _, server_name, _ = matrix_config()
    result = profile_request(token, "rpc/find_messaging_contact", {"requested_username": body.username})
    if result is None:
        return None
    return DirectoryResult(
        username=result["username"], display_name=result["display_name"],
        matrix_id=f"@{matrix_localpart(result['user_id'])}:{server_name}",
    )


@app.post("/api/v1/messaging/session", response_model=MatrixSession)
def messaging_session(body: DeviceSessionRequest, token: Annotated[str, Depends(require_token)], response: Response):
    response.headers["Cache-Control"] = "no-store"
    matrix_url, server_name, secret = matrix_config()
    supabase_url, public_key = supabase_config()
    account = account_request(supabase_url, public_key, token, "auth/v1/user")
    localpart = matrix_localpart(account["id"])
    require_active_device(token, body.device_id)
    profiles = profile_request(token, "profiles?select=display_name&limit=1")
    if not profiles:
        raise HTTPException(409, "Save a profile before opening messaging.")
    now = datetime.now(timezone.utc)
    assertion = jwt.encode({
        "sub": localpart, "name": profiles[0]["display_name"],
        "iss": "cipherchat-api", "aud": "cipherchat-matrix", "iat": now,
        "exp": now + timedelta(seconds=30),
    }, secret, algorithm="HS256")
    request = Request(f"{matrix_url}/_matrix/client/v3/login", data=json.dumps({
        "type": "org.matrix.login.jwt", "token": assertion,
        "device_id": body.device_id, "initial_device_display_name": "CipherChat browser",
    }).encode(), headers={"Content-Type": "application/json", "Accept": "application/json"})
    try:
        with opener.open(request, timeout=65) as upstream:
            session = MatrixSession.model_validate(json.load(upstream))
    except (HTTPError, URLError, TimeoutError, ValueError):
        raise HTTPException(502, "Could not start an encrypted messaging session.") from None
    if session.user_id != f"@{localpart}:{server_name}" or session.device_id != body.device_id:
        raise HTTPException(502, "The messaging service returned an unexpected identity.")
    require_active_device(token, body.device_id)
    profile_request(token, "rpc/mark_messaging_enabled", {})
    return session


@app.delete("/api/v1/messaging/devices/{device_id}", status_code=204)
def revoke_device(device_id: DeviceId, token: Annotated[str, Depends(require_token)]):
    matrix_url, server_name, _ = matrix_config()
    admin_token = os.environ.get("MATRIX_ADMIN_TOKEN", "")
    admin_url = (os.environ.get("MATRIX_ADMIN_URL") or matrix_url).rstrip("/")
    if not admin_token:
        raise HTTPException(503, "Remote device management is unavailable.")
    supabase_url, public_key = supabase_config()
    account = account_request(supabase_url, public_key, token, "auth/v1/user")
    matrix_id = quote(f"@{matrix_localpart(account['id'])}:{server_name}", safe="")
    try:
        profile_request(token, "revoked_messaging_devices", {"device_id": device_id})
    except HTTPException as failure:
        if failure.status_code != 409:
            raise

    request = Request(
        f"{admin_url}/_synapse/admin/v2/users/{matrix_id}/devices/{device_id}", method="DELETE",
        headers={"Authorization": f"Bearer {admin_token}", "Accept": "application/json"},
    )
    delete_upstream(request, "Could not revoke that device. Try again.")
    return Response(status_code=204)


def recently_verified_email(token: str, user_id: str) -> bool:
    # Only call after Supabase Auth has validated this exact token and returned the user.
    try:
        claims = jwt.decode(token, options={"verify_signature": False})
    except jwt.InvalidTokenError:
        return False
    now = datetime.now(timezone.utc).timestamp()
    methods = claims.get("amr", [])
    return claims.get("sub") == user_id and isinstance(methods, list) and any(
        isinstance(method, dict) and method.get("method") in {"otp", "magiclink"}
        and isinstance(method.get("timestamp"), (int, float)) and 0 <= now - method["timestamp"] <= 300
        for method in methods
    )


def delete_upstream(request: Request, unavailable: str) -> None:
    try:
        with opener.open(request, timeout=8):
            pass
    except HTTPError as failure:
        with failure:
            if failure.code != 404:
                raise HTTPException(502, unavailable) from None
    except (URLError, TimeoutError):
        raise HTTPException(502, unavailable) from None


@app.delete("/api/v1/account", status_code=204)
def delete_account(token: Annotated[str, Depends(require_token)]):
    matrix_url, server_name, _ = matrix_config()
    admin_token = os.environ.get("MATRIX_ADMIN_TOKEN", "")
    admin_key = os.environ.get("SUPABASE_ADMIN_KEY", "")
    if not admin_token or not admin_key:
        raise HTTPException(503, "Account deletion is unavailable on this deployment.")
    supabase_url, public_key = supabase_config()
    account = account_request(supabase_url, public_key, token, "auth/v1/user")
    user_id = str(UUID(account["id"]))
    if not recently_verified_email(token, user_id):
        raise HTTPException(403, "Verify a fresh email code to delete your account.")
    matrix_id = quote(f"@{matrix_localpart(user_id)}:{server_name}", safe="")
    admin_url = (os.environ.get("MATRIX_ADMIN_URL") or matrix_url).rstrip("/")
    delete_upstream(Request(f"{admin_url}/_synapse/admin/v1/deactivate/{matrix_id}",
        data=b'{"erase":true}', headers={"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}),
        "Could not deactivate messaging. Try again.")
    headers = {"apikey": admin_key, "Content-Type": "application/json"}
    if not admin_key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {admin_key}"
    delete_upstream(Request(f"{supabase_url}/auth/v1/admin/users/{user_id}", method="DELETE",
        data=b'{"should_soft_delete":false}', headers=headers), "Messaging was deactivated. Retry to finish deleting the account.")
    return Response(status_code=204)
