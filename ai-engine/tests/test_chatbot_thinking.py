import asyncio
import json
from types import SimpleNamespace

from google.genai import types

from app.routers import chatbot
from app.routers.chatbot import _response_text_parts, _text_stream, _tool_text_stream


def test_response_text_is_separated_by_thought_flag():
    response = SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[
        SimpleNamespace(text="I should check the key detail.", thought=True),
        SimpleNamespace(text="The answer is 42.", thought=False),
    ]))])

    assert _response_text_parts(response) == (
        "I should check the key detail.",
        "The answer is 42.",
    )


def test_stream_emits_thinking_separately_before_answer():
    async def collect():
        return [
            event async for event in _text_stream("The answer.", thinking="A short summary.").body_iterator
        ]

    events = asyncio.run(collect())
    payloads = [json.loads(event.removeprefix("data: ").strip()) for event in events if event.startswith("data: {")]

    assert payloads == [
        {"thinking": "A short summary."},
        {"text": "The answer."},
    ]


def test_gemini_tool_chat_enables_and_returns_thinking_summaries(monkeypatch):
    observed = {}
    events = []

    async def remaining_chunks():
        yield SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[
            SimpleNamespace(function_call=None, text="There are two courses.", thought=False),
        ]))])

    async def fake_stream(contents, *, config, **kwargs):
        observed["include_thoughts"] = config.thinking_config.include_thoughts
        first = SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[
            SimpleNamespace(function_call=None, text="I should verify the account.", thought=True),
        ]))])
        return "gemini-2.5-flash", first, remaining_chunks()

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    result = asyncio.run(chatbot._answer_with_tools(
        [], "system", None, [], "low", "gemini-2.5-flash", False, "api-key", "Bearer token",
        event_sink=emit,
    ))

    assert observed["include_thoughts"] is True
    assert result == ("There are two courses.", False, [], "I should verify the account.")
    assert [event for event in events if "thinking" in event or "text" in event] == [
        {"thinking": "I should verify the account."},
        {"text": "There are two courses."},
    ]


def test_gemini_tool_selection_and_execution_emit_live_activity(monkeypatch):
    call = types.FunctionCall(name="get_my_learning_data", args={"category": "courses"}, id="call-1")
    tool_part = types.Part(function_call=call)
    tool_response = SimpleNamespace(candidates=[SimpleNamespace(content=types.Content(
        role="model",
        parts=[tool_part],
    ))])
    answer_response = SimpleNamespace(candidates=[SimpleNamespace(content=types.Content(
        role="model",
        parts=[types.Part(text="You have two courses.")],
    ))])
    responses = iter([
        ("gemini-2.5-flash", tool_response, _empty_stream()),
        ("gemini-2.5-flash", answer_response, _empty_stream()),
    ])
    events = []

    async def fake_stream(*args, **kwargs):
        return next(responses)

    async def fake_dispatch(session_id, name, args, authorization, skill_executed, context=None):
        assert name == "get_my_learning_data"
        assert args == {"category": "courses"}
        return {"courses": {"count": 2}}, skill_executed

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    monkeypatch.setattr(chatbot, "_dispatch_tool", fake_dispatch)
    result = asyncio.run(chatbot._answer_with_tools(
        [],
        "system",
        None,
        [{"name": "get_my_learning_data", "description": "Read account data", "parameters": {"type": "object"}}],
        "low",
        "gemini-2.5-flash",
        False,
        "api-key",
        "Bearer token",
        event_sink=emit,
    ))

    assert result[0] == "You have two courses."
    assert {"status": "Looking up your EduPulse data…"} in events
    assert {"text": "You have two courses."} in events


