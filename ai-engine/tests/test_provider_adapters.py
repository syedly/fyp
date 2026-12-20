import asyncio
import json

import numpy as np
import pytest
from mem0.configs.embeddings.base import BaseEmbedderConfig

from app.core.errors import AIError
from app.services import local_embedding, openai_compatible, provider_ai


def test_custom_openai_endpoint_blocks_private_networks():
    with pytest.raises(AIError) as exc:
        asyncio.run(openai_compatible._endpoint("custom", "https://127.0.0.1/v1"))

    assert exc.value.code == "INVALID_URL"


def test_openai_compatible_request_only_sends_reasoning_effort_to_supported_model_families():
    ordinary = openai_compatible._request_body(
        "openai/gpt-4o-mini", [{"role": "user", "content": "hi"}], "high", False,
    )
    reasoning = openai_compatible._request_body(
        "o3-mini", [{"role": "user", "content": "hi"}], "high", False,
    )

    assert "reasoning_effort" not in ordinary
    assert ordinary["max_tokens"] == 2048
    assert reasoning["reasoning_effort"] == "high"
    assert reasoning["max_completion_tokens"] == 2048


def test_openai_compatible_stream_yields_text_and_reassembles_tool_call_arguments(monkeypatch):
    observed = {}

    class FakeResponse:
        status_code = 200

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def aiter_lines(self):
            for payload in [
                {"choices": [{"delta": {"content": "Checking "}}]},
                {"choices": [{"delta": {"tool_calls": [{
                    "index": 0,
                    "id": "call_1",
                    "function": {"name": "get_my_learning_data", "arguments": '{"category":'},
                }]}}]},
                {"choices": [{"delta": {"tool_calls": [{
                    "index": 0,
                    "function": {"arguments": '"courses"}'},
                }]}}]},
                "[DONE]",
            ]:
                yield "data: " + (payload if isinstance(payload, str) else json.dumps(payload))

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        def stream(self, method, endpoint, headers, json):
            observed.update(method=method, endpoint=endpoint, body=json)
            return FakeResponse()

    monkeypatch.setattr(openai_compatible.httpx, "AsyncClient", FakeClient)
    tools = [{"type": "function", "function": {"name": "get_my_learning_data"}}]

    async def collect():
        return [item async for item in openai_compatible.stream_chat(
            "openai", "key", "gpt-4o-mini", [], "low", tools=tools,
        )]

    events = asyncio.run(collect())
    assert events[0] == {"text": "Checking "}
    assert events[1]["tool_calls"][0]["id"] == "call_1"
    assert events[1]["tool_calls"][0]["function"] == {
        "name": "get_my_learning_data",
        "arguments": '{"category":"courses"}',
    }
    assert observed["body"]["stream"] is True
    assert observed["body"]["tools"] == tools


def test_anthropic_stream_yields_tool_use_after_reassembling_json(monkeypatch):
    from app.services import anthropic_provider

    class FakeResponse:
        status_code = 200

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def aiter_lines(self):
            events = [
                {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Checking "}},
                {"type": "content_block_start", "index": 1, "content_block": {
                    "type": "tool_use", "id": "tool_1", "name": "get_my_learning_data", "input": {},
                }},
                {"type": "content_block_delta", "index": 1, "delta": {
                    "type": "input_json_delta", "partial_json": '{"category":',
                }},
                {"type": "content_block_delta", "index": 1, "delta": {
                    "type": "input_json_delta", "partial_json": '"courses"}',
                }},
            ]
            for event in events:
                yield "data: " + json.dumps(event)

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        def stream(self, method, endpoint, headers, json):
            return FakeResponse()

    monkeypatch.setattr(anthropic_provider.httpx, "AsyncClient", FakeClient)

    async def collect():
        return [item async for item in anthropic_provider.stream_chat(
            "key", "claude-model", "system", [], tools=[{"name": "get_my_learning_data"}],
        )]

    events = asyncio.run(collect())
    assert events[0] == {"text": "Checking "}
    assert events[1]["tool_calls"] == [{
        "id": "tool_1",
        "name": "get_my_learning_data",
        "input": {"category": "courses"},
    }]


def test_custom_provider_generation_uses_the_user_key_model_and_base_url(monkeypatch):
    calls = {}

    async def fake_complete(provider, api_key, model, messages, effort, web_search=False, **kwargs):
        calls.update({
            "provider": provider,
            "api_key": api_key,
            "model": model,
            "messages": messages,
            "effort": effort,
            "web_search": web_search,
            **kwargs,
        })
        return {"content": '{"ok": true}'}, []

    monkeypatch.setattr(openai_compatible, "complete_chat", fake_complete)
    text, model = asyncio.run(provider_ai.generate_text(
        "create JSON",
        provider="custom",
        api_key="user-owned-key",
        model="custom-model",
        effort="high",
        base_url="https://api.example.com/v1",
        response_schema={"type": "object"},
        purpose="quiz",
    ))

    assert (text, model) == ('{"ok": true}', "custom-model")
    assert calls["provider"] == "custom"
    assert calls["api_key"] == "user-owned-key"
    assert calls["model"] == "custom-model"
    assert calls["base_url"] == "https://api.example.com/v1"
    assert calls["response_format"] == {"type": "json_object"}


@pytest.mark.parametrize("model, expected_models", [
    ("default", ["gemini-primary", "gemini-fallback"]),
    ("gemini-custom", ["gemini-custom"]),
])
def test_gemini_generation_uses_fallback_chain_for_default_model(monkeypatch, model, expected_models):
    calls = {}

    async def fake_generate(prompt, **kwargs):
        calls.update(kwargs)
        return type("Response", (), {"text": "generated"})(), "gemini-primary"

    monkeypatch.setattr(
        provider_ai.settings.__class__,
        "model_chain",
        lambda self: ["gemini-primary", "gemini-fallback"],
    )
    monkeypatch.setattr(provider_ai.ai, "generate", fake_generate)

    text, used_model = asyncio.run(provider_ai.generate_text(
        "generate quiz",
        provider="gemini",
        api_key="user-owned-key",
        model=model,
        purpose="quiz",
    ))

    assert text == "generated"
    assert used_model == "gemini-primary"
    assert calls["models"] == expected_models


def test_local_fastembed_reuses_model_and_produces_vectors(monkeypatch):
    class FakeDenseModel:
        embedding_size = 384

        def __init__(self):
            self.calls = []

        def embed(self, texts):
            self.calls.append(list(texts))
            return iter([np.array([1.0, 0.0]), np.array([0.0, 1.0])][:len(self.calls[-1])])

    fake = FakeDenseModel()
    monkeypatch.setattr(local_embedding, "TextEmbedding", lambda model_name: fake)
    monkeypatch.setattr(local_embedding.CachedFastEmbedEmbedding, "_dense_model", None)
    first = local_embedding.CachedFastEmbedEmbedding(BaseEmbedderConfig(model=local_embedding.MODEL_NAME))
    second = local_embedding.CachedFastEmbedEmbedding(BaseEmbedderConfig(model=local_embedding.MODEL_NAME))

    assert first.dense_model is second.dense_model is fake
    assert first.config.embedding_dims == 384
    assert first.embed("one\nline", "add") == [1.0, 0.0]
    assert first.embed_batch(["first", "second"]) == [[1.0, 0.0], [0.0, 1.0]]
