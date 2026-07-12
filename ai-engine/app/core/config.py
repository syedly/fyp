from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    JWT_SECRET: str = "change_me"
    GEMINI_API_KEY: str = "PLACEHOLDER"
    GEMINI_MODEL: str = "gemini-2.5-flash"
    CHUNK_TOKEN_THRESHOLD: int = 6000
    CHUNK_SIZE_TOKENS: int = 4000
    CHUNK_OVERLAP_TOKENS: int = 200
    PORT: int = 8000

    class Config:
        env_file = ".env"

settings = Settings()
