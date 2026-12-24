from typing import Literal

from fastapi import Header
from pydantic import BaseModel

from .config import settings
from .errors import AIError

Provider = Literal["gemini", "openai", "anthropic", "openrouter", "custom"]


class AIProviderCredentials(BaseModel):
    provider: Provider
    api_key: str
    model: str
    effort: Literal["minimal", "low", "medium", "high"] = "low"
    base_url: str | None = None


async def get_ai_credentials(
    provider: Provider | None = Header(default=None, alias="X-AI-Provider"),
    api_key: str | None = Header(default=None, alias="X-AI-API-Key"),
    model: str | None = Header(default=None, alias="X-AI-Model"),
    effort: Literal["minimal", "low", "medium", "high"] = Header(default="low", alias="X-AI-Effort"),
    base_url: str | None = Header(default=None, alias="X-AI-Base-URL"),
) -> AIProviderCredentials:
    # No key of the user's own: Gemini requests use the university's key from the engine's .env.
    if not api_key and provider in (None, "gemini") and settings.GEMINI_API_KEY:
        provider, api_key, model = "gemini", settings.GEMINI_API_KEY, model or "default"
    if not provider or not api_key:
        raise AIError(400, "AI_KEY_REQUIRED", "Add your AI provider API key in AI settings first.")
    if not model:
        raise AIError(400, "AI_MODEL_REQUIRED", "Choose a model in AI settings first.")
    return AIProviderCredentials(
        provider=provider,
        api_key=api_key,
        model=model,
        effort=effort,
        base_url=base_url,
    )
