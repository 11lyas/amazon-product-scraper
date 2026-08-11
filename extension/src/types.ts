export interface ProductData {
  asin: string;
  url: string;
  marketplace: string;
  title: string;
  price: number | null;
  currency: string;
  rating: number | null;
  reviewCount: number | null;
  availability: string;
  brand: string;
  category: string;
  bullets: string[];
  imageUrl: string;
  capturedAt: string;
  sources: Record<string, string>;
}

export interface AnalysisResult {
  analysisId: string;
  recommendation: "buy" | "watch" | "pass";
  estimatedProfit: number | null;
  estimatedMarginPercent: number | null;
  competition: "low" | "medium" | "high" | "unknown";
  summary: string;
  evidence: string[];
  risks: string[];
  similarProducts: Array<{
    asin: string;
    title: string;
    price: number | null;
    distance: number;
  }>;
  model: string;
}

export type WorkerRequest =
  | { type: "GET_SETTINGS" }
  | { type: "SAVE_SETTINGS"; backendUrl: string; apiKey: string }
  | { type: "CHECK_API" }
  | {
      type: "ANALYZE_PRODUCT";
      product: ProductData;
      sourcingCost?: number;
      estimatedFees?: number;
    }
  | { type: "SCRAPE_BATCH"; urls: string[] };

export interface WorkerResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
