import asyncio
import json
from types import SimpleNamespace

import jwt
import pytest
from fastapi.testclient import TestClient
from google.genai import types

from app.core.config import settings
from app.core.errors import AIError
from app.main import app
from app.routers import chatbot
from app.services import artifact_tools, image_skill

QUIZ_ID = "64b7f0c2a1d3e4f5a6b7c8d9"
THREAD_ID = "65a1b2c3d4e5f6a7b8c9d0e1"
IMAGE_URL = "/uploads/generated/0b6f6c1e-8a43-4c3f-9a3e-2f1d5c7b9e10.png"
TOOL_NAMES = ["list_artifacts", "get_artifact", "create_artifact", "update_artifact"]


def python_quiz(**fields):
    return {
        "_id": QUIZ_ID,
        "title": "Python quiz",
        "type": "quiz",
        "source": "ai",
        "version": 1,
        "tags": ["python"],
        "content": "1. What does len([1, 2]) return?",
        "updatedAt": "2026-12-20T08:00:00.000Z",
    } | fields


class FakeWorkspace:
    """Stands in for the EduPulse /api/artifacts endpoints and records every request."""

    def __init__(self, *artifacts):
        self.artifacts = {item["_id"]: dict(item) for item in artifacts}
        self.requests = []
        self.next_id = 0

    def install(self, monkeypatch):
        workspace = self

        class Client:
            def __init__(self, timeout):
                assert timeout > 0

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_):
                return None

            async def request(self, method, url, json=None, params=None, headers=None):
                path = url.removeprefix(settings.EDUPULSE_API_URL.rstrip("/"))
                workspace.requests.append({
                    "method": method, "path": path, "json": json, "params": params, "headers": headers,
                })
                status, body = workspace.respond(method, path, json or {}, params or {})
                return SimpleNamespace(
                    status_code=status,
                    is_success=200 <= status < 300,
                    json=lambda: body,
                )

        monkeypatch.setattr(artifact_tools.httpx, "AsyncClient", Client)
        return self

    def respond(self, method, path, body, params):
        if path == "/artifacts" and method == "GET":
            query = params.get("q", "").lower()
            matches = [
                {key: value for key, value in item.items() if key != "content"}
                for item in self.artifacts.values()
                if query in item["title"].lower() and params.get("type", item["type"]) == item["type"]
            ]
            return 200, {"artifacts": matches}
        if path == "/artifacts" and method == "POST":
            self.next_id += 1
            artifact = {
                "_id": f"{self.next_id:024x}", "version": 1, "source": "ai",
                "content": body.get("content", ""), "title": body["title"], "type": body["type"],
                "tags": body.get("tags", []), "fileUrl": body.get("fileUrl", ""), "threadId": body.get("threadId"),
            }
            self.artifacts[artifact["_id"]] = artifact
            return 201, {"artifact": artifact, "created": True}
        artifact = self.artifacts.get(path.removeprefix("/artifacts/"))
        if not artifact:
            return 404, {"error": "Workspace item not found"}
        if method == "GET":
            return 200, {"artifact": artifact}
        if body.get("expectedVersion") not in (None, artifact["version"]):
            return 409, {
                "error": f"This item is now at v{artifact['version']}. Reload it and try again.",
                "code": "ARTIFACT_VERSION_CONFLICT",
            }
        if "appendContent" in body:
            artifact["content"] = f"{artifact['content'].rstrip()}\n\n{body['appendContent']}"
        for field in ("title", "content", "tags", "fileUrl"):
            if field in body:
                artifact[field] = body[field]
        artifact["version"] += 1
        return 200, {"artifact": artifact, "updated": True}


def run(coroutine):
    return asyncio.run(coroutine)


# --- Tool definitions ---------------------------------------------------------------------------


