import jwt
from fastapi import HTTPException, Header
from .config import settings


def _decode(authorization: str):
    scheme, _, token = authorization.partition(" ")
    if scheme != "Bearer" or not token:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")


def verify_token(authorization: str = Header(...)):
    """Accepts only ACCESS tokens issued by the server (a refresh token has type "refresh")."""
    payload = _decode(authorization)
    if payload.get("type") != "access":
        raise HTTPException(status_code=401, detail="Invalid or expired token")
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
