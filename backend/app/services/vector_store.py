from collections.abc import Sequence
from typing import Any

import chromadb
from chromadb.config import Settings as ChromaSettings

from app.core.config import Settings
from app.models import ProductData, SimilarProduct
from app.services.embeddings import EmbeddingProvider, EmbeddingTask


class ProductVectorStore:
    def __init__(self, settings: Settings, embeddings: EmbeddingProvider) -> None:
        settings.chroma_path.mkdir(parents=True, exist_ok=True)
        self.embeddings = embeddings
        self.client = chromadb.PersistentClient(
            path=str(settings.chroma_path),
            settings=ChromaSettings(anonymized_telemetry=False),
        )
        self.collection = self.client.get_or_create_collection(
            name=settings.collection_name,
            metadata={
                "hnsw:space": "cosine",
                "embedding_mode": settings.embedding_mode,
                "embedding_model": settings.gemini_embedding_model
                if settings.embedding_mode == "gemini"
                else "local-feature-hash-v1",
            },
        )

    @staticmethod
    def document(product: ProductData) -> str:
        parts = [
            product.title,
            f"brand {product.brand}" if product.brand else "",
            f"category {product.category}" if product.category else "",
            *product.bullets,
        ]
        return " | ".join(part for part in parts if part)

    @staticmethod
    def identifier(product: ProductData) -> str:
        return f"{product.marketplace}:{product.asin}"

    @staticmethod
    def metadata(product: ProductData) -> dict[str, str | int | float | bool]:
        return {
            "asin": product.asin,
            "marketplace": product.marketplace,
            "title": product.title,
            "price": product.price if product.price is not None else -1.0,
            "currency": product.currency,
            "rating": product.rating if product.rating is not None else -1.0,
            "review_count": product.review_count if product.review_count is not None else -1,
            "availability": product.availability,
            "brand": product.brand,
            "category": product.category,
            "url": str(product.url),
            "captured_at": product.captured_at.isoformat(),
        }

    def upsert(self, products: Sequence[ProductData]) -> int:
        if not products:
            return 0
        documents = [self.document(product) for product in products]
        self.collection.upsert(
            ids=[self.identifier(product) for product in products],
            documents=documents,
            metadatas=[self.metadata(product) for product in products],
            embeddings=[
                self.embeddings.embed(document, EmbeddingTask.DOCUMENT) for document in documents
            ],
        )
        return len(products)

    def similar(self, product: ProductData, limit: int = 6) -> list[SimilarProduct]:
        query = self.document(product)
        results = self.collection.query(
            query_embeddings=[self.embeddings.embed(query, EmbeddingTask.QUERY)],
            n_results=min(limit + 1, max(1, self.collection.count())),
            include=["metadatas", "distances"],
        )
        return self._results(results, exclude_id=self.identifier(product), limit=limit)

    def search(self, query: str, limit: int = 10) -> list[SimilarProduct]:
        if self.collection.count() == 0:
            return []
        results = self.collection.query(
            query_embeddings=[self.embeddings.embed(query, EmbeddingTask.QUERY)],
            n_results=min(limit, self.collection.count()),
            include=["metadatas", "distances"],
        )
        return self._results(results, limit=limit)

    def _results(
        self,
        results: dict[str, Any],
        *,
        exclude_id: str | None = None,
        limit: int,
    ) -> list[SimilarProduct]:
        ids = (results.get("ids") or [[]])[0]
        metadatas = (results.get("metadatas") or [[]])[0]
        distances = (results.get("distances") or [[]])[0]
        output: list[SimilarProduct] = []
        for identifier, metadata, distance in zip(ids, metadatas, distances, strict=False):
            if identifier == exclude_id or not metadata:
                continue
            price = float(metadata.get("price", -1))
            output.append(
                SimilarProduct(
                    asin=str(metadata.get("asin", "")),
                    title=str(metadata.get("title", "")),
                    price=price if price >= 0 else None,
                    distance=round(float(distance), 5),
                )
            )
            if len(output) >= limit:
                break
        return output

    def count(self) -> int:
        return self.collection.count()
