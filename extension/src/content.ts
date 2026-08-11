import { scrapeProduct } from "./scraper";

chrome.runtime.onMessage.addListener(
  (message: unknown, _sender, sendResponse) => {
    if (
      !message ||
      typeof message !== "object" ||
      (message as { type?: string }).type !== "SCRAPE_CURRENT"
    ) {
      return false;
    }

    try {
      const product = scrapeProduct(document, window.location.href);
      if (!product.asin || !product.title) {
        sendResponse({
          ok: false,
          error: "This page does not expose a complete Amazon product listing.",
        });
      } else {
        sendResponse({ ok: true, data: product });
      }
    } catch (error) {
      sendResponse({
        ok: false,
        error:
          error instanceof Error ? error.message : "Product extraction failed",
      });
    }
    return true;
  },
);
