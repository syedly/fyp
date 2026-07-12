# 03 — Auth & RBAC (JWT)

## Token strategy

Two tokens, both JWTs, signed with **HS256** using a single shared secret (`JWT_SECRET`) so both `server` and `ai-engine` can independently verify a token without calling each other.

| Token | Lifetime | Storage | Purpose |
|---|---|---|---|
| Access token | 15 minutes | Kept in memory on the client (React state/context), never localStorage | Sent as `Authorization: Bearer <token>` on every API call |
| Refresh token | 7 days | httpOnly, secure, sameSite=strict cookie | Used only to mint a new access token via `/api/auth/refresh` |

httpOnly cookies are used for the refresh token specifically so client-side JS (and any injected XSS payload) cannot read it. The access token lives in memory only, so a page refresh requires one silent call to `/api/auth/refresh` on app load to re-establish the session.

## Token payload

```json
{
  "sub": "<userId>",
  "role": "Student" | "Teacher",
  "iat": 1234567890,
  "exp": 1234568790
}
```

Keep the payload minimal. Do not put email, name, or anything else mutable into the token — if a Teacher demotes a Student's role mid-session, you want the next token refresh to pick up the change, not have a stale role cached in an old token for days.

## Registration flow

1. `POST /api/auth/register` — body: `{ name, email, password, role }`
2. Server validates email uniqueness, hashes password with bcrypt (cost factor 12), creates `User` document.
3. Server issues access token + refresh token immediately (auto-login on register), sets refresh token as httpOnly cookie, returns access token + user object in response body.

## Login flow

1. `POST /api/auth/login` — body: `{ email, password }`
2. Server looks up user by email, compares password with `bcrypt.compare`.
3. On success: generate new access token + refresh token. Hash the refresh token (e.g. SHA-256) and store that hash in `User.refreshTokenHash` — this lets you revoke a single session by clearing the field, without needing a separate token blacklist collection.
4. Set refresh token as httpOnly cookie, return access token in response body.

## Refresh flow

1. `POST /api/auth/refresh` — no body, relies on the httpOnly cookie.
2. Server reads refresh token from cookie, verifies signature and expiry, looks up the user, hashes the incoming token and compares against `User.refreshTokenHash`.
3. If it matches: issue a new access token (and, for rotation, a new refresh token — replace the cookie and the stored hash). If it doesn't match: the token may have been stolen/reused — reject and force re-login.

## Logout flow

1. `POST /api/auth/logout` — clears the refresh token cookie and sets `User.refreshTokenHash = null`, invalidating that refresh token server-side immediately.

## Express middleware

```js
// middleware/auth.js
function requireAuth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET); // { sub, role, iat, exp }
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// middleware/rbac.js
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden for this role' });
    }
    next();
  };
}
```

Usage on a route: `router.post('/courses', requireAuth, requireRole('Teacher'), createCourse)`.

## FastAPI-side verification (no callback to Node)

```python
# ai-engine/app/core/auth.py
import jwt
from fastapi import HTTPException, Header

JWT_SECRET = settings.JWT_SECRET  # same value as Node's JWT_SECRET, shared via env

def verify_token(authorization: str = Header(...)):
    token = authorization.replace("Bearer ", "")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        return payload  # { sub, role, iat, exp }
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
```

Use this as a FastAPI dependency on every route (`Depends(verify_token)`), including the chatbot streaming endpoint, since the client calls `ai-engine` directly for that one route.

## Why HS256 + shared secret instead of RS256

RS256 (public/private keypair) would let `ai-engine` verify tokens without ever knowing a secret that could mint new tokens — more secure in a zero-trust setup. Given both services are first-party and deployed together here, HS256 with a shared secret distributed via environment variables is simpler and sufficient. If `ai-engine` is ever exposed to third-party integrations, revisit this and switch to RS256.

## Password requirements (enforce server-side, not just client-side)

Minimum 8 characters, at least one letter and one number. Reject common passwords via a basic denylist if you want to go further, but this is not required for the MVP.
