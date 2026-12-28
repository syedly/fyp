"""SSRF URL checks, the chat rate limiter and the access-token type check. No network: DNS is faked."""
import socket

import jwt
import pytest
from fastapi import HTTPException

from app.core import auth
from app.core.auth import require_ai, verify_token
from app.core.config import settings
from app.core.errors import AIError
from app.core.rate_limit import RateLimiter
from app.services.url_scraper import check_url, is_public_ip


def resolver(*ips):
    def fake(host, port, proto=0):
        return [(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM, proto, "", (ip, port)) for ip in ips]
    return fake


@pytest.mark.parametrize("ip", [
    "127.0.0.1", "10.0.0.1", "172.16.5.4", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1",
    "224.0.0.1", "240.0.0.1", "::1", "fe80::1%12", "fc00::1", "::ffff:127.0.0.1", "ff02::1",
])
def test_blocked_addresses(ip):
    assert not is_public_ip(ip)
    with pytest.raises(AIError) as exc:
        check_url("http://example.test/", resolve=resolver(ip))
    assert (exc.value.status, exc.value.code) == (422, "INVALID_URL")


def test_public_address_allowed():
    check_url("https://en.wikipedia.org/wiki/Binary_number", resolve=resolver("208.80.154.224"))


def test_one_private_ip_among_many_is_blocked():
    with pytest.raises(AIError):
        check_url("https://example.test/", resolve=resolver("93.184.216.34", "10.1.2.3"))


@pytest.mark.parametrize("url", [
    "file:///etc/passwd", "ftp://example.com/x", "gopher://example.com", "http://", "javascript:alert(1)",
    "http://example.com:8080/", "https://example.com:22/", "http://user:pass@example.com/",
])
def test_bad_scheme_port_or_credentials(url):
    with pytest.raises(AIError) as exc:
        check_url(url, resolve=resolver("93.184.216.34"))
    assert exc.value.code == "INVALID_URL"


def test_rate_limiter_window():
    now = [0.0]
    limiter = RateLimiter(window_seconds=60, clock=lambda: now[0])
    assert all(limiter.allow("u1", 3) for _ in range(3))
    assert not limiter.allow("u1", 3)
    assert limiter.allow("u2", 3)  # separate per user
    now[0] = 61
    assert limiter.allow("u1", 3)


def _token(kind):
    return jwt.encode({"sub": "u1", "role": "Student", "type": kind}, settings.JWT_SECRET, algorithm="HS256")


def test_access_token_accepted_refresh_token_rejected():
    assert verify_token(f"Bearer {_token('access')}")["sub"] == "u1"
    for bad in (f"Bearer {_token('refresh')}", _token("access"), "Bearer ", "Basic abc"):
        with pytest.raises(HTTPException) as exc:
            verify_token(bad)
        assert exc.value.status_code == 401


def _ai_token(feature, kind="ai"):
    return jwt.encode({"sub": "u1", "role": "Teacher", "type": kind, "ai": feature}, settings.JWT_SECRET, algorithm="HS256")


def test_require_ai_accepts_only_ai_tokens_for_the_named_feature():
    check = require_ai("assistant")
    assert check(f"Bearer {_ai_token('assistant')}")["ai"] == "assistant"
    # An ordinary access or refresh token cannot reach the AI features: the server must issue an AI token.
    for bad in (f"Bearer {_token('access')}", f"Bearer {_token('refresh')}", f"Bearer {_ai_token('assistant', 'access')}"):
        with pytest.raises(HTTPException) as exc:
            check(bad)
        assert exc.value.status_code == 401
    # A token for another feature (for example chat) is refused with AI_DISABLED.
    with pytest.raises(HTTPException) as exc:
        check(f"Bearer {_ai_token('chat')}")
    assert exc.value.status_code == 403 and exc.value.detail["code"] == "AI_DISABLED"


def test_require_ai_with_several_features():
    check = require_ai("quiz", "practice")
    assert check(f"Bearer {_ai_token('practice')}")["ai"] == "practice"
    with pytest.raises(HTTPException):
        check(f"Bearer {_ai_token('reports')}")


class _Answer:
    def __init__(self, status_code, code=None):
        self.status_code = status_code
        self.is_success = 200 <= status_code < 300
        self.code = code

    def json(self):
        return {"code": self.code}


def _session_token(sid):
    return "Bearer " + jwt.encode({"sub": "user-1", "type": "access", "sid": sid}, settings.JWT_SECRET, algorithm="HS256")


@pytest.mark.parametrize("code", ["SESSION_ENDED", "ACCOUNT_INACTIVE"])
def test_logged_out_session_is_refused(monkeypatch, code):
    monkeypatch.setattr(auth, "_open_sessions", {})
    monkeypatch.setattr(auth.httpx, "get", lambda *args, **kwargs: _Answer(401, code))
    with pytest.raises(HTTPException) as exc:
        verify_token(_session_token("ended"))
    assert exc.value.status_code == 401


def test_open_session_is_asked_once_then_again_after_the_window(monkeypatch):
    calls = []
    clock = [100.0]
    monkeypatch.setattr(auth, "_open_sessions", {})
    monkeypatch.setattr(auth.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(auth.httpx, "get", lambda url, **kwargs: calls.append(url) or _Answer(200))
    for _ in range(3):
        assert verify_token(_session_token("open"))["sub"] == "user-1"
    assert len(calls) == 1 and calls[0].endswith("/auth/me")
    clock[0] += auth.SESSION_CHECK_SECONDS + 1
    monkeypatch.setattr(auth.httpx, "get", lambda *args, **kwargs: _Answer(401, "SESSION_ENDED"))
    with pytest.raises(HTTPException):
        verify_token(_session_token("open"))


def test_unreachable_api_keeps_the_token_expiry_rule(monkeypatch):
    def down(*args, **kwargs):
        raise auth.httpx.ConnectError("down")

    monkeypatch.setattr(auth, "_open_sessions", {})
    monkeypatch.setattr(auth.httpx, "get", down)
    assert verify_token(_session_token("any"))["sub"] == "user-1"


@pytest.mark.parametrize("path", ["/generate/prompt", "/generate/url", "/generate/youtube"])
def test_quiz_generation_takes_the_servers_ai_token_only(path):
    from fastapi.testclient import TestClient
    from app.main import app

    client = TestClient(app)

    def send(payload):
        token = jwt.encode({"sub": "user-1", **payload}, settings.JWT_SECRET, algorithm="HS256")
        return client.post(path, json={}, headers={
            "Authorization": f"Bearer {token}", "X-AI-Provider": "openai", "X-AI-API-Key": "test", "X-AI-Model": "test",
        }).status_code

    assert send({"type": "access"}) == 401
    assert send({"type": "ai", "ai": "reports"}) == 403
    assert send({"type": "ai", "ai": "quiz"}) == 422  # let in; only the empty request is refused
    assert send({"type": "ai", "ai": "practice"}) == 422
