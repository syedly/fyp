from pydantic_settings import BaseSettings

# Free tier: lighter models first (higher requests-per-minute limits); each model has its own limit. Override with GEMINI_MODELS in .env.
DEFAULT_MODEL_CHAIN = "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.6-flash,gemini-3.5-flash"


class Settings(BaseSettings):
    JWT_SECRET: str = "change_me"
    COMPOSIO_API_KEY: str = ""
    MONGODB_URI: str = ""
    MEM0_DB_NAME: str = "edupulse_mem0"
    EDUPULSE_API_URL: str = "http://localhost:5000/api"
    CLIENT_URL: str = "http://localhost:5173"
    # Comma-separated fallback chain, tried in order.
    # The university's own Gemini key. Used for Gemini requests from users who have not saved a key of their own.
    GEMINI_API_KEY: str = ""
    GEMINI_MODELS: str = ""
    # Single-model setting kept for older .env files; used only when GEMINI_MODELS is not set.
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    # minimal | low | medium | high. Models that don't support the level are bumped up automatically.
    GEMINI_THINKING_LEVEL: str = "minimal"
    GEMINI_CHAT_THINKING_LEVEL: str = "low"
    GEMINI_CALL_TIMEOUT_SECONDS: int = 60
    GEMINI_TOTAL_TIMEOUT_SECONDS: int = 240
    GEMINI_OVERLOAD_COOLDOWN_SECONDS: int = 300
    GEMINI_MAX_CONCURRENCY: int = 3
    CHUNK_TOKEN_THRESHOLD: int = 100000
    CHUNK_SIZE_TOKENS: int = 50000
    CHUNK_OVERLAP_TOKENS: int = 500
    PORT: int = 8000
    # Browser origins allowed to call the AI engine directly (the chatbot), comma-separated.
    CORS_ORIGINS: str = "http://localhost:5173"
    # Chat messages allowed per user per minute.
    CHAT_RATE_LIMIT_PER_MINUTE: int = 20
    OPENROUTER_MODELS: str = "openai/gpt-4o-mini,anthropic/claude-3.5-haiku,google/gemini-2.5-flash,deepseek/deepseek-chat"
    # Seconds to wait for the Hugging Face image Space. It runs on free CPU hardware: one image takes about
    # 50 s when the Space is idle, longer with a queue, so 60 s timed out in normal use.
    IMAGE_GENERATION_TIMEOUT_SECONDS: int = 180
    # AI Site Studio: the most seconds one site-agent call may take (the server may ask for less, 5-30).
    SITE_AGENT_TIMEOUT_SECONDS: int = 25
    # Emails a user may send from chat drafts per hour (each one is still confirmed with Send).
    EMAIL_SENDS_PER_HOUR: int = 20

    class Config:
        env_file = ".env"
        extra = "ignore"

    def model_chain(self) -> list[str]:
        if self.GEMINI_MODELS.strip():
            raw = self.GEMINI_MODELS
        elif "GEMINI_MODEL" in self.model_fields_set:
            raw = self.GEMINI_MODEL
        else:
            raw = DEFAULT_MODEL_CHAIN
        return [m.strip() for m in raw.split(",") if m.strip()]

    def cors_origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.CORS_ORIGINS.split(",") if o.strip()]

    def openrouter_models(self) -> list[str]:
        return [model.strip() for model in self.OPENROUTER_MODELS.split(",") if model.strip()]


settings = Settings()
