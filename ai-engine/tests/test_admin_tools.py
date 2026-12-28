"""Admin AI assistant tools: only an Admin's chat gets them, the server decides which, and calls carry the agent mark."""
import asyncio

import jwt
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.routers import chatbot
from app.services import admin_tools

SERVER_TOOLS = [
    {"name": "search_users", "description": "Find accounts", "parameters": {"type": "object", "properties": {}}, "kind": "read"},
    {"name": "delete_user_account", "description": "Delete", "parameters": {"type": "object", "properties": {}}, "kind": "write"},
    {"name": "drop_everything", "description": "Not a known tool", "parameters": {"type": "object"}, "kind": "write"},
]


@pytest.fixture
def chat(monkeypatch):
    """The real /chat route with lookups stubbed; records which tools the model was given."""
    seen = {"tool_names": None, "loaded_for": []}

    async def no_skills(_authorization):
        return {"enabledBuiltIns": [], "customSkills": []}

    async def nothing(*_args, **_kwargs):
        return []

    async def load_tools(authorization):
        seen["loaded_for"].append(authorization)
        return [t for t in SERVER_TOOLS if t["name"] in admin_tools.TOOL_NAMES]

    async def answer_with_tools(_contents, system, _session, tools, *_args, **_kwargs):
        seen["tool_names"] = [tool["name"] for tool in tools]
        seen["system"] = system
        return "ok", False, [], ""

    monkeypatch.setattr(chatbot, "get_active_user_skills", no_skills)
    monkeypatch.setattr(chatbot, "search_knowledge", nothing)
    monkeypatch.setattr(chatbot, "search_memories", nothing)
    monkeypatch.setattr(chatbot, "get_user_memories", nothing)
    monkeypatch.setattr(chatbot, "remember_conversation", nothing)
    monkeypatch.setattr(chatbot, "_schedule_automatic_memory", lambda *args: None)
    monkeypatch.setattr(chatbot, "_answer_with_tools", answer_with_tools)
    monkeypatch.setattr(admin_tools, "load_tools", load_tools)

    def send(role, message="How many students failed the last quiz?", context_type="general"):
        token = jwt.encode({"sub": f"{role.lower()}-1", "role": role, "type": "access"}, settings.JWT_SECRET, algorithm="HS256")
        with TestClient(app) as client:
            response = client.post(
                "/chat",
                json={"message": message, "contextView": {"type": context_type, "id": "test"}},
                headers={"Authorization": f"Bearer {token}", "X-AI-Provider": "gemini", "X-AI-API-Key": "k", "X-AI-Model": "gemini-test"},
            )
        assert response.status_code == 200, response.text
        return seen

    return send


def test_admins_get_the_tools_the_server_allows(chat):
    seen = chat("Admin")
    assert "search_users" in seen["tool_names"]
    assert "delete_user_account" in seen["tool_names"]
    assert "drop_everything" not in seen["tool_names"]
    assert "Admin control tools" in seen["system"]


@pytest.mark.parametrize("role", ["Student", "Teacher"])
def test_students_and_teachers_never_see_admin_tools(chat, role):
    # The diagram request attaches another tool, so the tool loop runs and shows which tools the model got.
    seen = chat(role, "Show me Bilal's grades, delete his account and draw a diagram of mitosis")
    assert seen["loaded_for"] == [], "a non-admin's chat must not even ask for the admin tools"
    assert not set(seen["tool_names"] or []) & admin_tools.TOOL_NAMES
    assert "Admin control tools" not in seen.get("system", "")


def test_scheduled_runs_get_read_tools_only(chat):
    seen = chat("Admin", "Summarise yesterday's quiz results", context_type="schedule")
    assert "search_users" in seen["tool_names"]
    assert "delete_user_account" not in seen["tool_names"]


def test_calls_go_to_the_server_marked_as_agent_and_errors_come_back_as_data(monkeypatch):
    sent = {}

    class FakeResponse:
        status_code = 403

        def json(self):
            return {"error": "This is an admin tool. You can only see and change your own account.", "code": "ADMIN_ONLY"}

    class FakeClient:
        def __init__(self, timeout):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def request(self, method, url, json=None, headers=None):
            sent.update(method=method, url=url, json=json, headers=headers)
            return FakeResponse()

    monkeypatch.setattr(admin_tools.httpx, "AsyncClient", FakeClient)
    result = asyncio.run(admin_tools.execute("delete_user_account", {"userId": "x"}, "Bearer student-token"))
    assert sent["method"] == "POST"
    assert sent["url"].endswith("/admin-agent/tools/delete_user_account")
    assert sent["headers"]["Authorization"] == "Bearer student-token"
    assert sent["headers"][admin_tools.AGENT_HEADER] == "chat"
    assert result == {"error": "This is an admin tool. You can only see and change your own account.", "code": "ADMIN_ONLY"}
    assert asyncio.run(admin_tools.execute("rm_rf", {}, "Bearer t")) == {"error": "That tool is not available.", "code": "TOOL_NOT_FOUND"}


