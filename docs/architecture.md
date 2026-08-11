# Architecture notes

## Data path

There are three trust boundaries: the Amazon page, the extension runtime, and the analysis API.

1. The content script runs after the page reaches `document_idle`. It reads listing fields but does not modify the page.
2. `scrapeProduct` resolves each field through ordered selectors. If visible markup is incomplete, it falls back to Product JSON-LD, Open Graph metadata, or the ASIN in the URL.
3. The service worker owns network access and batch orchestration. Popup code cannot access the Gemini key and does not call Gemini directly.
4. FastAPI validates the payload, produces a retrieval document from title, brand, category, and bullet points, and upserts it under `<marketplace>:<asin>`.
5. The query listing is embedded, and Chroma returns up to six nearest products by cosine distance. The query product is removed from its own comparison set.
6. Profit and margin are calculated in application code from listing price, source cost, and estimated fees.
7. Gemini receives listing facts, retrieved comparables, and the calculated economics. Its response is constrained to the `GeminiDraft` schema. In no-key mode, the same response contract is produced by deterministic rules.

## Extraction strategy

Amazon markup is not consistent between marketplaces, experiments, and offer types. A single selector makes an extractor brittle, so the implementation maintains a precedence list per field:

```text
visible product selector
    -> alternate/legacy selector
        -> structured metadata
            -> URL-derived value where possible
```

The `sources` object attached to each product records the winning selector. That gives failed extractions an audit trail without persisting full page HTML or customer session data.

Batch mode deliberately uses normal inactive tabs instead of direct HTML requests. This keeps page rendering and authentication behavior inside Chrome. Four workers provide bounded concurrency; the queue accepts at most 40 unique URLs per run. Individual tab failures are returned alongside successful products instead of aborting the batch.

## Retrieval

The local embedding implementation is a 768-dimensional signed feature hash. It is deterministic, needs no model download, and makes the entire pipeline testable offline. It is a development fallback, not a substitute for semantic embeddings on a large product corpus.

Production can use `gemini-embedding-2` at the same output dimensionality. Documents and queries receive different textual prefixes before embedding. Chroma stores the resolved embedding mode and model in collection metadata and uses cosine distance.

Changing providers while reusing a collection is unsupported even when dimensions match; the coordinate spaces are unrelated. Change `COLLECTION_NAME` or rebuild the index.

## Analysis controls

The model does not calculate profit or margin. Those values are computed by the API and passed as evidence. The prompt explicitly disallows invented rank, sales velocity, fees, and availability, while the Pydantic response schema limits the output shape.

This is decision support, not an automated purchasing system. A `buy` result means the supplied numbers clear the local rule/model assessment; it does not account for demand forecasts, taxes, storage, returns, restrictions, or price movement unless those inputs were supplied elsewhere.

## Deployment model

The backend is a single process with an embedded persistent Chroma database. That keeps a personal deployment inexpensive and operationally simple. It is not a horizontally scalable storage design because multiple replicas cannot safely share the same local disk.

For larger workloads, keep the API contract and replace `ProductVectorStore` with a managed vector store. Add per-user authorization before allowing multiple users to share an index.

The hosted extension/API connection uses:

- HTTPS enforced by the extension for non-local URLs
- a server-generated shared API key in `X-API-Key`
- Gemini credentials stored only in the backend environment
- an explicit Chrome host-permission grant for the chosen deployment origin

The API intentionally leaves `/health` and OpenAPI documentation public. All `/api/*` routes require the key when `API_KEY` is configured.
