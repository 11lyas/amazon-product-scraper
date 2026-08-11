from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    app = create_app(
        Settings(
            chroma_path=tmp_path / "chroma",
            collection_name="test_products",
            embedding_mode="local",
            gemini_api_key="",
        )
    )
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def product_payload() -> dict[str, object]:
    return {
        "asin": "B0TEST0001",
        "url": "https://www.amazon.com/dp/B0TEST0001",
        "marketplace": "www.amazon.com",
        "title": "Stainless Steel Insulated Travel Mug",
        "price": 29.99,
        "currency": "USD",
        "rating": 4.4,
        "reviewCount": 184,
        "availability": "In Stock",
        "brand": "North Ridge",
        "category": "Travel Mugs",
        "bullets": ["Double-wall insulation", "Leak-resistant lid"],
        "imageUrl": "https://images.example.com/mug.jpg",
        "capturedAt": "2026-08-11T12:00:00Z",
        "sources": {"title": "#productTitle"},
    }
