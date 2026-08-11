from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import router
from app.core.config import Settings, get_settings
from app.services.analyzer import ProductAnalyzer
from app.services.embeddings import EmbeddingProvider
from app.services.vector_store import ProductVectorStore


def create_app(config: Settings | None = None) -> FastAPI:
    active_settings = config or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.settings = active_settings
        app.state.store = ProductVectorStore(
            active_settings,
            EmbeddingProvider(active_settings),
        )
        app.state.analyzer = ProductAnalyzer(active_settings)
        yield

    application = FastAPI(
        title="Amazon Product Research API",
        version="1.0.0",
        description="Indexes extracted listing facts and runs retrieval-backed sourcing analysis.",
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.origin_list,
        allow_origin_regex=r"chrome-extension://[a-z]{32}",
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["content-type", "x-api-key"],
    )

    @application.middleware("http")
    async def authenticate_api(request: Request, call_next):  # type: ignore[no-untyped-def]
        if (
            active_settings.api_key
            and request.method != "OPTIONS"
            and request.url.path.startswith("/api/")
            and request.headers.get("x-api-key") != active_settings.api_key
        ):
            return JSONResponse(
                status_code=401,
                content={"error": {"message": "Missing or invalid API key"}},
            )
        return await call_next(request)

    @application.exception_handler(HTTPException)
    async def http_error(_request: Request, error: HTTPException) -> JSONResponse:
        return JSONResponse(
            status_code=error.status_code,
            content={"error": {"message": str(error.detail)}},
            headers=error.headers,
        )

    @application.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, error: RequestValidationError) -> JSONResponse:
        first = error.errors()[0] if error.errors() else {}
        location = ".".join(str(part) for part in first.get("loc", [])[1:])
        message = str(first.get("msg", "Request validation failed"))
        return JSONResponse(
            status_code=422,
            content={"error": {"message": f"{location}: {message}" if location else message}},
        )

    application.include_router(router)
    return application


app = create_app()
