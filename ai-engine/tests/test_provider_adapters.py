import asyncio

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
