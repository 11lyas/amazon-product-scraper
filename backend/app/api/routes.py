from fastapi import APIRouter, HTTPException, Query, Request, status

from app.core.config import Settings
from app.models import AnalysisRequest, AnalysisResponse, ProductBatch, ProductData, SearchResult
from app.services.analyzer import ProductAnalyzer
from app.services.vector_store import ProductVectorStore

router = APIRouter()


def store(request: Request) -> ProductVectorStore:
    return request.app.state.store


def analyzer(request: Request) -> ProductAnalyzer:
    return request.app.state.analyzer


def settings(request: Request) -> Settings:
    return request.app.state.settings


@router.get("/health")
def health(request: Request) -> dict[str, str | int]:
    active_settings = settings(request)
    return {
        "status": "ok",
        "indexedProducts": store(request).count(),
        "embeddingMode": active_settings.embedding_mode,
        "analysisModel": active_settings.gemini_model
        if active_settings.gemini_api_key
        else "deterministic-local",
    }


@router.post("/api/products", status_code=status.HTTP_202_ACCEPTED)
def index_product(product: ProductData, request: Request) -> dict[str, int]:
    return {"indexed": store(request).upsert([product])}


@router.post("/api/products/batch", status_code=status.HTTP_202_ACCEPTED)
def index_batch(batch: ProductBatch, request: Request) -> dict[str, int]:
    return {"indexed": store(request).upsert(batch.products)}


@router.post("/api/analyze", response_model=AnalysisResponse)
def analyze_product(payload: AnalysisRequest, request: Request) -> AnalysisResponse:
    vector_store = store(request)
    try:
        vector_store.upsert([payload.product])
        comparable_products = vector_store.similar(payload.product)
        result = analyzer(request).analyze(payload, comparable_products)
    except Exception as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Analysis pipeline failed: {error}",
        ) from error
    return AnalysisResponse(analysis=result)


@router.get("/api/products/search", response_model=SearchResult)
def search_products(
    request: Request,
    q: str = Query(min_length=2, max_length=300),
    limit: int = Query(default=10, ge=1, le=30),
) -> SearchResult:
    return SearchResult(products=store(request).search(q, limit))
