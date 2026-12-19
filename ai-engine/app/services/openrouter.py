import json
import logging
from collections.abc import AsyncIterator

import httpx

from ..core.config import settings
from ..core.errors import AIError

log = logging.getLogger("edupulse.ai")
CHAT_COMPLETIONS_URL = "https://openrouter.ai/api/v1/chat/completions"


def _request_body(model, messages, effort, web_search, tools=None, stream=False):
    body = {
        "model": model,
        "messages": messages,
        "stream": stream,
        "max_tokens": 2048,
    }
    if effort:
        body["reasoning_effort"] = effort
    if web_search:
        body["plugins"] = [{"id": "web"}]
    if tools:
        body["tools"] = tools
        body["tool_choice"] = "auto"
    return body


def _error(response, body):
    try:
        data = json.loads(body)
        error = data.get("error", {})
        message = error.get("message") or "OpenRouter rejected the chat request."
        code = str(error.get("code") or "")
    except (ValueError, AttributeError):
        message, code = "OpenRouter rejected the chat request.", ""
    log.warning("OpenRouter request failed: status=%s code=%s", response.status_code, code)
    if response.status_code in (401, 403):
        raise AIError(502, "OPENROUTER_AUTH_FAILED", "OpenRouter rejected this API key. Check your key in chat settings.")
    if response.status_code == 429:
        raise AIError(429, "RATE_LIMITED", "OpenRouter rate limit reached. Please wait and try again.")
    if response.status_code >= 500:
        raise AIError(503, "OPENROUTER_UNAVAILABLE", "OpenRouter is temporarily unavailable.")
    raise AIError(400, "OPENROUTER_BAD_REQUEST", message[:500])


def _headers(api_key):
    return {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": settings.CLIENT_URL,
        "X-OpenRouter-Title": "EduPulse",
    }


async def stream_chat(api_key, model, messages, effort, web_search) -> AsyncIterator[dict]:
    timeout = httpx.Timeout(settings.GEMINI_TOTAL_TIMEOUT_SECONDS, connect=15)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream(
                "POST",
                CHAT_COMPLETIONS_URL,
                headers=_headers(api_key),
                json=_request_body(model, messages, effort, web_search, stream=True),
            ) as response:
                if response.status_code >= 400:
                    _error(response, await response.aread())
                sources = []
                async for line in response.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    data = line[6:]
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                    except ValueError:
                        continue
                    choices = chunk.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0].get("delta") or {}
                    content = delta.get("content")
                    if isinstance(content, str) and content:
                        yield {"text": content}
                    elif isinstance(content, list):
                        for part in content:
                            if isinstance(part, dict) and part.get("type") == "text" and part.get("text"):
                                yield {"text": part["text"]}
                    sources.extend(_citations(delta.get("annotations")))
                if sources:
                    yield {"sources": _unique_sources(sources)}
    except httpx.TimeoutException:
        raise AIError(504, "OPENROUTER_TIMEOUT", "OpenRouter took too long to respond. Please try again.")
    except httpx.RequestError as exc:
        log.warning("OpenRouter connection failed: %s", type(exc).__name__)
        raise AIError(503, "OPENROUTER_UNAVAILABLE", "OpenRouter is temporarily unavailable.")


async def complete_chat(api_key, model, messages, effort, web_search, tools=None):
    timeout = httpx.Timeout(settings.GEMINI_TOTAL_TIMEOUT_SECONDS, connect=15)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(
                CHAT_COMPLETIONS_URL,
                headers=_headers(api_key),
                json=_request_body(model, messages, effort, web_search, tools=tools),
            )
    except httpx.TimeoutException:
        raise AIError(504, "OPENROUTER_TIMEOUT", "OpenRouter took too long to respond. Please try again.")
    except httpx.RequestError as exc:
        log.warning("OpenRouter connection failed: %s", type(exc).__name__)
        raise AIError(503, "OPENROUTER_UNAVAILABLE", "OpenRouter is temporarily unavailable.")
    if response.status_code >= 400:
        _error(response, response.content)
    data = response.json()
    choice = (data.get("choices") or [{}])[0]
    message = choice.get("message") or {}
    return message, _unique_sources(_citations(message.get("annotations")))


def _citations(annotations):
    sources = []
    for annotation in annotations or []:
        citation = annotation.get("url_citation") if isinstance(annotation, dict) else None
        if not isinstance(citation, dict):
            continue
        url = citation.get("url")
        if isinstance(url, str) and url.startswith(("https://", "http://")):
            sources.append({"title": str(citation.get("title") or url)[:200], "url": url[:2000]})
    return sources


def _unique_sources(sources):
    unique = {}
    for source in sources:
        unique[source["url"]] = source
    return list(unique.values())[:10]