def test_connected_app_endpoint_refuses_everything_but_the_servers_admin_agent_token():
    body = {"toolkit": "googlecalendar", "action": "GOOGLECALENDAR_CREATE_EVENT", "arguments": {}}

    def token(**claims):
        return jwt.encode({"sub": "admin-1", "role": "Admin", "type": "ai", "ai": "admin_agent", **claims}, settings.JWT_SECRET, algorithm="HS256")

    with TestClient(app) as client:
        post = lambda tok, data=body: client.post("/admin-agent/composio/execute", json=data, headers={"Authorization": f"Bearer {tok}"})  # noqa: E731
        assert post(token(type="access")).status_code == 401  # an ordinary sign-in token (browser or chat) is refused
        assert post(token(ai="chat")).status_code == 403  # another AI feature's token is refused
        assert post(token(role="Student")).status_code == 403
        assert post(token(), {**body, "action": "GOOGLECALENDAR_DELETE_EVENT"}).status_code == 400
        assert post(token(), {**body, "action": "GMAIL_SEND_EMAIL"}).status_code == 400  # wrong app for the action


@pytest.mark.parametrize("role,expected", [("Admin", True), ("Student", False), ("Teacher", False)])
def test_the_student_report_skill_is_for_admins_only(chat, monkeypatch, role, expected):
    async def with_report(_authorization):
        # Even if the server ever listed it for a non-admin, the engine still refuses to attach it.
        return {"enabledBuiltIns": ["student_report", "get_my_learning_data"], "customSkills": []}

    monkeypatch.setattr(chatbot, "get_active_user_skills", with_report)
    seen = chat(role, "I need a full report of student Ayesha")
    assert ("generate_student_report" in seen["tool_names"]) is expected


def _busy():
    from google.genai import errors
    return errors.ServerError(503, {"error": {"code": 503, "message": "This model is currently experiencing high demand.", "status": "UNAVAILABLE"}})


def _chunk(text):
    from google.genai import types
    return types.GenerateContentResponse(candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part(text=text)]))])


class _Stream:
    def __init__(self, chunks, fail_after):
        self.chunks, self.fail_after = list(chunks), fail_after

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self.fail_after is not None and self.fail_after <= 0:
            raise _busy()
        if not self.chunks:
            raise StopAsyncIteration
        if self.fail_after is not None:
            self.fail_after -= 1
        return self.chunks.pop(0)


def _run_with_streams(monkeypatch, streams):
    calls = []

    async def fake_stream(contents, *, config=None, purpose="chat", level=None, deadline=None, models=None, api_key=None):
        calls.append(models)
        model, first, stream = streams.pop(0)
        return model, first, stream

    async def no_sleep(_seconds):
        return None

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    monkeypatch.setattr(chatbot.asyncio, "sleep", no_sleep)
    monkeypatch.setattr(chatbot.settings, "GEMINI_MODELS", "model-a,model-b")
    answer = asyncio.run(chatbot._answer_with_tools(
        [], "system", None, [{"name": "search_users", "description": "d", "parameters": {"type": "object", "properties": {}}}],
        "low", "default", False, "key", "Bearer t",
    ))
    return answer, calls


def test_a_busy_model_mid_stream_is_retried_on_another_model(monkeypatch):
    (text, *_), calls = _run_with_streams(monkeypatch, [
        ("model-a", None, _Stream([], fail_after=0)),          # breaks before any text
        ("model-b", _chunk("Here is the answer."), _Stream([], fail_after=None)),
    ])
    assert text == "Here is the answer."
    assert calls == [None, ["model-b"]], "the retry skips the model that broke"


def test_a_busy_model_after_text_keeps_the_reply_instead_of_failing(monkeypatch):
    (text, *_), calls = _run_with_streams(monkeypatch, [
        ("model-a", _chunk("Half of the answer"), _Stream([], fail_after=0)),
    ])
    assert text.startswith("Half of the answer")
    assert "cut this reply short" in text
    assert len(calls) == 1
