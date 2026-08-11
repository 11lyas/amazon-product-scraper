import type { ProductData, WorkerRequest, WorkerResponse } from "./types";

const DEFAULT_BACKEND = "http://localhost:8000";
const MAX_BATCH_SIZE = 40;
const BATCH_CONCURRENCY = 4;

async function connectionSettings(): Promise<{
  backendUrl: string;
  apiKey: string;
}> {
  const stored = await chrome.storage.sync.get(["backendUrl", "apiKey"]);
  return {
    backendUrl: String(stored.backendUrl || DEFAULT_BACKEND).replace(/\/$/, ""),
    apiKey: String(stored.apiKey || ""),
  };
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const connection = await connectionSettings();
  const response = await fetch(`${connection.backendUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(connection.apiKey ? { "x-api-key": connection.apiKey } : {}),
      ...init?.headers,
    },
  });
  const payload = (await response.json()) as T & {
    error?: { message?: string };
  };
  if (!response.ok)
    throw new Error(
      payload.error?.message ?? `API returned ${response.status}`,
    );
  return payload;
}

function waitForComplete(tabId: number, timeoutMs = 30_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("Page load timed out"));
    }, timeoutMs);
    const listener = (updatedId: number, change: { status?: string }) => {
      if (updatedId === tabId && change.status === "complete") {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function requestScrape(tabId: number): Promise<ProductData> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = (await chrome.tabs.sendMessage(tabId, {
        type: "SCRAPE_CURRENT",
      })) as WorkerResponse<ProductData>;
      if (!response.ok || !response.data)
        throw new Error(response.error ?? "Extraction failed");
      return response.data;
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw new Error("Content script did not respond");
}

async function scrapeUrl(url: string): Promise<ProductData> {
  const parsed = new URL(url);
  if (!/(^|\.)amazon\.[a-z.]+$/i.test(parsed.hostname)) {
    throw new Error("Batch URLs must use an Amazon marketplace host");
  }

  const tab = await chrome.tabs.create({ url: parsed.href, active: false });
  if (!tab.id) throw new Error("Chrome did not create a tab");
  try {
    if (tab.status !== "complete") await waitForComplete(tab.id);
    return await requestScrape(tab.id);
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => undefined);
  }
}

async function scrapeBatch(urls: string[]): Promise<{
  products: ProductData[];
  failures: Array<{ url: string; error: string }>;
}> {
  const unique = [
    ...new Set(urls.map((url) => url.trim()).filter(Boolean)),
  ].slice(0, MAX_BATCH_SIZE);
  const products: ProductData[] = [];
  const failures: Array<{ url: string; error: string }> = [];
  let cursor = 0;

  await Promise.all(
    Array.from(
      { length: Math.min(BATCH_CONCURRENCY, unique.length) },
      async () => {
        while (cursor < unique.length) {
          const index = cursor++;
          const url = unique[index];
          if (!url) continue;
          try {
            products.push(await scrapeUrl(url));
          } catch (error) {
            failures.push({
              url,
              error:
                error instanceof Error ? error.message : "Extraction failed",
            });
          }
        }
      },
    ),
  );

  if (products.length) {
    await api("/api/products/batch", {
      method: "POST",
      body: JSON.stringify({ products }),
    });
  }
  return { products, failures };
}

async function handle(message: WorkerRequest): Promise<unknown> {
  switch (message.type) {
    case "GET_SETTINGS":
      return await connectionSettings();
    case "SAVE_SETTINGS": {
      const value = new URL(message.backendUrl);
      const localHttp =
        value.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(value.hostname);
      if (value.protocol !== "https:" && !localHttp) {
        throw new Error(
          "Use HTTPS for a remote API; HTTP is allowed only for local development",
        );
      }
      const clean = `${value.origin}${value.pathname}`.replace(/\/$/, "");
      await chrome.storage.sync.set({
        backendUrl: clean,
        apiKey: message.apiKey.trim(),
      });
      return { backendUrl: clean };
    }
    case "CHECK_API":
      return await api("/health");
    case "ANALYZE_PRODUCT":
      return await api("/api/analyze", {
        method: "POST",
        body: JSON.stringify({
          product: message.product,
          sourcingCost: message.sourcingCost,
          estimatedFees: message.estimatedFees,
        }),
      });
    case "SCRAPE_BATCH":
      return await scrapeBatch(message.urls);
  }
}

chrome.runtime.onMessage.addListener(
  (message: WorkerRequest, _sender, sendResponse) => {
    void handle(message)
      .then((data) => sendResponse({ ok: true, data } satisfies WorkerResponse))
      .catch((error) =>
        sendResponse({
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Unexpected extension error",
        } satisfies WorkerResponse),
      );
    return true;
  },
);