def test_workspace_tools_are_declared_for_every_provider():
    definitions = {tool["name"]: tool for tool in artifact_tools.tools()}

    assert list(definitions) == TOOL_NAMES
    assert definitions["list_artifacts"]["parameters"].get("required") is None
    assert definitions["get_artifact"]["parameters"]["required"] == ["artifact_id"]
    assert definitions["create_artifact"]["parameters"]["required"] == ["title", "type", "content"]
    assert definitions["update_artifact"]["parameters"]["required"] == ["artifact_id"]
    assert set(definitions["create_artifact"]["parameters"]["properties"]) == {
        "title", "type", "content", "tags", "file_url",
    }
    assert {"title", "content", "append_content", "tags"} <= set(
        definitions["update_artifact"]["parameters"]["properties"]
    )
    assert "file" not in definitions["create_artifact"]["parameters"]["properties"]["type"]["enum"]
    assert "file" in definitions["list_artifacts"]["parameters"]["properties"]["type"]["enum"]

    gemini = chatbot._function_declarations(artifact_tools.tools())
    assert [declaration.name for declaration in gemini] == TOOL_NAMES
    assert [item["function"]["name"] for item in chatbot._openai_tool_declarations(artifact_tools.tools())] == TOOL_NAMES
    assert [item["name"] for item in chatbot._anthropic_tool_declarations(artifact_tools.tools())] == TOOL_NAMES


def test_workspace_instructions_require_finding_and_updating_the_same_item():
    text = artifact_tools.instructions()
    order = [text.index(name) for name in ("list_artifacts", "get_artifact", "update_artifact on that exact artifact_id")]

    assert order == sorted(order)
    assert "never make a copy" in text
    assert "Call create_artifact only when the user asks to save something new" in text
    assert 'type "diagram"' in text and "file_url" in text


# --- When the tools are attached ------------------------------------------------------------------

WORKSPACE_REQUESTS = [
    "Add 2 hard questions to my Python quiz",
    "Save this to my Workspace",
    "save that diagram",
    "Save these notes for later",
    "Put the summary in my workspace",
    "Update the summary from yesterday",
    "What do my notes say about recursion?",
    "Rename my biology flashcards to Cell Biology",
    "Summarize my uploaded lecture notes",
    "Show me my artifacts",
    "Fix the typo in that quiz",
    "Save your answer",
]

NOT_WORKSPACE_REQUESTS = [
    "Explain recursion with an example",
    "Write a summary of photosynthesis",
    "Generate a quiz about mitosis",
    "Why does my code throw a KeyError?",
    "How do I save money as a student?",
    "How do I save it as a CSV in pandas?",
    "Add 2 and 3",
    "How do I change the file permissions in Linux?",
    "Fix the bug in this function",
    "Help me take better notes in class",
    "What is a workspace in VS Code?",
    "Draw a labeled diagram of the water cycle",
]


@pytest.mark.parametrize("message", WORKSPACE_REQUESTS)
def test_workspace_tools_attach_for_workspace_requests(message):
    assert chatbot._workspace_is_needed(message, [])


@pytest.mark.parametrize("message", NOT_WORKSPACE_REQUESTS)
def test_workspace_tools_stay_off_for_other_requests(message):
    assert not chatbot._workspace_is_needed(message, [])


def test_a_follow_up_edit_after_a_save_attaches_the_workspace_tools():
    saved = [
        chatbot.ChatTurn(role="user", text="Write a Python quiz and save it to my Workspace"),
        chatbot.ChatTurn(role="assistant", text="Saved it.\n[Artifact: Python quiz (v1, quiz)]"),
    ]
    unsaved = [saved[0], chatbot.ChatTurn(role="assistant", text="Here is a Python quiz.")]

    assert chatbot._workspace_is_needed("Add one more question", saved)
    assert not chatbot._workspace_is_needed("Add one more question", unsaved)
    assert not chatbot._workspace_is_needed("Thanks!", saved)


# --- The executor ---------------------------------------------------------------------------------


def test_list_searches_the_users_workspace_without_returning_content(monkeypatch):
    workspace = FakeWorkspace(python_quiz()).install(monkeypatch)

    result = run(artifact_tools.execute(
        "list_artifacts", {"query": "  Python   quiz ", "type": "quiz"}, "Bearer user-token",
    ))

    assert workspace.requests == [{
        "method": "GET", "path": "/artifacts", "json": None,
        "params": {"q": "Python quiz", "type": "quiz", "scope": "all"}, "headers": {"Authorization": "Bearer user-token"},
    }]
    assert result == {"count": 1, "artifacts": [{
        "id": QUIZ_ID, "title": "Python quiz", "type": "quiz", "version": 1, "source": "ai",
        "tags": ["python"], "updatedAt": "2026-12-20T08:00:00.000Z",
    }]}


