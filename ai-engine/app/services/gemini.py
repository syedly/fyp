"""Shared Gemini caller with a model fallback chain. Every Gemini call in the AI engine goes through `ai`."""
import asyncio
import hashlib
import logging
import math
import re
import threading
import time

import httpx
from google import genai
from google.genai import errors, types

from ..core.config import settings
from ..core.errors import AIError

log = logging.getLogger("edupulse.ai")

BUSY_MESSAGE = "AI is busy right now, please try again in a few minutes."
LEVELS = ["minimal", "low", "medium", "high"]
RATE_LIMIT_COOLDOWN_SECONDS = 60
# Statuses that mean "this model can't answer right now", so the next model is tried.
OVERLOADED = {500, 502, 503, 504}


def _retry_delay_seconds(err: errors.APIError):
    """Google's RetryInfo.retryDelay (e.g. "37s") from a 429 body, if present."""
    details = err.details if isinstance(err.details, dict) else {}
    error = details.get("error", details)
    for d in (error.get("details") if isinstance(error, dict) else None) or []:
        if isinstance(d, dict) and str(d.get("@type", "")).endswith("RetryInfo"):
            m = re.match(r"^\s*([\d.]+)s\s*$", str(d.get("retryDelay", "")))
            if m:
                return float(m.group(1))
    return None


def _is_unsupported_thinking_level(err: errors.APIError) -> bool:
    return err.code == 400 and "thinking level" in (err.message or "").lower()


