from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class ReviewItem(BaseModel):
    id: str
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    title: str = ""
    body: str
    author: str = "Anonymous"
    date: str = ""
    verified: bool = False
    sentiment: Optional[Literal["positive", "neutral", "negative"]] = None


class ProductInfo(BaseModel):
    title: str
    url: str
    image_url: Optional[str] = None
    price: Optional[str] = None
    overall_rating: Optional[float] = None
    total_ratings_text: Optional[str] = None
    source: Literal["flipkart_live", "manual_input", "demo"] = "flipkart_live"


class SentimentCounts(BaseModel):
    positive: int
    neutral: int
    negative: int
    positive_pct: float
    neutral_pct: float
    negative_pct: float


class RatingBucket(BaseModel):
    stars: int
    count: int
    percentage: float


class AspectInsight(BaseModel):
    aspect: str
    sentiment: Literal["positive", "mixed", "negative"]
    score: int = Field(ge=0, le=100)
    summary: str


class AnalysisResult(BaseModel):
    product: ProductInfo
    reviews_analyzed: int
    sentiment: SentimentCounts
    rating_distribution: List[RatingBucket]
    verdict: Literal["Recommended", "Mixed / Consider Carefully", "Not Recommended"]
    executive_summary: str
    pros: List[str]
    cons: List[str]
    aspects: List[AspectInsight]
    reviews: List[ReviewItem]
    provider_used: str


class AnalyzeUrlRequest(BaseModel):
    url: str
    provider: Literal["gemini", "openai"] = "gemini"
    api_key: Optional[str] = None
    model: Optional[str] = None
    max_pages: int = Field(default=3, ge=1, le=10)
    recaptcha_token: Optional[str] = None


class AnalyzeManualRequest(BaseModel):
    product_title: str = "Flipkart Product"
    product_url: str = ""
    raw_reviews: List[str]
    provider: Literal["gemini", "openai"] = "gemini"
    api_key: Optional[str] = None
    model: Optional[str] = None


class DemoRequest(BaseModel):
    provider: Literal["gemini", "openai", "mock"] = "mock"
    api_key: Optional[str] = None
    model: Optional[str] = None


class TestKeyRequest(BaseModel):
    provider: Literal["gemini", "openai"]
    api_key: Optional[str] = None
    model: Optional[str] = None