def test_get_shows_content_and_marks_long_content_as_partial(monkeypatch):
    long_quiz = python_quiz(content="Q. " + "x" * 20_000)
    FakeWorkspace(long_quiz).install(monkeypatch)

    result = run(artifact_tools.execute("get_artifact", {"artifact_id": QUIZ_ID}, "Bearer user-token"))

    artifact = result["artifact"]
    assert artifact["id"] == QUIZ_ID and artifact["version"] == 1
    assert artifact["contentTruncated"] is True
    assert "append_content" in artifact["note"]
    assert len(json.dumps(artifact["content"])) <= artifact_tools.MAX_READ_CHARS
    assert len(json.dumps(result)) < chatbot.MAX_TOOL_RESULT_CHARS


def test_create_links_the_item_to_its_chat_and_saves_diagrams_by_image_url(monkeypatch):
    workspace = FakeWorkspace().install(monkeypatch)

    result = run(artifact_tools.execute("create_artifact", {
        "title": "Water cycle", "type": "diagram", "content": "Evaporation, condensation, precipitation.",
        "file_url": IMAGE_URL,
    }, "Bearer user-token", thread_id=THREAD_ID))

    assert workspace.requests[0]["method"] == "POST"
    assert workspace.requests[0]["json"] == {
        "type": "diagram", "title": "Water cycle", "content": "Evaporation, condensation, precipitation.",
        "tags": [], "fileUrl": IMAGE_URL, "threadId": THREAD_ID,
    }
    assert result["status"] == "created"
    assert result["artifact"]["version"] == 1


def test_update_appends_in_place_and_raises_the_version(monkeypatch):
    workspace = FakeWorkspace(python_quiz()).install(monkeypatch)

    result = run(artifact_tools.execute("update_artifact", {
        "artifact_id": QUIZ_ID, "append_content": "2. (Hard) What is a generator?", "expected_version": 1,
    }, "Bearer user-token"))

    assert [request["method"] for request in workspace.requests] == ["PATCH"]
    assert workspace.requests[0]["json"] == {
        "appendContent": "2. (Hard) What is a generator?", "expectedVersion": 1,
    }
    assert result == {"status": "updated", "artifact": {
        "id": QUIZ_ID, "title": "Python quiz", "type": "quiz", "version": 2,
    }}
    assert len(workspace.artifacts) == 1


def test_a_full_rewrite_is_refused_when_the_model_could_not_read_everything(monkeypatch):
    workspace = FakeWorkspace(python_quiz(content="Q. " + "x" * 20_000)).install(monkeypatch)

    with pytest.raises(AIError) as error:
        run(artifact_tools.execute("update_artifact", {
            "artifact_id": QUIZ_ID, "content": "Only the part I saw",
        }, "Bearer user-token"))

    assert error.value.code == "ARTIFACT_TOO_LONG_TO_REWRITE"
    assert [request["method"] for request in workspace.requests] == ["GET"]
    assert workspace.artifacts[QUIZ_ID]["version"] == 1


def test_a_full_rewrite_of_a_short_item_is_pinned_to_the_version_it_replaces(monkeypatch):
    workspace = FakeWorkspace(python_quiz()).install(monkeypatch)

    run(artifact_tools.execute("update_artifact", {
        "artifact_id": QUIZ_ID, "content": "1. What does len([1, 2, 3]) return?",
    }, "Bearer user-token"))

    assert [request["method"] for request in workspace.requests] == ["GET", "PATCH"]
    assert workspace.requests[1]["json"]["expectedVersion"] == 1


@pytest.mark.parametrize(("name", "arguments", "authorization", "code"), [
    ("get_artifact", {"artifact_id": "../users"}, "Bearer user-token", "ARTIFACT_ID_INVALID"),
    ("update_artifact", {"artifact_id": QUIZ_ID, "expected_version": 1}, "Bearer user-token", "VALIDATION_ERROR"),
    ("list_artifacts", {"type": "essay"}, "Bearer user-token", "VALIDATION_ERROR"),
    ("list_artifacts", {}, None, "ARTIFACT_AUTH_REQUIRED"),
    ("delete_artifact", {"artifact_id": QUIZ_ID}, "Bearer user-token", "ARTIFACT_TOOL_NOT_FOUND"),
])
def test_invalid_calls_are_rejected_before_any_request(monkeypatch, name, arguments, authorization, code):
    workspace = FakeWorkspace(python_quiz()).install(monkeypatch)

    with pytest.raises(AIError) as error:
        run(artifact_tools.execute(name, arguments, authorization))

    assert error.value.code == code
    assert workspace.requests == []


