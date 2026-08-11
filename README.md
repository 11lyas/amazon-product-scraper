# Amazon Product Scraper

A Manifest V3 Chrome extension and retrieval-backed API for Amazon product research. The extension extracts structured listing facts from normal product pages, sends them to a private Chroma index, and returns a sourcing assessment grounded in the captured listing and nearby products.

The original extension reached 200+ users and received a Featured badge in the Chrome Web Store. An internal benchmark measured the batch workflow at 125x the manual collection rate used at the time. Those numbers describe the original release; they are not performance guarantees for this rebuild.

## What is implemented

- Cascading extraction from Amazon DOM selectors, Product JSON-LD, metadata, and URL patterns
- Support for 19 Amazon marketplace hosts
- Concurrent batch collection with a four-tab worker pool and a 40-URL queue limit
- FastAPI service with Pydantic request validation and a stable JSON error shape
- Persistent Chroma index using cosine distance
- Gemini structured-output analysis and `gemini-embedding-2` embeddings
- Deterministic local embeddings and analysis for development without an API key
- Server-side profit and margin calculations so model output cannot alter the economics
- Optional API-key authentication between the extension and a deployed backend
- Docker Compose for local operation and a Render Blueprint for deployment
- Unit and integration coverage for extraction, economics, indexing, search, and analysis

## System layout

```text
Amazon product page
        |
        | content script: DOM + JSON-LD extraction
        v
Chrome MV3 service worker
        |
        | JSON over HTTPS, optional X-API-Key
        v
FastAPI ------> Gemini structured analysis
   |
   +----------> embedding provider
                    |
                    v
            persistent Chroma index
```

The browser never receives the Gemini key. It stores only the backend URL and, for hosted deployments, a separate API key. See [docs/architecture.md](docs/architecture.md) for the request path and design decisions.

## Run locally

Requirements:

- Node.js 20.19 or newer
- pnpm 11
- Python 3.12, or Docker
- Chrome 120 or newer

Install and build the extension:

```bash
pnpm install
pnpm build
```

Then open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `extension/dist`.

Start the API with Docker:

```bash
cp .env.example .env
docker compose up --build
```

The API will be available at `http://localhost:8000`; interactive OpenAPI documentation is at `http://localhost:8000/docs`. The default local configuration needs no credentials: it uses feature-hashed embeddings and deterministic analysis.

To run the backend without Docker:

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
uvicorn app.main:app --reload
```

Open the extension settings, keep `http://localhost:8000` as the backend URL, and leave the API key blank.

## Enable Gemini

Set the server environment:

```dotenv
GEMINI_API_KEY=your-server-side-key
GEMINI_MODEL=gemini-3.5-flash
GEMINI_EMBEDDING_MODEL=gemini-embedding-2
EMBEDDING_MODE=gemini
```

With a Gemini key present, analysis uses schema-constrained model output. `EMBEDDING_MODE=gemini` also moves retrieval from the local feature-hash implementation to Gemini embeddings. Changing embedding modes changes vector semantics; use a new `COLLECTION_NAME` or clear the Chroma volume before re-indexing.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness, index count, and active modes |
| `POST` | `/api/products` | Upsert one captured listing |
| `POST` | `/api/products/batch` | Upsert 1–50 listings |
| `GET` | `/api/products/search?q=...` | Semantic product search |
| `POST` | `/api/analyze` | Index a listing, retrieve comparables, and analyze it |

When `API_KEY` is set on the server, every `/api/*` request must include the same value in `X-API-Key`. `/health` and `/docs` remain unauthenticated. This shared-key mechanism is appropriate for a personal deployment; use an identity-aware proxy or per-user credentials for a multi-user service.

Example analysis request:

```bash
curl -X POST http://localhost:8000/api/analyze \
  -H 'content-type: application/json' \
  -d '{
    "product": {
      "asin": "B0ABC12345",
      "url": "https://www.amazon.com/dp/B0ABC12345",
      "marketplace": "www.amazon.com",
      "title": "Insulated travel mug",
      "price": 29.99,
      "currency": "USD",
      "rating": 4.6,
      "reviewCount": 1234,
      "availability": "In Stock",
      "capturedAt": "2026-08-11T12:00:00Z"
    },
    "sourcingCost": 12,
    "estimatedFees": 5
  }'
```

## Deploy

### Render

1. Create a new Blueprint in Render and point it at this repository.
2. Render reads `render.yaml`, builds `backend/Dockerfile`, provisions a persistent disk, and generates `API_KEY`.
3. Add `GEMINI_API_KEY` in the service environment.
4. Copy the generated `API_KEY` and service URL into the extension settings.

The persistent disk matters: Chroma writes the index under `/app/data/chroma`. Deploying without persistent storage will discard indexed products when the container is replaced.

### Extension package

```bash
pnpm package:extension
```

The store-ready archive is written to `extension/release/amazon-product-scraper.zip`. CI builds the same archive and uploads it as a workflow artifact.

## Verification

```bash
pnpm typecheck
pnpm test:extension
pnpm package:extension

cd backend
ruff format --check .
ruff check .
pytest
```

GitHub Actions also builds the backend image. No Amazon session data, cookies, Gemini credentials, or page HTML are committed to the repository.

## Extraction boundaries

The extension operates in a regular user-controlled browser session and reads rendered product pages. It does not bypass CAPTCHAs, rotate identities, defeat rate limits, or call undocumented Amazon endpoints. Amazon changes markup frequently, which is why every extracted field records the selector that produced it and why JSON-LD is used as a fallback. Use the batch queue conservatively and only where your use complies with marketplace terms and applicable law.

## License

MIT
