"""The spawn_subagent skill: when it is offered, how runs are recorded, and that sub-agents cannot nest."""
import asyncio
from types import SimpleNamespace

import pytest
from google.genai import types

from app.core.errors import AIError
from app.routers import chatbot
from app.services import subagent_skill
from test_artifact_tools import THREAD_ID, _empty_stream, _model_turn, chat_route, run  # noqa: F401

RUN_ID = "6700a1b2c3d4e5f6a7b8c9d0"
ARTIFACT_ID = "6700a1b2c3d4e5f6a7b8c9e0"
USER_ID = "64b7f0c2a1d3e4f5a6b7c8aa"


@pytest.mark.parametrize("message", [
    "Spawn a sub-agent to make flashcards on photosynthesis",
    "Use subagents for this please",
    "From my pinned lecture, make notes, a 10-question quiz, and a diagram",
    "Create a study plan and a cheat sheet for calculus",
    "Work on these in parallel: outline and slides",
])
def test_subagents_are_offered_for_multi_part_or_explicit_requests(message):
    assert subagent_skill.subagent_request_is_explicit(message)


@pytest.mark.parametrize("message", [
    "What is recursion?",
    "Make a PDF of my notes",
    "Make a quiz on Python loops",
    "What's the difference between notes and a summary?",
    "Explain why diagrams help with quizzes",
])
def test_simple_requests_are_handled_directly(message):
    assert not subagent_skill.subagent_request_is_explicit(message)


def test_sub_agents_get_only_safe_tools_and_never_spawn():
    names = [tool["name"] for tool in subagent_skill.subagent_tools()]

    assert names == [
        "list_artifacts", "get_artifact", "create_artifact", "update_artifact", "create_file",
        "generate_educational_diagram",
    ]
    assert not {"spawn_subagent", "draft_email", "share_artifact", "create_schedule"} & set(names)


@pytest.fixture
def subagent_api(monkeypatch):
    """Stands in for POST/PATCH /api/subagents and records every call."""
    calls = []

    class Client:
        def __init__(self, timeout):
            assert timeout > 0

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def request(self, method, url, json=None, headers=None):
            calls.append({"method": method, "path": url.split("/api", 1)[1], "body": json, "auth": headers["Authorization"]})
            body = {"run": {"_id": RUN_ID, "status": "queued"}}
            return SimpleNamespace(status_code=201 if method == "POST" else 200, is_success=True, json=lambda: body)

    monkeypatch.setattr(subagent_skill.httpx, "AsyncClient", Client)
    subagent_skill._active.clear()
    return calls


def context_with(runner, **extra):
    return {"threadId": THREAD_ID, "userId": USER_ID, "replyId": "reply-1", "runSubagent": runner, **extra}


NOTES = {"title": "Recursion notes", "role": "Note writer", "instruction": "Write and save one page of notes on recursion."}


def test_a_sub_agent_is_recorded_then_runs_in_the_background(subagent_api):
    seen = {}

    async def runner(system_prompt, instruction, tools, event_sink):
        seen.update(system=system_prompt, instruction=instruction, tools=[tool["name"] for tool in tools])
        await event_sink({"thinking": "Recursion needs a base case; "})
        await event_sink({"thinking": "start with factorial."})
        await event_sink({"status": "Saving to your Workspace…"})
        await event_sink({"artifact": {"id": ARTIFACT_ID, "title": "Recursion notes", "type": "note", "version": 1, "action": "created"}})
        await event_sink({"text": "streamed text is not a step"})
        return "## Done\nSaved **Recursion notes** (v1)."

    async def scenario():
        result = await subagent_skill.execute(NOTES, "Bearer user-token", context_with(runner))
        await subagent_skill.wait_for_runs()
        return result

    result = run(scenario())

    assert result["status"] == "spawned"
    assert result["subagent"] == {"id": RUN_ID, "title": "Recursion notes", "role": "Note writer", "status": "queued"}
    created, *updates = subagent_api
    assert created == {"method": "POST", "path": "/subagents", "auth": "Bearer user-token", "body": {
        "title": "Recursion notes", "role": "Note writer", "instruction": NOTES["instruction"],
        "pinnedArtifactIds": [], "threadId": THREAD_ID, "messageId": "reply-1",
    }}
    assert all(update["method"] == "PATCH" and update["path"] == f"/subagents/{RUN_ID}" for update in updates)
    assert updates[0]["body"]["status"] == "running"
    steps = [step for update in updates for step in update["body"].get("steps", [])]
    assert [step["kind"] for step in steps] == ["thought", "thought", "tool", "tool", "output"]
    assert steps[1]["text"] == "Recursion needs a base case; start with factorial."
    assert steps[3]["text"] == "Saved Recursion notes (v1) in the Workspace"
    finished = updates[-1]["body"]
    assert finished["status"] == "completed"
    assert finished["resultSummary"] == "## Done\nSaved **Recursion notes** (v1)."
    assert finished["artifactIds"] == [ARTIFACT_ID]
    assert seen["instruction"] == NOTES["instruction"]
    assert "spawn_subagent" not in seen["tools"]
    assert "Note writer" in seen["system"]
    assert subagent_skill._active == {USER_ID: 0}