def test_a_stale_update_reports_the_servers_conflict(monkeypatch):
    FakeWorkspace(python_quiz(version=3)).install(monkeypatch)

    with pytest.raises(AIError) as error:
        run(artifact_tools.execute("update_artifact", {
            "artifact_id": QUIZ_ID, "append_content": "Extra", "expected_version": 2,
        }, "Bearer user-token"))

    assert error.value.status == 409
    assert error.value.code == "ARTIFACT_VERSION_CONFLICT"
    assert "v3" in error.value.message


# --- The whole update flow in the chat loop -------------------------------------------------------


def _model_turn(*, call=None, text=None):
    part = types.Part(function_call=call) if call else types.Part(text=text)
    return SimpleNamespace(candidates=[SimpleNamespace(content=types.Content(role="model", parts=[part]))])


async def _empty_stream():
    if False:
        yield None


def test_gemini_updates_the_existing_quiz_in_place_instead_of_creating_a_copy(monkeypatch):
    """"Add 1 hard question to my Python quiz": list → get → update the same id, then answer."""
    workspace = FakeWorkspace(python_quiz()).install(monkeypatch)
    turns = iter([
        _model_turn(call=types.FunctionCall(
            id="c1", name="list_artifacts", args={"query": "Python quiz", "type": "quiz"},
        )),
        _model_turn(call=types.FunctionCall(id="c2", name="get_artifact", args={"artifact_id": QUIZ_ID})),
        _model_turn(call=types.FunctionCall(id="c3", name="update_artifact", args={
            "artifact_id": QUIZ_ID,
            "append_content": "2. (Hard) What does a generator expression return?",
            "expected_version": 1,
        })),
        _model_turn(text="Added one hard question. Python quiz is now v2."),
    ])
    events = []

    async def fake_stream(*_args, **_kwargs):
        return "gemini-test", next(turns), _empty_stream()

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    answer = run(chatbot._answer_with_tools(
        [], "system", None, artifact_tools.tools(), "low", "gemini-test", False, "api-key",
        "Bearer user-token", event_sink=emit, tool_context={"threadId": THREAD_ID},
    ))

    assert answer[0] == "Added one hard question. Python quiz is now v2."
    assert [(request["method"], request["path"]) for request in workspace.requests] == [
        ("GET", "/artifacts"), ("GET", f"/artifacts/{QUIZ_ID}"), ("PATCH", f"/artifacts/{QUIZ_ID}"),
    ]
    assert len(workspace.artifacts) == 1
    quiz = workspace.artifacts[QUIZ_ID]
    assert quiz["version"] == 2
    assert quiz["content"].endswith("2. (Hard) What does a generator expression return?")
    assert [event["artifact"] for event in events if "artifact" in event] == [{
        "id": QUIZ_ID, "title": "Python quiz", "type": "quiz", "version": 2, "action": "updated",
    }]
    statuses = [event["status"] for event in events if "status" in event]
    assert "Searching your Workspace…" in statuses
    assert "Updating your Workspace item…" in statuses


def test_openai_compatible_chat_saves_a_new_item_linked_to_its_thread(monkeypatch):
    workspace = FakeWorkspace().install(monkeypatch)
    requests = 0

    async def fake_stream_chat(*_args, **_kwargs):
        nonlocal requests
        requests += 1
        if requests == 1:
            yield {"tool_calls": [{"id": "c1", "type": "function", "function": {
                "name": "create_artifact",
                "arguments": json.dumps({"title": "Recursion notes", "type": "note", "content": "# Recursion"}),
            }}]}
        else:
            yield {"text": "Saved Recursion notes (v1) to your Workspace."}

    events = []

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.openai_compatible, "stream_chat", fake_stream_chat)
    credentials = SimpleNamespace(provider="openai", api_key="key", model="gpt-test", effort="low", base_url=None)
    answer = run(chatbot._answer_with_openai_tools(
        [], None, artifact_tools.tools(), credentials, False, "Bearer user-token",
        event_sink=emit, tool_context={"threadId": THREAD_ID},
    ))

    assert answer[0] == "Saved Recursion notes (v1) to your Workspace."
    assert workspace.requests[0]["json"]["threadId"] == THREAD_ID
    created = [event["artifact"] for event in events if "artifact" in event]
    assert created == [{
        "id": f"{1:024x}", "title": "Recursion notes", "type": "note", "version": 1, "action": "created",
    }]


