from app.models import AnalysisRequest, ProductData
from app.services.analyzer import economics, local_draft


def product() -> ProductData:
    return ProductData.model_validate(
        {
            "asin": "B0TEST0001",
            "url": "https://www.amazon.com/dp/B0TEST0001",
            "marketplace": "www.amazon.com",
            "title": "Insulated Travel Mug",
            "price": 40,
            "rating": 4.5,
            "reviewCount": 30,
            "availability": "In Stock",
            "capturedAt": "2026-08-11T12:00:00Z",
        }
    )


def test_economics_are_calculated_server_side() -> None:
    request = AnalysisRequest(product=product(), sourcing_cost=18, estimated_fees=7)
    assert economics(request) == (15.0, 37.5)


def test_local_analysis_recommends_buy_for_healthy_margin() -> None:
    request = AnalysisRequest(product=product(), sourcing_cost=18, estimated_fees=7)
    draft = local_draft(request, [])
    assert draft.recommendation == "buy"
    assert any("37.5%" in item for item in draft.evidence)


def test_missing_cost_defaults_to_watch() -> None:
    draft = local_draft(AnalysisRequest(product=product()), [])
    assert draft.recommendation == "watch"
    assert any("sourcing cost" in risk.lower() for risk in draft.risks)
