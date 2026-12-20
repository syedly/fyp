"""Unit tests for the model fallback chain. No real API calls: a fake client returns scripted results."""
import asyncio

import httpx
import pytest
from google.genai import errors
from google.genai import types

from app.core.config import settings
from app.core.errors import AIError
from app.services.gemini import ModelRouter, BUSY_MESSAGE

STATUS = {400: "INVALID_ARGUMENT", 401: "UNAUTHENTICATED", 403: "PERMISSION_DENIED", 404: "NOT_FOUND",
          429: "RESOURCE_EXHAUSTED", 500: "INTERNAL", 503: "UNAVAILABLE", 504: "DEADLINE_EXCEEDED"}


def api_error(code, message="boom", retry_delay=None):
    body = {"error": {"code": code, "message": message, "status": STATUS[code]}}
    if retry_delay:
        body["error"]["details"] = [{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": retry_delay}]
    cls = errors.ClientError if code < 500 else errors.ServerError
    return cls(code, body)


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


class FakeModels:
    """script: model -> list of outcomes, consumed one per call. An outcome is an Exception or 'ok'."""

    def __init__(self, script):
        self.script = {m: list(v) for m, v in script.items()}
        self.calls = []

    async def generate_content(self, model, contents, config):
        self.calls.append((model, config.thinking_config.thinking_level.value))
        outcome = self.script[model].pop(0) if self.script.get(model) else "ok"
        if isinstance(outcome, BaseException):
            raise outcome
        return f"answer from {model}"


class FakeClient:
    def __init__(self, script):
        self.models = FakeModels(script)


def make(script, models=("m1", "m2", "m3")):
    clock = Clock()
    client = FakeClient(script)
    return ModelRouter(models=list(models), client=client, clock=clock), client.models, clock


def run(coro):
    return asyncio.run(coro)


@pytest.mark.parametrize("code", [429, 503, 404, 500, 504])
def test_falls_through_to_next_model(code):
    router, fake, _ = make({"m1": [api_error(code)]})
    response, model = run(router.generate("hi"))
    assert (response, model) == ("answer from m2", "m2")
    assert [c[0] for c in fake.calls] == ["m1", "m2"]


def test_timeout_falls_through():
    router, fake, _ = make({"m1": [httpx.ReadTimeout("slow")]})
    _, model = run(router.generate("hi"))
    assert model == "m2"


def test_stops_on_401_without_trying_next_model():
    router, fake, _ = make({"m1": [api_error(401, "API key not valid")]})
    with pytest.raises(AIError) as exc:
        run(router.generate("hi"))
    assert (exc.value.status, exc.value.code) == (502, "AI_CONFIG_ERROR")
    assert "API key not valid" in exc.value.message
    assert [c[0] for c in fake.calls] == ["m1"]


def test_stops_on_403():
    router, fake, _ = make({"m1": [api_error(403)]})
    with pytest.raises(AIError) as exc:
        run(router.generate("hi"))
    assert exc.value.code == "AI_CONFIG_ERROR"
    assert len(fake.calls) == 1


def test_stops_on_400_bad_input():
    router, fake, _ = make({"m1": [api_error(400, "Request contains an invalid argument.")]})
    with pytest.raises(AIError) as exc:
        run(router.generate("hi"))
    assert (exc.value.status, exc.value.code) == (422, "AI_BAD_INPUT")
    assert len(fake.calls) == 1


def test_all_models_fail_returns_busy():
    router, _, _ = make({"m1": [api_error(503)], "m2": [api_error(429)], "m3": [api_error(500)]})
    with pytest.raises(AIError) as exc:
        run(router.generate("hi"))
    assert (exc.value.status, exc.value.code, exc.value.message) == (503, "AI_BUSY", BUSY_MESSAGE)


def test_429_model_skipped_during_cooldown_then_retried():
    router, fake, clock = make({"m1": [api_error(429)]})
    run(router.generate("hi"))  # m1 -> 429, m2 answers
    fake.calls.clear()
    clock.now += 59
    run(router.generate("hi"))
    assert [c[0] for c in fake.calls] == ["m2"]  # m1 still cooling down
    fake.calls.clear()
    clock.now += 2  # 61 s after the 429
    _, model = run(router.generate("hi"))
    assert model == "m1"


def test_429_uses_google_retry_delay():
    router, fake, clock = make({"m1": [api_error(429, retry_delay="5s")]})
    run(router.generate("hi"))
    fake.calls.clear()
    clock.now += 6
    _, model = run(router.generate("hi"))
    assert model == "m1"


def test_503_model_skipped_for_overload_cooldown_then_retried():
    cooldown = settings.GEMINI_OVERLOAD_COOLDOWN_SECONDS
    router, fake, clock = make({"m1": [api_error(503)]})
    run(router.generate("hi"))
    fake.calls.clear()
    clock.now += cooldown - 1
    run(router.generate("hi"))
    assert [c[0] for c in fake.calls] == ["m2"]
    fake.calls.clear()
    clock.now += 2
    _, model = run(router.generate("hi"))
    assert model == "m1"


def test_404_model_skipped_until_restart():
    router, fake, clock = make({"m1": [api_error(404, "model not found")]})
    run(router.generate("hi"))
    fake.calls.clear()
    clock.now += 10 ** 7
    _, model = run(router.generate("hi"))
    assert model == "m2"
    assert "m1" not in [c[0] for c in fake.calls]


def test_unsupported_thinking_level_retries_same_model_one_level_up():
    msg = "Thinking level MINIMAL is not supported for this model. Please retry with other thinking level."
    router, fake, _ = make({"m1": [api_error(400, msg)]})
    _, model = run(router.generate("hi", level="minimal"))
    assert model == "m1"
    assert fake.calls == [("m1", "MINIMAL"), ("m1", "LOW")]
    fake.calls.clear()
    run(router.generate("hi", level="minimal"))  # remembered: goes straight to LOW
    assert fake.calls == [("m1", "LOW")]


def test_model_router_preserves_include_thoughts_when_applying_thinking_level():
    router, _, _ = make({})
    config = types.GenerateContentConfig(
        thinking_config=types.ThinkingConfig(include_thoughts=True),
    )

    updated = router._with_thinking(config, "m1", "low", "test")

    assert updated.thinking_config.thinking_level.value == "LOW"
    assert updated.thinking_config.include_thoughts is True


def test_stream_falls_back_before_first_chunk():
    class Stream:
        def __init__(self, chunks):
            self.chunks = list(chunks)

        def __aiter__(self):
            return self

        async def __anext__(self):
            if not self.chunks:
                raise StopAsyncIteration
            return self.chunks.pop(0)

    class StreamModels(FakeModels):
        async def generate_content_stream(self, model, contents, config):
            self.calls.append((model, config.thinking_config.thinking_level.value))
            if model == "m1":
                raise api_error(503)
            return Stream(["a", "b"])

    clock = Clock()
    client = FakeClient({})
    client.models = StreamModels({})
    router = ModelRouter(models=["m1", "m2"], client=client, clock=clock)

    async def go():
        model, first, rest = await router.stream("hi")
        return model, first, [c async for c in rest]

    assert run(go()) == ("m2", "a", ["b"])
