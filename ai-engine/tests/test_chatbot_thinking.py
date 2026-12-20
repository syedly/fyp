import asyncio
import json
from types import SimpleNamespace

from app.routers import chatbot
from app.routers.chatbot import _response_text_parts, _text_stream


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

    async def fake_generate(contents, *, config, **kwargs):
        observed["include_thoughts"] = config.thinking_config.include_thoughts
        response = SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[
            SimpleNamespace(function_call=None, text="I should verify the account.", thought=True),
            SimpleNamespace(function_call=None, text="There are two courses.", thought=False),
        ]))])
        return response, "gemini-2.5-flash"

    monkeypatch.setattr(chatbot.ai, "generate", fake_generate)
    result = asyncio.run(chatbot._answer_with_tools(
        [], "system", None, [], "low", "gemini-2.5-flash", False, "api-key", "Bearer token",
    ))

    assert observed["include_thoughts"] is True
    assert result == ("There are two courses.", False, [], "I should verify the account.")
