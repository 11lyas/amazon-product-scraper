import type {
  AnalysisResult,
  ProductData,
  WorkerRequest,
  WorkerResponse,
} from "./types";

const element = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
let product: ProductData | null = null;

async function worker<T>(message: WorkerRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    message,
  )) as WorkerResponse<T>;
  if (!response.ok)
    throw new Error(response.error ?? "Extension request failed");
  return response.data as T;
}

function status(message: string, kind: "" | "error" | "success" = "") {
  const node = element("status");
  node.textContent = message;
  node.className = kind;
}

function list(id: string, values: string[]) {
  const node = element<HTMLUListElement>(id);
  node.replaceChildren();
  for (const value of values.length
    ? values
    : ["None reported from the current evidence set."]) {
    const item = document.createElement("li");
    item.textContent = value;
    node.append(item);
  }
}

function renderProduct(value: ProductData) {
  product = value;
  element("product-empty").classList.add("hidden");
  element("product").classList.remove("hidden");
  element("analysis-form").classList.remove("hidden");
  element<HTMLImageElement>("product-image").src = value.imageUrl;
  element("product-image").toggleAttribute("hidden", !value.imageUrl);
  element("product-asin").textContent = value.asin;
  element("product-title").textContent = value.title;
  element("product-price").textContent =
    value.price === null
      ? "Price unavailable"
      : `${value.currency} ${value.price.toFixed(2)}`;
  element("product-rating").textContent =
    value.rating === null
      ? ""
      : `★ ${value.rating} · ${value.reviewCount ?? 0} reviews`;
}

function renderAnalysis(value: AnalysisResult) {
  element("analysis").classList.remove("hidden");
  const recommendation = element("recommendation");
  recommendation.textContent = value.recommendation.toUpperCase();
  recommendation.className = `rec-${value.recommendation}`;
  element("model").textContent = value.model;
  element("summary").textContent = value.summary;
  element("profit").textContent =
    value.estimatedProfit === null
      ? "—"
      : `$${value.estimatedProfit.toFixed(2)}`;
  element("margin").textContent =
    value.estimatedMarginPercent === null
      ? "—"
      : `${value.estimatedMarginPercent.toFixed(1)}%`;
  element("competition").textContent = value.competition;
  list("evidence", value.evidence);
  list("risks", value.risks);
}

document.querySelectorAll<HTMLButtonElement>(".tab").forEach((button) => {
  button.addEventListener("click", () => {
    document
      .querySelectorAll(".tab,.tab-panel")
      .forEach((node) => node.classList.remove("active"));
    button.classList.add("active");
    element(button.dataset.tab ?? "single").classList.add("active");
  });
});

element("scan").addEventListener("click", async () => {
  status("Reading the current tab…");
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab?.id) throw new Error("No active browser tab");
    const response = (await chrome.tabs.sendMessage(tab.id, {
      type: "SCRAPE_CURRENT",
    })) as WorkerResponse<ProductData>;
    if (!response.ok || !response.data)
      throw new Error(response.error ?? "Listing extraction failed");
    renderProduct(response.data);
    status("Listing extracted.", "success");
  } catch (error) {
    status(
      error instanceof Error ? error.message : "Listing extraction failed",
      "error",
    );
  }
});

element<HTMLFormElement>("analysis-form").addEventListener(
  "submit",
  async (event) => {
    event.preventDefault();
    if (!product) return;
    status("Retrieving comparable listings and running analysis…");
    const values = new FormData(event.currentTarget as HTMLFormElement);
    const optionalNumber = (name: string) => {
      const raw = String(values.get(name) ?? "").trim();
      return raw ? Number(raw) : undefined;
    };
    try {
      const result = await worker<{ analysis: AnalysisResult }>({
        type: "ANALYZE_PRODUCT",
        product,
        sourcingCost: optionalNumber("sourcingCost"),
        estimatedFees: optionalNumber("estimatedFees"),
      });
      renderAnalysis(result.analysis);
      status("Analysis complete.", "success");
    } catch (error) {
      status(
        error instanceof Error ? error.message : "Analysis failed",
        "error",
      );
    }
  },
);

element("run-batch").addEventListener("click", async () => {
  const urls = element<HTMLTextAreaElement>("batch-urls").value.split("\n");
  const result = element("batch-result");
  result.textContent =
    "Queue running. Amazon tabs will open in the background.";
  result.className = "message";
  try {
    const output = await worker<{
      products: ProductData[];
      failures: Array<{ url: string; error: string }>;
    }>({ type: "SCRAPE_BATCH", urls });
    result.textContent = `Indexed ${output.products.length} listings; ${output.failures.length} failed.`;
    result.className = output.failures.length
      ? "message warning"
      : "message success";
  } catch (error) {
    result.textContent =
      error instanceof Error ? error.message : "Batch extraction failed";
    result.className = "message error";
  }
});

element<HTMLFormElement>("settings-form").addEventListener(
  "submit",
  async (event) => {
    event.preventDefault();
    const input = element<HTMLInputElement>("backend-url");
    const result = element("settings-result");
    try {
      const url = new URL(input.value);
      if (url.protocol === "https:") {
        const granted = await chrome.permissions.request({
          origins: [`${url.origin}/*`],
        });
        if (!granted)
          throw new Error("Chrome did not grant access to this API origin");
      }
      await worker({
        type: "SAVE_SETTINGS",
        backendUrl: input.value,
        apiKey: element<HTMLInputElement>("api-key").value,
      });
      const health = await worker<{ status: string }>({ type: "CHECK_API" });
      result.textContent = `Connected: ${health.status}`;
      result.className = "message success";
      element("connection").classList.add("online");
    } catch (error) {
      result.textContent =
        error instanceof Error ? error.message : "Connection failed";
      result.className = "message error";
      element("connection").classList.remove("online");
    }
  },
);

void worker<{ backendUrl: string; apiKey: string }>({ type: "GET_SETTINGS" })
  .then(({ backendUrl, apiKey }) => {
    element<HTMLInputElement>("backend-url").value = backendUrl;
    element<HTMLInputElement>("api-key").value = apiKey;
    return worker({ type: "CHECK_API" });
  })
  .then(() => element("connection").classList.add("online"))
  .catch(() => undefined);