def test_a_failed_or_slow_sub_agent_records_why(subagent_api, monkeypatch):
    async def broken(*_args):
        raise AIError(502, "AI_PROVIDER_UNAVAILABLE", "Your AI provider is unavailable.")

    async def slow(*_args):
        await asyncio.sleep(5)

    monkeypatch.setattr(subagent_skill, "RUN_TIMEOUT_SECONDS", 0.05)

    async def scenario():
        await subagent_skill.execute(NOTES, "Bearer t", context_with(broken))
        await subagent_skill.execute(NOTES, "Bearer t", context_with(slow))
        await subagent_skill.wait_for_runs()

    run(scenario())

    failures = [call["body"]["error"] for call in subagent_api if call["body"].get("status") == "failed"]
    assert sorted(failures) == ["The sub-agent took too long and was stopped.", "Your AI provider is unavailable."]


def test_sub_agents_cannot_nest_and_are_limited_per_reply(subagent_api):
    async def runner(*_args):
        return "done"

    nested = run(subagent_skill.execute(NOTES, "Bearer t", context_with(runner, subagent=True)))
    unavailable = run(subagent_skill.execute(NOTES, "Bearer t", {"threadId": THREAD_ID}))
    full = run(subagent_skill.execute(NOTES, "Bearer t", context_with(runner, spawned=subagent_skill.MAX_PER_REPLY)))
    invalid = run(subagent_skill.execute({"title": "x"}, "Bearer t", context_with(runner)))

    assert nested == {"status": "error", "error": "Sub-agents cannot start other sub-agents."}
    assert unavailable["error"] == "Sub-agents are not available for this request."
    assert full["error"] == "Start at most 4 sub-agents in one reply."
    assert invalid["code"] == "SUBAGENT_INVALID"
    assert subagent_api == [], "nothing was recorded"


def test_chat_offers_sub_agents_with_a_runner_for_this_reply(chat_route):
    _, call = chat_route("From my pinned lecture, make notes, a quiz, and a diagram")
    _, plain = chat_route("What is recursion?")
    _, quiz = chat_route("Spawn a sub-agent to make flashcards", isActiveTest=True)

    assert "spawn_subagent" in call["tools"]
    assert subagent_skill.INSTRUCTIONS in call["system"]
    context = call["tool_context"]
    assert context["userId"] == "workspace-route-user" and len(context["replyId"]) == 32
    assert callable(context["runSubagent"])
    assert plain is None and quiz is None


def test_the_main_reply_shows_a_pill_for_each_sub_agent(subagent_api, monkeypatch):
    async def runner(*_args):
        return "done"

    turns = iter([
        _model_turn(call=types.FunctionCall(id="c1", name="spawn_subagent", args=NOTES)),
        _model_turn(call=types.FunctionCall(id="c2", name="spawn_subagent", args={**NOTES, "title": "Recursion quiz", "role": "Quiz maker"})),
        _model_turn(text="Two sub-agents are working on your notes and quiz."),
    ])
    events = []

    async def fake_stream(*_args, **_kwargs):
        return "gemini-test", next(turns), _empty_stream()

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)

    async def scenario():
        answer = await chatbot._answer_with_tools(
            [], "system", None, [subagent_skill.TOOL], "low", "gemini-test", False, "api-key",
            "Bearer user-token", event_sink=emit, tool_context=context_with(runner),
        )
        await subagent_skill.wait_for_runs()
        return answer

    answer = run(scenario())

    assert answer[0] == "Two sub-agents are working on your notes and quiz."
    assert [event["subagent"]["title"] for event in events if "subagent" in event] == ["Recursion notes", "Recursion quiz"]
    assert "Starting a sub-agent…" in [event.get("status") for event in events]


def test_a_sub_agent_cannot_call_spawn_even_if_its_model_tries(monkeypatch):
    turns = iter([
        _model_turn(call=types.FunctionCall(id="c1", name="spawn_subagent", args=NOTES)),
        _model_turn(text="Finished without nesting."),
    ])
    results = []

    async def fake_stream(contents, **_kwargs):
        results.append(list(contents))
        return "gemini-test", next(turns), _empty_stream()

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    body = SimpleNamespace(provider="gemini", threadId=THREAD_ID, effort="low", model="gemini-test")
    credentials = SimpleNamespace(api_key="api-key")
    runner = chatbot._subagent_runner(body, credentials, "Bearer user-token")

    async def sink(_event):
        return None

    answer = run(runner("system", "Make notes", subagent_skill.subagent_tools(), sink))

    assert answer == "Finished without nesting."
    reply_to_model = str(results[-1])
    assert "not available" in reply_to_model or "not allowed" in reply_to_model
