import logging
import time

import httpx
import jwt
from fastapi import HTTPException, Header
from .config import settings

log = logging.getLogger("edupulse.ai")

SESSION_CHECK_SECONDS = 15  # a logout reaches the AI engine within this time
ENDED_CODES = {"SESSION_ENDED", "ACCOUNT_INACTIVE"}  # the API's answers for a logout and a deactivated account
_open_sessions: dict[str, float] = {}  # login session id -> time until which it counts as open


def _session_ended(authorization: str, session_id: str) -> bool:
    """
    Asks the Feham API whether the login session of this access token is over (logged out, account deactivated).
    In every other case (the API cannot be reached, or does not know the account) the token's own expiry, at most
    15 minutes, decides, as it did before this check.
    """
    now = time.monotonic()
    if _open_sessions.get(session_id, 0) > now:
        return False
    try:
        response = httpx.get(
            f"{settings.EDUPULSE_API_URL.rstrip('/')}/auth/me", headers={"Authorization": authorization}, timeout=5,
        )
    except httpx.HTTPError as exc:
        log.warning("Login session could not be checked: %s", type(exc).__name__)
        return False
    if response.status_code == 401:
        try:
            code = response.json().get("code")
        except (ValueError, AttributeError):
            code = None
        return code in ENDED_CODES
    if response.is_success:
        if len(_open_sessions) > 1000:
            for key in [k for k, until in list(_open_sessions.items()) if until <= now]:
                _open_sessions.pop(key, None)
        _open_sessions[session_id] = now + SESSION_CHECK_SECONDS
    return False


def _decode(authorization: str):
    scheme, _, token = authorization.partition(" ")
    if scheme != "Bearer" or not token:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")


def verify_token(authorization: str = Header(...)):
    """
    Accepts only ACCESS tokens issued by the server (a refresh token has type "refresh") whose login session is
    still open. A plain function on purpose: FastAPI runs it in a worker thread, so the check blocks nobody else.
    """
    payload = _decode(authorization)
    if payload.get("type") != "access":
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    if payload.get("sid") and _session_ended(authorization, str(payload["sid"])):
        raise HTTPException(status_code=401, detail="You have logged out. Please log in again.")
    return payload


def require_ai(*features: str):
    """
    AI permission check (spec v2 Phase 13). The server issues a short-lived token of type "ai" naming the one AI
    feature the user may use right now, after checking the Super Admin's AI settings for their role. Ordinary
    access tokens are refused, so the AI settings cannot be bypassed by calling the AI engine directly.
    """
    def dependency(authorization: str = Header(...)):
        payload = _decode(authorization)
        if payload.get("type") != "ai":
            raise HTTPException(status_code=401, detail="Invalid or expired token")
        if payload.get("ai") not in features:
            raise HTTPException(status_code=403, detail={"error": "This AI feature is not enabled for you.", "code": "AI_DISABLED"})
        return payload
    return dependency
