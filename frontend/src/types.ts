export type SentimentLabel = "positive" | "neutral" | "negative";

export interface ReviewItem {
  id: string;
  rating: number | null;
  title: string;
  body: string;
  author: string;
  date: string;
  verified: boolean;
  sentiment: SentimentLabel | null;
}

export interface ProductInfo {
  title: string;
  url: string;
  image_url: string | null;
  price: string | null;
  overall_rating: number | null;
  total_ratings_text: string | null;
  source: "flipkart_live" | "manual_input" | "demo";
}

export interface SentimentCounts {
  positive: number;
  neutral: number;
  negative: number;
  positive_pct: number;
  neutral_pct: number;
  negative_pct: number;
}

export interface RatingBucket {
  stars: number;
  count: number;
  percentage: number;
}

export interface AspectInsight {
  aspect: string;
  sentiment: "positive" | "mixed" | "negative";
  score: number;
  summary: string;
}

export interface AnalysisResult {
  product: ProductInfo;
  reviews_analyzed: number;
  sentiment: SentimentCounts;
  rating_distribution: RatingBucket[];
  verdict: "Recommended" | "Mixed / Consider Carefully" | "Not Recommended";
  executive_summary: string;
  pros: string[];
  cons: string[];
  aspects: AspectInsight[];
  reviews: ReviewItem[];
  provider_used: string;
}

export interface HealthStatus {
  status: string;
  has_gemini_env_key: boolean;
  recaptcha_enabled?: boolean;
  recaptcha_site_key?: string | null;
}
