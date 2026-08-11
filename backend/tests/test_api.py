from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def test_health_reports_local_mode(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "indexedProducts": 0,
        "embeddingMode": "local",
        "analysisModel": "deterministic-local",
    }


def test_batch_index_search_and_analysis(
    client: TestClient,
    product_payload: dict[str, object],
) -> None:
    comparable = {
        **product_payload,
        "asin": "B0TEST0002",
        "title": "Vacuum Insulated Coffee Tumbler",
        "price": 34.99,
    }
    indexed = client.post("/api/products/batch", json={"products": [product_payload, comparable]})
    assert indexed.status_code == 202
    assert indexed.json() == {"indexed": 2}

    search = client.get("/api/products/search", params={"q": "insulated travel cup"})
    assert search.status_code == 200
    assert len(search.json()["products"]) == 2

    analyzed = client.post(
        "/api/analyze",
        json={"product": product_payload, "sourcingCost": 12, "estimatedFees": 5},
    )
    assert analyzed.status_code == 200
    result = analyzed.json()["analysis"]
    assert result["model"] == "deterministic-local"
    assert result["estimatedProfit"] == 12.99
    assert len(result["similarProducts"]) == 1


def test_validation_errors_have_a_stable_shape(client: TestClient) -> None:
    response = client.post("/api/products", json={"asin": "bad"})
    assert response.status_code == 422
    assert response.json()["error"]["message"].startswith("asin:")


def test_api_key_protects_data_routes(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            chroma_path=tmp_path / "protected-chroma",
            collection_name="protected_products",
            api_key="extension-secret",
        )
    )
    with TestClient(app) as protected:
        denied = protected.get("/api/products/search", params={"q": "coffee mug"})
        allowed = protected.get(
            "/api/products/search",
            params={"q": "coffee mug"},
            headers={"x-api-key": "extension-secret"},
        )
        health = protected.get("/health")

    assert denied.status_code == 401
    assert allowed.status_code == 200
    assert health.status_code == 200


def test_chrome_extension_cors_preflight(client: TestClient) -> None:
    response = client.options(
        "/api/analyze",
        headers={
            "origin": "chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef",
            "access-control-request-method": "POST",
            "access-control-request-headers": "content-type,x-api-key",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"].startswith("chrome-extension://")
