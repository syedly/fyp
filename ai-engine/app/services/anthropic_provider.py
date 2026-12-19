import json
import logging
from collections.abc import AsyncIterator

import httpx

from ..core.config import settings
from ..core.errors import AIError

log = logging.getLogger("edupulse.ai")
MESSAGES_URL = "https://api.anthropic.com/v1/messages"


def _headers(api_key):
    return {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }


def _request_body(model, system, messages, tools=None, stream=False):
    body = {
        "model": model,
        "max_tokens": 2048,
        "system": system,
        "messages": messages,
        "stream": stream,
    }
    if tools:
        body["tools"] = tools
        body["tool_choice"] = {"type": "auto"}
    return body


def _error(response, body):
    try:
        data = json.loads(body)
        message = data.get("error", {}).get("message") or "Anthropic rejected the request."
    except (ValueError, AttributeError):
        message = "Anthropic rejected the request."
    log.warning("provider=anthropic request failed: status=%s", response.status_code)
    if response.status_code in (401, 403):
        raise AIError(502, "AI_PROVIDER_AUTH_FAILED", "Anthropic rejected the saved API key or permissions. Check the key in AI settings.")
    if response.status_code == 429:
        raise AIError(429, "AI_PROVIDER_RATE_LIMITED", "Anthropic rate limit reached. Please wait and try again.")
    if response.status_code >= 500:
        raise AIError(503, "AI_PROVIDER_UNAVAILABLE", "Anthropic is temporarily unavailable.")
    raise AIError(400, "AI_PROVIDER_BAD_REQUEST", message[:500])


async def complete_chat(api_key, model, system, messages, tools=None):
    timeout = httpx.Timeout(settings.GEMINI_TOTAL_TIMEOUT_SECONDS, connect=15)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False, trust_env=False) as client:
            response = await client.post(
                MESSAGES_URL,
                headers=_headers(api_key),
                json=_request_body(model, system, messages, tools),
            )
    except httpx.TimeoutException:
        raise AIError(504, "AI_PROVIDER_TIMEOUT", "Anthropic took too long to respond. Please try again.")
    except httpx.RequestError as exc:
        log.warning("provider=anthropic connection failed: %s", type(exc).__name__)
        raise AIError(503, "AI_PROVIDER_UNAVAILABLE", "Anthropic is temporarily unavailable.")
    if response.status_code >= 400:
        _error(response, response.content)
    data = response.json()
    blocks = data.get("content") or []
    text = "".join(block.get("text", "") for block in blocks if block.get("type") == "text")
    tool_calls = [
        {"id": block["id"], "name": block["name"], "input": block.get("input", {})}
        for block in blocks if block.get("type") == "tool_use"
    ]
    return {"text": text, "tool_calls": tool_calls, "blocks": blocks}


async def stream_chat(api_key, model, system, messages) -> AsyncIterator[dict]:
    timeout = httpx.Timeout(settings.GEMINI_TOTAL_TIMEOUT_SECONDS, connect=15)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False, trust_env=False) as client:
            async with client.stream(
                "POST",
                MESSAGES_URL,
                headers=_headers(api_key),
                json=_request_body(model, system, messages, stream=True),
            ) as response:
                if response.status_code >= 400:
                    _error(response, await response.aread())
                async for line in response.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    try:
                        event = json.loads(line[6:])
                    except ValueError:
                        continue
                    if event.get("type") != "content_block_delta":
                        continue
                    delta = event.get("delta") or {}
                    if delta.get("type") == "text_delta" and delta.get("text"):
                        yield {"text": delta["text"]}
    except httpx.TimeoutException:
        raise AIError(504, "AI_PROVIDER_TIMEOUT", "Anthropic took too long to respond. Please try again.")
    except httpx.RequestError as exc:
        log.warning("provider=anthropic connection failed: %s", type(exc).__name__)
        raise AIError(503, "AI_PROVIDER_UNAVAILABLE", "Anthropic is temporarily unavailable.")
