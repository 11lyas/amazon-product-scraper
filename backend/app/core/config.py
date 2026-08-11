from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    port: int = Field(default=8000, ge=1, le=65535)
    chroma_path: Path = Path("./data/chroma")
    collection_name: str = "amazon_products"
    api_key: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash"
    gemini_embedding_model: str = "gemini-embedding-2"
    embedding_mode: Literal["local", "gemini"] = "local"
    allowed_origins: str = "http://localhost:5173"
    log_level: str = "INFO"

    @model_validator(mode="after")
    def require_gemini_key(self) -> "Settings":
        if self.embedding_mode == "gemini" and not self.gemini_api_key:
            raise ValueError("GEMINI_API_KEY is required when EMBEDDING_MODE=gemini")
        return self

    @property
    def origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
