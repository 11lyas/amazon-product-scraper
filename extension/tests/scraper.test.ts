import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";

import { scrapeProduct } from "../src/scraper";

describe("scrapeProduct", () => {
  it("extracts a listing with cascading DOM selectors", () => {
    vi.setSystemTime(new Date("2026-08-11T12:00:00Z"));
    const dom = new JSDOM(`
      <input id="ASIN" value="B0ABC12345" />
      <span id="productTitle">Acme Travel Mug</span>
      <div id="corePriceDisplay_desktop_feature_div"><span class="a-price"><span class="a-offscreen">$29.99</span></span></div>
      <span id="acrPopover" title="4.6 out of 5 stars"></span>
      <span id="acrCustomerReviewText">1,234 ratings</span>
      <div id="availability"><span>In Stock</span></div>
      <a id="bylineInfo">Visit the Acme Store</a>
      <img id="landingImage" data-old-hires="https://images.example.com/mug.jpg" />
      <div id="feature-bullets"><li><span class="a-list-item">Double-wall steel</span></li></div>
    `);

    const product = scrapeProduct(
      dom.window.document,
      "https://www.amazon.com/dp/B0ABC12345?tag=tracking",
    );

    expect(product).toMatchObject({
      asin: "B0ABC12345",
      url: "https://www.amazon.com/dp/B0ABC12345",
      marketplace: "www.amazon.com",
      title: "Acme Travel Mug",
      price: 29.99,
      currency: "USD",
      rating: 4.6,
      reviewCount: 1234,
      availability: "In Stock",
      brand: "Visit the Acme Store",
      bullets: ["Double-wall steel"],
      capturedAt: "2026-08-11T12:00:00.000Z",
    });
    expect(product.sources.price).toContain(".a-price");
  });

  it("falls back to product JSON-LD when visual selectors are absent", () => {
    const dom = new JSDOM(`
      <script type="application/ld+json">
        {
          "@type": "Product",
          "name": "Compact Label Printer",
          "sku": "B0XYZ98765",
          "brand": {"name": "Parcel Lab"},
          "image": ["https://images.example.com/printer.jpg"],
          "offers": {"price": "49.95", "priceCurrency": "USD", "availability": "https://schema.org/InStock"},
          "aggregateRating": {"ratingValue": "4.2", "reviewCount": "88"}
        }
      </script>
    `);

    const product = scrapeProduct(
      dom.window.document,
      "https://www.amazon.co.uk/dp/B0XYZ98765",
    );
    expect(product).toMatchObject({
      asin: "B0XYZ98765",
      title: "Compact Label Printer",
      price: 49.95,
      rating: 4.2,
      reviewCount: 88,
      availability: "InStock",
      brand: "Parcel Lab",
    });
  });

  it("reads the ASIN from gp/product URLs", () => {
    const dom = new JSDOM(`<h1 id="title">Replacement Filter</h1>`);
    expect(
      scrapeProduct(
        dom.window.document,
        "https://www.amazon.ca/gp/product/B0QWE12345/ref=x",
      ).asin,
    ).toBe("B0QWE12345");
  });

  it("normalizes a European price without merging unrelated numbers", () => {
    const dom = new JSDOM(`
      <input id="ASIN" value="B0EUR12345" />
      <h1 id="title">Espresso grinder</h1>
      <div id="corePrice_feature_div"><span class="a-price"><span class="a-offscreen">1.299,99 €</span></span></div>
      <span id="acrPopover" title="4,7 von 5 Sternen"></span>
    `);
    const product = scrapeProduct(
      dom.window.document,
      "https://www.amazon.de/dp/B0EUR12345",
    );
    expect(product.price).toBe(1299.99);
    expect(product.rating).toBe(4.7);
  });
});
