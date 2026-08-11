import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator


def to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(word.capitalize() for word in rest)


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class ProductData(ApiModel):
    asin: str = Field(min_length=10, max_length=10, pattern=r"^[A-Z0-9]{10}$")
    url: HttpUrl
    marketplace: str = Field(min_length=3, max_length=120)
    title: str = Field(min_length=1, max_length=500)
    price: float | None = Field(default=None, ge=0)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    rating: float | None = Field(default=None, ge=0, le=5)
    review_count: int | None = Field(default=None, ge=0)
    availability: str = Field(default="unknown", max_length=200)
    brand: str = Field(default="", max_length=200)
    category: str = Field(default="", max_length=300)
    bullets: list[str] = Field(default_factory=list, max_length=20)
    image_url: str = Field(default="", max_length=2000)
    captured_at: datetime
    sources: dict[str, str] = Field(default_factory=dict)

    @field_validator("asin", mode="before")
    @classmethod
    def normalize_asin(cls, value: object) -> str:
        return str(value).strip().upper()

    @field_validator("currency", mode="before")
    @classmethod
    def normalize_currency(cls, value: object) -> str:
        normalized = re.sub(r"[^A-Za-z]", "", str(value)).upper()
        return normalized or "USD"


class ProductBatch(ApiModel):
    products: list[ProductData] = Field(min_length=1, max_length=50)


class AnalysisRequest(ApiModel):
    product: ProductData
    sourcing_cost: float | None = Field(default=None, ge=0)
    estimated_fees: float | None = Field(default=None, ge=0)


class SimilarProduct(ApiModel):
    asin: str
    title: str
    price: float | None
    distance: float


class AnalysisResult(ApiModel):
    analysis_id: str
    recommendation: Literal["buy", "watch", "pass"]
    estimated_profit: float | None
    estimated_margin_percent: float | None
    competition: Literal["low", "medium", "high", "unknown"]
    summary: str
    evidence: list[str]
    risks: list[str]
    similar_products: list[SimilarProduct]
    model: str


class AnalysisResponse(ApiModel):
    analysis: AnalysisResult


class SearchResult(ApiModel):
    products: list[SimilarProduct]
