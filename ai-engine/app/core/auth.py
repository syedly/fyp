import jwt
from fastapi import HTTPException, Header
from .config import settings


def verify_token(authorization: str = Header(...)):
    """Accepts only ACCESS tokens issued by the server (a refresh token has type "refresh")."""
    scheme, _, token = authorization.partition(" ")
    if scheme != "Bearer" or not token:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    try:
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    if payload.get("type") != "access":
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    return payload
