import json
from statistics import median
from typing import Literal
from uuid import uuid4

from google import genai
from google.genai import types
from pydantic import BaseModel, ConfigDict, Field

from app.core.config import Settings
from app.models import AnalysisRequest, AnalysisResult, SimilarProduct


class GeminiDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recommendation: Literal["buy", "watch", "pass"]
    competition: Literal["low", "medium", "high", "unknown"]
    summary: str = Field(min_length=1, max_length=800)
    evidence: list[str] = Field(min_length=1, max_length=6)
    risks: list[str] = Field(max_length=6)


def economics(request: AnalysisRequest) -> tuple[float | None, float | None]:
    if request.product.price is None or request.sourcing_cost is None:
        return None, None
    fees = request.estimated_fees or 0.0
    profit = round(request.product.price - request.sourcing_cost - fees, 2)
    margin = round((profit / request.product.price) * 100, 2) if request.product.price else None
    return profit, margin


def local_draft(
    request: AnalysisRequest,
    similar: list[SimilarProduct],
) -> GeminiDraft:
    _, margin = economics(request)
    review_count = request.product.review_count or 0
    if review_count >= 1_000 or len(similar) >= 6:
        competition: Literal["low", "medium", "high", "unknown"] = "high"
    elif review_count >= 100 or len(similar) >= 3:
        competition = "medium"
    elif review_count or similar:
        competition = "low"
    else:
        competition = "unknown"

    if margin is None:
        recommendation: Literal["buy", "watch", "pass"] = "watch"
    elif margin >= 25 and competition != "high":
        recommendation = "buy"
    elif margin >= 12:
        recommendation = "watch"
    else:
        recommendation = "pass"

    comparable_prices = [item.price for item in similar if item.price is not None]
    evidence = [
        f"Listing price is {request.product.currency} {request.product.price:.2f}."
        if request.product.price is not None
        else "The listing did not expose a price.",
        f"Rating is {request.product.rating or 0:.1f} across {review_count:,} reviews.",
    ]
    if comparable_prices:
        evidence.append(
            f"Median price across {len(comparable_prices)} retrieved comparables "
            f"is ${median(comparable_prices):.2f}."
        )
    if margin is not None:
        evidence.append(f"Provided cost and fee inputs imply a {margin:.1f}% gross margin.")

    risks = []
    if request.sourcing_cost is None:
        risks.append("No sourcing cost was supplied; profitability is not calculated.")
    if request.estimated_fees is None:
        risks.append("Marketplace, fulfillment, storage, and return fees are not included.")
    if review_count >= 1_000:
        risks.append("The listing has substantial review depth, indicating entrenched competition.")
    if request.product.availability.lower() in {"unknown", ""}:
        risks.append("Availability could not be verified from the captured page.")

    summaries = {
        "buy": (
            "The listing clears the configured margin threshold and has manageable "
            "retrieved competition."
        ),
        "watch": (
            "The listing needs additional cost or competition validation before a "
            "sourcing decision."
        ),
        "pass": "The supplied economics do not clear the minimum margin threshold.",
    }
    return GeminiDraft(
        recommendation=recommendation,
        competition=competition,
        summary=summaries[recommendation],
        evidence=evidence,
        risks=risks,
    )


class ProductAnalyzer:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.client = (
            genai.Client(api_key=settings.gemini_api_key) if settings.gemini_api_key else None
        )

    def analyze(
        self,
        request: AnalysisRequest,
        similar: list[SimilarProduct],
    ) -> AnalysisResult:
        profit, margin = economics(request)
        if self.client:
            prompt = {
                "task": (
                    "Assess a retail-arbitrage listing using only supplied listing facts "
                    "and retrieved comparables. Do not invent sales velocity, rank, fees, "
                    "or availability. Treat missing data as a risk."
                ),
                "listing": request.model_dump(mode="json", by_alias=True),
                "retrievedComparables": [item.model_dump(by_alias=True) for item in similar],
                "serverCalculatedEconomics": {
                    "estimatedProfit": profit,
                    "estimatedMarginPercent": margin,
                },
            }
            response = self.client.models.generate_content(
                model=self.settings.gemini_model,
                contents=json.dumps(prompt),
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=GeminiDraft,
                    temperature=0.2,
                ),
            )
            draft = GeminiDraft.model_validate_json(response.text or "{}")
            model = self.settings.gemini_model
        else:
            draft = local_draft(request, similar)
            model = "deterministic-local"

        return AnalysisResult(
            analysis_id=str(uuid4()),
            estimated_profit=profit,
            estimated_margin_percent=margin,
            similar_products=similar,
            model=model,
            **draft.model_dump(),
        )
