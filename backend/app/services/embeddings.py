import hashlib
import math
import re
from enum import StrEnum

from google import genai
from google.genai import types

from app.core.config import Settings


class EmbeddingTask(StrEnum):
    DOCUMENT = "document"
    QUERY = "query"


class EmbeddingProvider:
    dimension = 768

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.client = (
            genai.Client(api_key=settings.gemini_api_key)
            if settings.embedding_mode == "gemini"
            else None
        )

    def embed(self, text: str, task: EmbeddingTask) -> list[float]:
        if self.client:
            prefix = (
                "title: product listing | text: "
                if task == EmbeddingTask.DOCUMENT
                else "task: search result | query: "
            )
            response = self.client.models.embed_content(
                model=self.settings.gemini_embedding_model,
                contents=f"{prefix}{text}",
                config=types.EmbedContentConfig(output_dimensionality=self.dimension),
            )
            if not response.embeddings or not response.embeddings[0].values:
                raise RuntimeError("Gemini returned no embedding values")
            return [float(value) for value in response.embeddings[0].values]
        return self._local_embedding(text)

    def _local_embedding(self, text: str) -> list[float]:
        """Deterministic feature hashing for no-key development and tests."""
        vector = [0.0] * self.dimension
        tokens = re.findall(r"[a-z0-9]+", text.lower())
        for position, token in enumerate(tokens):
            digest = hashlib.blake2b(token.encode(), digest_size=8).digest()
            index = int.from_bytes(digest[:4], "big") % self.dimension
            sign = 1.0 if digest[4] & 1 else -1.0
            vector[index] += sign / math.sqrt(position + 1)
        norm = math.sqrt(sum(value * value for value in vector)) or 1.0
        return [value / norm for value in vector]