def test_gemini_executes_composio_tool_and_summarizes_its_result(monkeypatch):
    call = types.FunctionCall(
        name="GMAIL_FETCH_EMAILS",
        args={"query": "from:teacher subject:homework"},
        id="gmail-call",
    )
    tool_part = types.Part(function_call=call)
    tool_response = SimpleNamespace(candidates=[SimpleNamespace(content=types.Content(
        role="model",
        parts=[tool_part],
    ))])
    answer_response = SimpleNamespace(candidates=[SimpleNamespace(content=types.Content(
        role="model",
        parts=[types.Part(text="Your teacher emailed about the homework due Friday.")],
    ))])
    responses = iter([
        ("gemini-2.5-flash", tool_response, _empty_stream()),
        ("gemini-2.5-flash", answer_response, _empty_stream()),
    ])
    calls = []
    events = []

    async def fake_stream(contents, *, config, **kwargs):
        response = next(responses)
        if config.tools[0].function_declarations[0].name == "GMAIL_FETCH_EMAILS":
            calls.append("schema attached")
        if len(calls) > 1:
            function_response = contents[-1].parts[0].function_response
            assert function_response.response == {
                "result": {"emails": [{"subject": "Homework due Friday"}]},
            }
        return response

    async def execute_tool(session_id, name, arguments):
        assert session_id == "composio-session"
        assert name == "GMAIL_FETCH_EMAILS"
        assert arguments == {"query": "from:teacher subject:homework"}
        calls.append("tool executed")
        return {
            "result_type": "completed",
            "data": {"emails": [{"subject": "Homework due Friday"}]},
        }

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.ai, "stream", fake_stream)
    monkeypatch.setattr(chatbot.composio, "execute_tool", execute_tool)
    result = asyncio.run(chatbot._answer_with_tools(
        [],
        "system",
        "composio-session",
        [{
            "name": "GMAIL_FETCH_EMAILS",
            "description": "Fetch emails from Gmail.",
            "parameters": {"type": "object"},
        }],
        "low",
        "gemini-2.5-flash",
        False,
        "api-key",
        "Bearer token",
        event_sink=emit,
    ))

    assert result[0] == "Your teacher emailed about the homework due Friday."
    assert calls == ["schema attached", "tool executed", "schema attached"]
    assert {"text": result[0]} in events
    assert any(event.get("status", "").startswith("Searching connected apps: GMAIL") for event in events)


async def _empty_stream():
    if False:
        yield None


def test_tool_stream_flushes_status_and_answer_events():
    async def run(emit):
        await emit({"status": "Looking up your EduPulse data…"})
        await emit({"text": "Your answer"})
        return "Your answer", True, [], []

    async def collect():
        return [event async for event in _tool_text_stream(run).body_iterator]

    payloads = [
        json.loads(event.removeprefix("data: ").strip())
        for event in asyncio.run(collect())
        if event.startswith("data: {")
    ]
    assert payloads == [
        {"status": "Looking up your EduPulse data…"},
        {"text": "Your answer"},
    ]


def test_openai_tool_chat_streams_progress_and_answer(monkeypatch):
    events = []
    calls = [{
        "id": "call_1",
        "function": {
            "name": "get_my_learning_data",
            "arguments": '{"category":"courses"}',
        },
    }]
    request_count = 0

    async def fake_stream_chat(*args, **kwargs):
        nonlocal request_count
        request_count += 1
        if request_count == 1:
            yield {"text": "Checking your courses. "}
            yield {"tool_calls": calls}
        else:
            yield {"text": "You have two courses."}

    async def fake_dispatch(session_id, name, args, authorization, skill_executed, context=None):
        return {"courses": {"count": 2}}, skill_executed

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.openai_compatible, "stream_chat", fake_stream_chat)
    monkeypatch.setattr(chatbot, "_dispatch_tool", fake_dispatch)
    credentials = SimpleNamespace(
        provider="openai", api_key="key", model="gpt-4o-mini", effort="low", base_url=None,
    )
    result = asyncio.run(chatbot._answer_with_openai_tools(
        [], None, [{
            "name": "get_my_learning_data",
            "description": "Read account data",
            "parameters": {"type": "object"},
        }], credentials, False, "Bearer token", event_sink=emit,
    ))

    assert result[0] == "Checking your courses. You have two courses."
    assert {"status": "Looking up your EduPulse data…"} in events
    assert {"text": "You have two courses."} in events


def test_anthropic_tool_chat_streams_progress_and_answer(monkeypatch):
    events = []
    request_count = 0

    async def fake_stream_chat(*args, **kwargs):
        nonlocal request_count
        request_count += 1
        if request_count == 1:
            yield {"text": "Checking your courses. "}
            yield {"tool_calls": [{
                "id": "tool_1",
                "name": "get_my_learning_data",
                "input": {"category": "courses"},
            }]}
        else:
            yield {"text": "You have two courses."}

    async def fake_dispatch(session_id, name, args, authorization, skill_executed, context=None):
        return {"courses": {"count": 2}}, skill_executed

    async def emit(event):
        events.append(event)

    monkeypatch.setattr(chatbot.anthropic_provider, "stream_chat", fake_stream_chat)
    monkeypatch.setattr(chatbot, "_dispatch_tool", fake_dispatch)
    credentials = SimpleNamespace(api_key="key", model="claude-model")
    result = asyncio.run(chatbot._answer_with_anthropic_tools(
        [], "system", None, [{
            "name": "get_my_learning_data",
            "description": "Read account data",
            "parameters": {"type": "object"},
        }], credentials, "Bearer token", event_sink=emit,
    ))

    assert result[0] == "Checking your courses. You have two courses."
    assert {"status": "Looking up your EduPulse data…"} in events
    assert {"text": "You have two courses."} in events
