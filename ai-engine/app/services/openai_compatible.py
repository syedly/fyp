import asyncio
import json
import logging
from collections.abc import AsyncIterator
from urllib.parse import urlparse

import httpx

from ..core.config import settings
from ..core.errors import AIError
from .url_scraper import check_url

log = logging.getLogger("edupulse.ai")

OPENAI_URL = "https://api.openai.com/v1"
OPENROUTER_URL = "https://openrouter.ai/api/v1"


async def _endpoint(provider: str, base_url: str | None) -> str:
    if provider == "openai":
        root = OPENAI_URL
    elif provider == "openrouter":
        root = OPENROUTER_URL
    else:
        parsed = urlparse(base_url or "")
        if parsed.scheme != "https" or not parsed.hostname or parsed.query or parsed.fragment:
            raise AIError(422, "INVALID_PROVIDER_URL", "Use a public HTTPS API base URL without query parameters.")
        await asyncio.to_thread(check_url, base_url)
        root = (base_url or "").rstrip("/")
    return f"{root.rstrip('/')}/chat/completions"


def _headers(provider: str, api_key: str):
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    if provider == "openrouter":
        headers["HTTP-Referer"] = settings.CLIENT_URL
        headers["X-OpenRouter-Title"] = "EduPulse"
    return headers


def _request_body(model, messages, effort, web_search, tools=None, stream=False, response_format=None):
    model_id = model.rsplit("/", 1)[-1].lower()
    reasoning_model = model_id.startswith(("o1", "o3", "o4", "gpt-5"))
    body = {
        "model": model,
        "messages": messages,
        "stream": stream,
    }
    body["max_completion_tokens" if reasoning_model else "max_tokens"] = 2048
    if effort and reasoning_model:
        body["reasoning_effort"] = effort
    if web_search:
        body["plugins"] = [{"id": "web"}]
    if tools:
        body["tools"] = tools
        body["tool_choice"] = "auto"
    if response_format:
        body["response_format"] = response_format
    return body


def _error(response, body, provider):
    try:
        data = json.loads(body)
        error = data.get("error", {})
        message = error.get("message") or f"{provider} rejected the request."
        code = str(error.get("code") or "")
    except (ValueError, AttributeError):
        message, code = f"{provider} rejected the request.", ""
    log.warning("provider=%s request failed: status=%s code=%s", provider, response.status_code, code[:80])
    if response.status_code in (401, 403):
        raise AIError(502, "AI_PROVIDER_AUTH_FAILED", f"{provider} rejected the saved API key or permissions. Check the key in AI settings.")
    if response.status_code == 429:
        raise AIError(429, "AI_PROVIDER_RATE_LIMITED", f"{provider} rate limit reached. Please wait and try again.")
    if response.status_code >= 500:
        raise AIError(503, "AI_PROVIDER_UNAVAILABLE", f"{provider} is temporarily unavailable.")
    raise AIError(400, "AI_PROVIDER_BAD_REQUEST", message[:500])


async def complete_chat(
    provider, api_key, model, messages, effort, web_search=False, tools=None,
    response_format=None, base_url=None,
):
    endpoint = await _endpoint(provider, base_url)
    timeout = httpx.Timeout(settings.GEMINI_TOTAL_TIMEOUT_SECONDS, connect=15)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False, trust_env=False) as client:
            response = await client.post(
                endpoint,
                headers=_headers(provider, api_key),
                json=_request_body(model, messages, effort, web_search, tools, response_format=response_format),
            )
    except httpx.TimeoutException:
        raise AIError(504, "AI_PROVIDER_TIMEOUT", f"{provider} took too long to respond. Please try again.")
    except httpx.RequestError as exc:
        log.warning("provider=%s connection failed: %s", provider, type(exc).__name__)
        raise AIError(503, "AI_PROVIDER_UNAVAILABLE", f"{provider} is temporarily unavailable.")
    if response.status_code >= 400:
        _error(response, response.content, provider)
    data = response.json()
    choice = (data.get("choices") or [{}])[0]
    return choice.get("message") or {}, _unique_sources(_citations((choice.get("message") or {}).get("annotations")))


async def stream_chat(
    provider, api_key, model, messages, effort, web_search=False, base_url=None, tools=None,
) -> AsyncIterator[dict]:
    endpoint = await _endpoint(provider, base_url)
    timeout = httpx.Timeout(settings.GEMINI_TOTAL_TIMEOUT_SECONDS, connect=15)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False, trust_env=False) as client:
            async with client.stream(
                "POST",
                endpoint,
                headers=_headers(provider, api_key),
                json=_request_body(model, messages, effort, web_search, tools=tools, stream=True),
            ) as response:
                if response.status_code >= 400:
                    _error(response, await response.aread(), provider)
                sources = []
                tool_calls = {}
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
                    for call in delta.get("tool_calls") or []:
                        if not isinstance(call, dict):
                            continue
                        index = call.get("index")
                        if not isinstance(index, int):
                            continue
                        saved = tool_calls.setdefault(index, {
                            "id": "",
                            "type": "function",
                            "function": {"name": "", "arguments": ""},
                        })
                        if isinstance(call.get("id"), str):
                            saved["id"] = call["id"]
                        function = call.get("function") or {}
                        if isinstance(function.get("name"), str):
                            saved["function"]["name"] += function["name"]
                        if isinstance(function.get("arguments"), str):
                            saved["function"]["arguments"] += function["arguments"]
                    sources.extend(_citations(delta.get("annotations")))
                if tool_calls:
                    yield {"tool_calls": [tool_calls[index] for index in sorted(tool_calls)]}
                if sources:
                    yield {"sources": _unique_sources(sources)}
    except httpx.TimeoutException:
        raise AIError(504, "AI_PROVIDER_TIMEOUT", f"{provider} took too long to respond. Please try again.")
    except httpx.RequestError as exc:
        log.warning("provider=%s connection failed: %s", provider, type(exc).__name__)
        raise AIError(503, "AI_PROVIDER_UNAVAILABLE", f"{provider} is temporarily unavailable.")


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
    unique = {source["url"]: source for source in sources}
    return list(unique.values())[:10]
