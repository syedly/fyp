"""The general chat's website tool: when it is attached, what it sends, and how it reports back."""
import asyncio

import httpx
import pytest

from app.routers.chatbot import ChatTurn
from app.services import site_tools
from app.services.site_tools import site_request_is_explicit


@pytest.mark.parametrize("message", [
    "make me a portfolio website",
    "create my website with a dark theme",
    "can you redesign my site and show my top quizzes first",
    "add a blog spotlight to my portfolio",
    "build a personal website for me",
])
def test_site_requests_attach_the_tool(message):
    assert site_request_is_explicit(message, [])


@pytest.mark.parametrize("message", [
    "which website is best for learning python?",
    "explain how websites work",
    "make a quiz on html",
])
def test_other_messages_do_not_attach_it(message):
    assert not site_request_is_explicit(message, [])


def test_follow_up_after_the_studio_reply_keeps_the_tool():
    history = [
        ChatTurn(role="user", text="make me a portfolio website"),
        ChatTurn(role="assistant", text="Done! Open the [AI Site Studio](/studio) to see it."),
    ]
    assert site_request_is_explicit("make it darker", history)
    assert not site_request_is_explicit("thanks", history)


def _fake_client(monkeypatch, status, payload):
    seen = {}

    class FakeResponse:
        def __init__(self):
            self.status_code = status
            self.is_success = 200 <= status < 300

        def json(self):
            return payload

    class FakeClient:
        def __init__(self, timeout):
            seen["timeout"] = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, url, json, headers):
            seen.update(url=url, json=json, headers=headers)
            return FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    return seen


def test_execute_goes_through_the_studio_harness_as_the_student(monkeypatch):
    seen = _fake_client(monkeypatch, 200, {
        "site": {"status": "draft", "isLive": False, "livePath": "/org/ayesha"},
        "edit": {"versionNumber": 4, "summary": "Dark theme."},
    })
    result = asyncio.run(site_tools.execute({"instruction": "  dark   theme "}, "Bearer student-token"))
    assert seen["url"].endswith("/site-studio/ai-edit")
    assert seen["json"] == {"prompt": "dark theme"}
    assert seen["headers"] == {"Authorization": "Bearer student-token"}
    assert result["status"] == "updated" and result["versionNumber"] == 4 and result["isLive"] is False
    assert "administrator approves" in result["note"]


@pytest.mark.parametrize("status, payload, expected", [
    (404, {"error": "Student sites are not enabled.", "code": "SITES_DISABLED"}, "not enabled"),
    (429, {"error": "You have used all 10 AI edits for this hour.", "code": "SITES_AI_RATE_LIMITED"}, "10 AI edits"),
    (422, {"error": "The AI could not produce a valid, safe version.", "code": "AI_SITE_INVALID"}, "valid, safe"),
])
def test_errors_are_reported_not_hidden(monkeypatch, status, payload, expected):
    _fake_client(monkeypatch, status, payload)
    result = asyncio.run(site_tools.execute({"instruction": "dark theme"}, "Bearer student-token"))
    assert result["status"] == "error" and expected in result["error"]


def test_empty_instruction_is_refused_without_a_call(monkeypatch):
    seen = _fake_client(monkeypatch, 200, {})
    assert asyncio.run(site_tools.execute({"instruction": "   "}, "Bearer t"))["status"] == "error"
    assert "url" not in seen