class ModelRouter:
    """Tries each model in order; remembers which models to skip and for how long."""

    def __init__(self, models=None, client=None, clock=time.monotonic):
        self._models = models  # None = settings.model_chain()
        self._client = client
        self._clock = clock
        self._lock = threading.Lock()
        self._skip_until: dict[tuple[str, str], float] = {}
        self._min_level: dict[tuple[str, str], int] = {}  # learned per credential and model

    @property
    def client(self):
        if self._client is None:
            raise AIError(400, "AI_KEY_REQUIRED", "Add your Gemini API key in AI settings first.")
        return self._client

    def _client_for(self, api_key):
        if self._client is not None:
            return self._client
        if not api_key:
            raise AIError(400, "AI_KEY_REQUIRED", "Add your Gemini API key in AI settings first.")
        return genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(retry_options=types.HttpRetryOptions(attempts=1)),
        ).aio

    @staticmethod
    def _credential_scope(api_key):
        return hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:16] if api_key else "test"

    def chain(self) -> list[str]:
        return list(self._models) if self._models is not None else settings.model_chain()

    def new_deadline(self) -> float:
        """Shared time limit for all Gemini calls of one request."""
        return self._clock() + settings.GEMINI_TOTAL_TIMEOUT_SECONDS

    def reset(self):
        with self._lock:
            self._skip_until.clear()
            self._min_level.clear()

    # --- cooldowns -------------------------------------------------------
    def _skip(self, model: str, seconds: float, scope: str):
        with self._lock:
            self._skip_until[(scope, model)] = self._clock() + seconds

    def _skipped(self, model: str, scope: str) -> bool:
        with self._lock:
            return self._skip_until.get((scope, model), 0) > self._clock()

    # --- thinking level --------------------------------------------------
    def _level_index(self, model: str, wanted: str, scope: str) -> int:
        wanted_idx = LEVELS.index(wanted.lower()) if wanted.lower() in LEVELS else 0
        with self._lock:
            return max(wanted_idx, self._min_level.get((scope, model), 0))

    def _bump_level(self, model: str, wanted: str, scope: str) -> bool:
        idx = self._level_index(model, wanted, scope)
        if idx + 1 >= len(LEVELS):
            return False
        with self._lock:
            self._min_level[(scope, model)] = idx + 1
        log.info("model=%s does not support thinking level %s, using %s", model, LEVELS[idx], LEVELS[idx + 1])
        return True

    def _with_thinking(self, config, model: str, wanted: str, scope: str):
        level = LEVELS[self._level_index(model, wanted, scope)].upper()
        existing = getattr(config, "thinking_config", None)
        include_thoughts = bool(getattr(existing, "include_thoughts", False))
        thinking_config = types.ThinkingConfig(
            thinking_level=level,
            include_thoughts=include_thoughts,
        )
        return config.model_copy(update={"thinking_config": thinking_config})

    # --- error handling --------------------------------------------------
    def _handle_api_error(self, model: str, purpose: str, e: errors.APIError, scope: str):
        """Raises for errors that another model can't fix; otherwise records a cooldown."""
        log.warning("purpose=%s model=%s failed: status=%s %s msg=%s", purpose, model, e.code, e.status, e.message)
        if e.code in (401, 403):
            raise AIError(502, "AI_CONFIG_ERROR", f"The AI service rejected our API key or permissions: {e.message}")
        if e.code == 404:
            self._skip(model, math.inf, scope)
        elif e.code == 429:
            self._skip(model, _retry_delay_seconds(e) or RATE_LIMIT_COOLDOWN_SECONDS, scope)
        elif e.code in OVERLOADED:
            self._skip(model, settings.GEMINI_OVERLOAD_COOLDOWN_SECONDS, scope)
        else:  # 400 and any other client error: bad request, a different model won't help
            raise AIError(422, "AI_BAD_INPUT", f"The AI service rejected the request: {e.message}")

    async def _run(self, purpose: str, level: str, deadline, call, models=None, scope="test"):
        """Runs `call(model, level)` on each model until one succeeds."""
        level = level or settings.GEMINI_THINKING_LEVEL
        if deadline is None:
            deadline = self.new_deadline()
        chain = models or self.chain()
        for model in chain:
            if self._skipped(model, scope):
                log.info("purpose=%s model=%s skipped (cooling down)", purpose, model)
                continue
            while True:  # repeats only when the thinking level had to be raised for this model
                remaining = deadline - self._clock()
                if remaining <= 1:
                    log.error("purpose=%s gave up: total time limit reached", purpose)
                    raise AIError(503, "AI_BUSY", BUSY_MESSAGE)
                started = self._clock()
                try:
                    result = await asyncio.wait_for(
                        call(model, level), timeout=min(settings.GEMINI_CALL_TIMEOUT_SECONDS, remaining)
                    )
                except errors.APIError as e:
                    if _is_unsupported_thinking_level(e) and self._bump_level(model, level, scope):
                        continue
                    self._handle_api_error(model, purpose, e, scope)
                    break
                except (asyncio.TimeoutError, httpx.TransportError) as e:
                    log.warning("purpose=%s model=%s failed: %s %s", purpose, model, type(e).__name__, e)
                    self._skip(model, settings.GEMINI_OVERLOAD_COOLDOWN_SECONDS, scope)
                    break
                log.info("purpose=%s model=%s answered in %.1fs", purpose, model, self._clock() - started)
                return model, result
        log.error("purpose=%s all models failed or are cooling down: %s", purpose, ", ".join(chain))
        raise AIError(503, "AI_BUSY", BUSY_MESSAGE)

    async def generate(self, contents, *, config=None, purpose="quiz", level=None, deadline=None, models=None, api_key=None):
        """Returns (response, model_name)."""
        base = config or types.GenerateContentConfig()
        client = self._client_for(api_key)
        scope = self._credential_scope(api_key)

        async def call(model, lvl):
            cfg = self._with_thinking(base, model, lvl, scope)
            return await client.models.generate_content(model=model, contents=contents, config=cfg)

        model, response = await self._run(purpose, level, deadline, call, models=models, scope=scope)
        return response, model

    async def stream(self, contents, *, config=None, purpose="chat", level=None, deadline=None, models=None, api_key=None):
        """Opens a stream and waits for its first chunk (fallback is only possible until then).

        Returns (model_name, first_chunk_or_None, async_iterator_of_remaining_chunks)."""
        base = config or types.GenerateContentConfig()
        client = self._client_for(api_key)
        scope = self._credential_scope(api_key)

        async def call(model, lvl):
            cfg = self._with_thinking(base, model, lvl, scope)
            stream = await client.models.generate_content_stream(model=model, contents=contents, config=cfg)
            try:
                first = await stream.__anext__()
            except StopAsyncIteration:
                first = None
            return first, stream

        model, (first, stream) = await self._run(purpose, level, deadline, call, models=models, scope=scope)
        return model, first, stream


ai = ModelRouter()