def test_anthropic_chat_reports_a_failed_update_without_an_artifact_event(monkeypatch):
    FakeWorkspace(python_quiz(version=3)).install(monkeypatch)
    requests = 0

    async def fake_stream_chat(*_args, **_kwargs):
        nonlocal requests
        requests += 1
        if requests == 1:
            yield {"tool_calls": [{"id": "c1", "name": "update_artifact", "input": {
                "artifact_id": QUIZ_ID, "append_content": "Extra", "expected_version": 1,
            }}]}
        else:
            yield {"text": "The quiz changed since I read it, so I did not update it."}

    events = []

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.anthropic_provider, "stream_chat", fake_stream_chat)
    credentials = SimpleNamespace(api_key="key", model="claude-test")
    answer = run(chatbot._answer_with_anthropic_tools(
        [], "system", None, artifact_tools.tools(), credentials, "Bearer user-token", event_sink=emit,
    ))

    assert "did not update" in answer[0]
    assert not any("artifact" in event for event in events)


# --- The /chat route ------------------------------------------------------------------------------


@pytest.fixture
def chat_route(monkeypatch):
    """Calls the real /chat route with lookups stubbed; records the tools and context given to the model."""
    calls = []

    async def no_skills(_authorization):
        return {"enabledBuiltIns": [], "customSkills": []}

    async def nothing(*_args, **_kwargs):
        return []

    async def answer_with_tools(_contents, system, _session_id, tools, *_args, **kwargs):
        calls.append({
            "tools": [tool["name"] for tool in tools],
            "system": system,
            "tool_context": kwargs.get("tool_context"),
        })
        return "Done.", True, [], ""

    async def plain_stream(*_args, **_kwargs):
        return "gemini-test", None, _empty_stream()

    monkeypatch.setattr(chatbot, "get_active_user_skills", no_skills)
    monkeypatch.setattr(chatbot, "search_knowledge", nothing)
    monkeypatch.setattr(chatbot, "search_memories", nothing)
    monkeypatch.setattr(chatbot, "get_user_memories", nothing)
    monkeypatch.setattr(chatbot, "remember_conversation", nothing)
    monkeypatch.setattr(chatbot, "_schedule_automatic_memory", lambda *_args: None)
    monkeypatch.setattr(chatbot, "_answer_with_tools", answer_with_tools)
    monkeypatch.setattr(chatbot.ai, "stream", plain_stream)
    token = jwt.encode({"sub": "workspace-route-user", "type": "access"}, settings.JWT_SECRET, algorithm="HS256")

    def send(message, **fields):
        calls.clear()
        with TestClient(app) as client:
            response = client.post(
                "/chat",
                json={"message": message, "contextView": {"type": "general", "id": "test"}} | fields,
                headers={
                    "Authorization": f"Bearer {token}",
                    "X-AI-Provider": "gemini",
                    "X-AI-API-Key": "test-key",
                    "X-AI-Model": "gemini-test",
                },
            )
        return response, (calls[0] if calls else None)

    return send


def test_chat_attaches_workspace_tools_with_the_chats_thread(chat_route):
    response, call = chat_route("Add 2 hard questions to my Python quiz", threadId=THREAD_ID)

    assert response.status_code == 200
    assert call["tools"] == TOOL_NAMES
    assert artifact_tools.instructions() in call["system"]
    assert call["tool_context"]["threadId"] == THREAD_ID
    assert call["tool_context"]["userText"].endswith("Add 2 hard questions to my Python quiz")


def test_chat_offers_drawing_and_saving_together_when_both_are_asked(chat_route):
    _, call = chat_route("Draw a labeled diagram of the water cycle and save it to my Workspace")

    assert call["tools"] == [image_skill.TOOL["name"], *TOOL_NAMES]


def test_chat_leaves_workspace_tools_off_for_plain_questions_and_active_quizzes(chat_route):
    _, plain = chat_route("Explain recursion with an example")
    _, during_quiz = chat_route("Add 2 hard questions to my Python quiz", isActiveTest=True)

    assert plain is None
    assert during_quiz is None


def test_chat_rejects_a_malformed_thread_id(chat_route):
    response, call = chat_route("Save this to my Workspace", threadId="not-a-thread")

    assert response.status_code == 422
    assert call is None
