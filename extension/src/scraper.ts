import type { ProductData } from "./types";

type SourceMap = Record<string, string>;

function text(
  document: Document,
  selectors: string[],
  sources: SourceMap,
  field: string,
): string {
  for (const selector of selectors) {
    const value = document
      .querySelector(selector)
      ?.textContent?.replace(/\s+/g, " ")
      .trim();
    if (value) {
      sources[field] = selector;
      return value;
    }
  }
  return "";
}

function attribute(
  document: Document,
  selectors: Array<[string, string]>,
  sources: SourceMap,
  field: string,
): string {
  for (const [selector, name] of selectors) {
    const value = document.querySelector(selector)?.getAttribute(name)?.trim();
    if (value) {
      sources[field] = `${selector}[${name}]`;
      return value;
    }
  }
  return "";
}

function number(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const token = value.match(/-?\d[\d.,]*/)?.[0];
  if (!token) return null;
  const lastComma = token.lastIndexOf(",");
  const lastPeriod = token.lastIndexOf(".");
  let normalized = token;
  if (lastComma >= 0 && lastPeriod >= 0) {
    const decimal = lastComma > lastPeriod ? "," : ".";
    const grouping = decimal === "," ? "." : ",";
    normalized = token.split(grouping).join("").replace(decimal, ".");
  } else if (lastComma >= 0) {
    const decimalDigits = token.length - lastComma - 1;
    normalized =
      decimalDigits === 3
        ? token.replaceAll(",", "")
        : token.replaceAll(",", ".");
  }
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function integer(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value))
    return Math.round(value);
  if (typeof value !== "string") return null;
  const parsed = Number.parseInt(value.replace(/[^\d]/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function productJsonLd(document: Document): Record<string, unknown> | null {
  for (const node of document.querySelectorAll(
    'script[type="application/ld+json"]',
  )) {
    try {
      const value = JSON.parse(node.textContent ?? "") as unknown;
      const candidates = Array.isArray(value)
        ? value
        : value && typeof value === "object" && "@graph" in value
          ? (value as { "@graph": unknown[] })["@graph"]
          : [value];
      const product = candidates.find(
        (item) =>
          item &&
          typeof item === "object" &&
          (item as Record<string, unknown>)["@type"] === "Product",
      );
      if (product) return product as Record<string, unknown>;
    } catch {
      // Amazon occasionally emits non-JSON script nodes. Continue to DOM selectors.
    }
  }
  return null;
}

function asinFromUrl(url: URL): string {
  return (
    url.pathname
      .match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]
      ?.toUpperCase() ?? ""
  );
}

export function scrapeProduct(
  document: Document,
  urlValue: string,
): ProductData {
  const url = new URL(urlValue);
  const sources: SourceMap = {};
  const jsonLd = productJsonLd(document);
  const offers =
    jsonLd?.offers && typeof jsonLd.offers === "object"
      ? ((Array.isArray(jsonLd.offers)
          ? jsonLd.offers[0]
          : jsonLd.offers) as Record<string, unknown>)
      : undefined;
  const aggregate =
    jsonLd?.aggregateRating && typeof jsonLd.aggregateRating === "object"
      ? (jsonLd.aggregateRating as Record<string, unknown>)
      : undefined;

  const domTitle = text(
    document,
    ["#productTitle", "#title", "h1.a-size-large"],
    sources,
    "title",
  );
  const metaTitle = attribute(
    document,
    [['meta[property="og:title"]', "content"]],
    sources,
    "title",
  );
  const priceText = text(
    document,
    [
      "#corePriceDisplay_desktop_feature_div .a-price .a-offscreen",
      "#corePrice_feature_div .a-price .a-offscreen",
      "#priceblock_ourprice",
      "#priceblock_dealprice",
      ".apexPriceToPay .a-offscreen",
    ],
    sources,
    "price",
  );
  const ratingText =
    attribute(document, [["#acrPopover", "title"]], sources, "rating") ||
    text(
      document,
      [
        "#acrPopover .a-icon-alt",
        ".reviewCountTextLinkedHistogram .a-icon-alt",
      ],
      sources,
      "rating",
    );
  const reviewText = text(
    document,
    [
      "#acrCustomerReviewText",
      "#averageCustomerReviews #acrCustomerReviewText",
    ],
    sources,
    "reviewCount",
  );
  const asin =
    attribute(
      document,
      [
        ["#ASIN", "value"],
        ['input[name="ASIN"]', "value"],
      ],
      sources,
      "asin",
    ) ||
    String(jsonLd?.sku ?? "") ||
    asinFromUrl(url);
  const image = attribute(
    document,
    [
      ["#landingImage", "data-old-hires"],
      ["#landingImage", "src"],
      ['meta[property="og:image"]', "content"],
    ],
    sources,
    "imageUrl",
  );
  const bullets = [
    ...document.querySelectorAll("#feature-bullets li span.a-list-item"),
  ]
    .map((node) => node.textContent?.replace(/\s+/g, " ").trim() ?? "")
    .filter(Boolean)
    .slice(0, 10);
  if (bullets.length) sources.bullets = "#feature-bullets li span.a-list-item";

  const title = domTitle || String(jsonLd?.name ?? "") || metaTitle;
  const price = number(priceText) ?? number(offers?.price);
  const currency =
    attribute(
      document,
      [['meta[property="product:price:currency"]', "content"]],
      sources,
      "currency",
    ) || String(offers?.priceCurrency ?? "USD");

  return {
    asin,
    url: `${url.origin}${url.pathname}`,
    marketplace: url.hostname,
    title: title.replace(/^Amazon(?:\.com)?\s*:\s*/i, "").trim(),
    price,
    currency,
    rating: number(ratingText) ?? number(aggregate?.ratingValue),
    reviewCount: integer(reviewText) ?? integer(aggregate?.reviewCount),
    availability:
      text(
        document,
        [
          "#availability span",
          "#outOfStock",
          "#availabilityInsideBuyBox_feature_div",
        ],
        sources,
        "availability",
      ) ||
      String(offers?.availability ?? "")
        .split("/")
        .at(-1) ||
      "unknown",
    brand:
      text(
        document,
        ["#bylineInfo", "#brand", "tr.po-brand td.a-span9"],
        sources,
        "brand",
      ) ||
      String(
        jsonLd?.brand && typeof jsonLd.brand === "object"
          ? ((jsonLd.brand as { name?: string }).name ?? "")
          : (jsonLd?.brand ?? ""),
      ),
    category:
      [...document.querySelectorAll("#wayfinding-breadcrumbs_feature_div a")]
        .map((node) => node.textContent?.trim() ?? "")
        .filter(Boolean)
        .at(-1) ?? "",
    bullets,
    imageUrl:
      image ||
      (Array.isArray(jsonLd?.image)
        ? String(jsonLd.image[0] ?? "")
        : String(jsonLd?.image ?? "")),
    capturedAt: new Date().toISOString(),
    sources,
  };
}
