import json

from google.genai import types

from ..core.config import settings
from ..core.errors import AIError
from . import anthropic_provider, openai_compatible
from .gemini import ai


async def generate_text(
    prompt: str,
    *,
    provider: str,
    api_key: str,
    model: str,
    effort: str = "low",
    base_url: str | None = None,
    response_schema: dict | None = None,
    purpose: str = "generation",
) -> tuple[str, str]:
    if not api_key:
        raise AIError(400, "AI_KEY_REQUIRED", "Add your AI provider API key in AI settings first.")

    if provider == "gemini":
        config = None
        if response_schema:
            config = types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=response_schema,
            )
        selected_model = model
        if selected_model == "default":
            selected_model = settings_default_gemini_model()
        response, used_model = await ai.generate(
            prompt,
            config=config,
            purpose=purpose,
            level=effort,
            models=[selected_model],
            api_key=api_key,
        )
        return response.text or "", used_model

    if provider in ("openai", "openrouter", "custom"):
        response_format = {"type": "json_object"} if response_schema else None
        message, _ = await openai_compatible.complete_chat(
            provider,
            api_key,
            model,
            [{"role": "user", "content": prompt}],
            effort,
            response_format=response_format,
            base_url=base_url,
        )
        return _text_content(message.get("content")), model

    if provider == "anthropic":
        response = await anthropic_provider.complete_chat(
            api_key,
            model,
            "Return only the requested content. Follow the user's output format exactly.",
            [{"role": "user", "content": prompt}],
        )
        return response["text"], model

    raise AIError(400, "AI_PROVIDER_UNSUPPORTED", "Choose a supported AI provider in AI settings.")


def settings_default_gemini_model() -> str:
    return settings.model_chain()[0]


def _text_content(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(
            item.get("text", "")
            for item in content
            if isinstance(item, dict) and item.get("type") == "text"
        )
    return json.dumps(content, ensure_ascii=False) if content else ""
