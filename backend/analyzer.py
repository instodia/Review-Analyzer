import json
import os
from collections import Counter
from typing import Dict, List, Literal, Optional

from google import genai
from google.genai import types
from openai import OpenAI

from models import (
    AnalysisResult,
    AspectInsight,
    ProductInfo,
    RatingBucket,
    ReviewItem,
    SentimentCounts,
)


class AnalyzerError(Exception):
    """Raised when LLM analysis fails or API key is missing/invalid."""


SYSTEM_PROMPT = """You are an expert e-commerce product review analyst.
Given a product title and a list of customer reviews, analyze every review and return ONLY valid JSON matching this exact schema:
{
  "review_sentiments": [
    {"id": "<review id>", "sentiment": "positive" | "neutral" | "negative"}
  ],
  "verdict": "Recommended" | "Mixed / Consider Carefully" | "Not Recommended",
  "executive_summary": "2-3 concise sentences summarizing overall buyer feedback, strengths, and main caveats.",
  "pros": ["concise pro 1", "concise pro 2", ...],
  "cons": ["concise con 1", "concise con 2", ...],
  "aspects": [
    {
      "aspect": "Aspect Name (e.g. Sound Quality, Battery, Build Quality, Value for Money, Delivery)",
      "sentiment": "positive" | "mixed" | "negative",
      "score": 0-100,
      "summary": "1 short sentence explaining what reviewers say about this aspect."
    }
  ]
}

Rules:
- Classify EVERY review id from the input in "review_sentiments".
- Provide 3 to 5 pros and 2 to 4 cons (or fewer if none exist).
- Provide 4 to 6 key aspects relevant to the product.
- Return pure JSON only, with no markdown fences or extra text."""


def _compute_rating_distribution(reviews: List[ReviewItem]) -> List[RatingBucket]:
    rated = [r.rating for r in reviews if r.rating is not None]
    total = len(rated)
    counts = Counter(rated)
    buckets: List[RatingBucket] = []
    for stars in [5, 4, 3, 2, 1]:
        c = counts.get(stars, 0)
        pct = round((c / total) * 100, 1) if total > 0 else 0.0
        buckets.append(RatingBucket(stars=stars, count=c, percentage=pct))
    return buckets


def _compute_sentiment_counts(reviews: List[ReviewItem]) -> SentimentCounts:
    total = len(reviews)
    pos = sum(1 for r in reviews if r.sentiment == "positive")
    neu = sum(1 for r in reviews if r.sentiment == "neutral")
    neg = sum(1 for r in reviews if r.sentiment == "negative")

    if total == 0:
        return SentimentCounts(
            positive=0, neutral=0, negative=0, positive_pct=0.0, neutral_pct=0.0, negative_pct=0.0
        )

    return SentimentCounts(
        positive=pos,
        neutral=neu,
        negative=neg,
        positive_pct=round((pos / total) * 100, 1),
        neutral_pct=round((neu / total) * 100, 1),
        negative_pct=round((neg / total) * 100, 1),
    )


def _build_user_payload(product: ProductInfo, reviews: List[ReviewItem]) -> str:
    compact_reviews = [
        {
            "id": r.id,
            "rating": r.rating,
            "title": r.title,
            "body": r.body[:600],
        }
        for r in reviews[:100]
    ]
    return json.dumps(
        {
            "product_title": product.title,
            "overall_rating": product.overall_rating,
            "reviews": compact_reviews,
        },
        ensure_ascii=False,
    )


def _call_gemini(payload: str, api_key: str, model: Optional[str]) -> dict:
    chosen_model = model or "gemini-3.5-flash-lite"
    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=chosen_model,
            contents=payload,
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_PROMPT,
                response_mime_type="application/json",
                temperature=0.2,
            ),
        )
        return json.loads(response.text)
    except Exception as exc:
        raise AnalyzerError(f"Gemini API error: {exc}") from exc


def _call_openai(payload: str, api_key: str, model: Optional[str]) -> dict:
    chosen_model = model or "gpt-4o-mini"
    try:
        client = OpenAI(api_key=api_key)
        response = client.chat.completions.create(
            model=chosen_model,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": payload},
            ],
            response_format={"type": "json_object"},
            temperature=0.2,
        )
        content = response.choices[0].message.content or "{}"
        return json.loads(content)
    except Exception as exc:
        raise AnalyzerError(f"OpenAI API error: {exc}") from exc


def _mock_analysis(product: ProductInfo, reviews: List[ReviewItem]) -> AnalysisResult:
    """Instant offline demo analysis when user tests Demo Mode without an API key."""
    for r in reviews:
        if r.rating is not None:
            if r.rating >= 4:
                r.sentiment = "positive"
            elif r.rating == 3:
                r.sentiment = "neutral"
            else:
                r.sentiment = "negative"
        else:
            r.sentiment = "neutral"

    return AnalysisResult(
        product=product,
        reviews_analyzed=len(reviews),
        sentiment=_compute_sentiment_counts(reviews),
        rating_distribution=_compute_rating_distribution(reviews),
        verdict="Recommended",
        executive_summary=(
            "Buyers overwhelmingly praise the Sony WH-1000XM5 for class-leading active noise "
            "cancellation, clear call quality, and 28–30 hour battery life. The main caveats are "
            "the non-folding carry case, warm earcups in humid weather, and occasional hinge complaints."
        ),
        pros=[
            "Industry-leading Active Noise Cancellation for flights and commutes",
            "Crystal-clear microphone performance for office calls",
            "Long 28–30 hour battery life with fast USB-C charging",
            "Seamless multipoint Bluetooth switching",
        ],
        cons=[
            "Does not fold flat, making the carry case bulky",
            "Earcups can feel warm during extended use without AC",
            "A few users report plastic hinge creaking over time",
        ],
        aspects=[
            AspectInsight(
                aspect="Noise Cancellation",
                sentiment="positive",
                score=94,
                summary="Consistently rated best-in-class for blocking traffic, fans, and flight noise.",
            ),
            AspectInsight(
                aspect="Sound & Call Quality",
                sentiment="positive",
                score=88,
                summary="Detailed sound after EQ tuning and very clear voice pickup on calls.",
            ),
            AspectInsight(
                aspect="Battery & Charging",
                sentiment="positive",
                score=92,
                summary="Easily lasts a full workweek with rapid 3-minute quick charge.",
            ),
            AspectInsight(
                aspect="Comfort & Build",
                sentiment="mixed",
                score=66,
                summary="Lightweight for long sessions, though earcups get warm and hinges feel plastic.",
            ),
            AspectInsight(
                aspect="Value for Money",
                sentiment="positive",
                score=80,
                summary="Strong value during Flipkart sales, though MRP feels steep.",
            ),
        ],
        reviews=reviews,
        provider_used="demo-offline",
    )


def test_api_key(
    provider: Literal["gemini", "openai"],
    api_key: Optional[str] = None,
    model: Optional[str] = None,
) -> str:
    resolved_key = (api_key or "").strip()
    if provider == "gemini":
        resolved_key = resolved_key or os.getenv("GEMINI_API_KEY", "").strip()
        if not resolved_key:
            raise AnalyzerError("No Gemini API key provided (and GEMINI_API_KEY is not set in backend/.env).")
        chosen_model = model or "gemini-3.5-flash-lite"
        try:
            client = genai.Client(api_key=resolved_key)
            resp = client.models.generate_content(
                model=chosen_model,
                contents="Reply with OK",
                config=types.GenerateContentConfig(max_output_tokens=8),
            )
            _ = resp.text
            return f"Gemini API key is valid ({chosen_model})."
        except Exception as exc:
            raise AnalyzerError(f"Gemini key test failed: {exc}") from exc

    if provider == "openai":
        resolved_key = resolved_key or os.getenv("OPENAI_API_KEY", "").strip()
        if not resolved_key:
            raise AnalyzerError("No OpenAI API key provided (and OPENAI_API_KEY is not set in backend/.env).")
        chosen_model = model or "gpt-4o-mini"
        try:
            client = OpenAI(api_key=resolved_key)
            client.chat.completions.create(
                model=chosen_model,
                messages=[{"role": "user", "content": "Reply with OK"}],
                max_tokens=5,
            )
            return f"OpenAI API key is valid ({chosen_model})."
        except Exception as exc:
            raise AnalyzerError(f"OpenAI key test failed: {exc}") from exc

    raise AnalyzerError(f"Unsupported provider: {provider}")


def analyze_reviews(
    product: ProductInfo,
    reviews: List[ReviewItem],
    provider: Literal["gemini", "openai", "mock"],
    api_key: Optional[str] = None,
    model: Optional[str] = None,
) -> AnalysisResult:
    if provider == "mock":
        return _mock_analysis(product, reviews)

    resolved_key = (api_key or "").strip()
    if provider == "gemini":
        resolved_key = resolved_key or os.getenv("GEMINI_API_KEY", "").strip()
        if not resolved_key:
            raise AnalyzerError(
                "Gemini API key is required. Enter your Gemini API key or set GEMINI_API_KEY in backend/.env."
            )
        raw = _call_gemini(_build_user_payload(product, reviews), resolved_key, model)
        provider_label = f"gemini ({model or 'gemini-3.5-flash-lite'})"
    elif provider == "openai":
        resolved_key = resolved_key or os.getenv("OPENAI_API_KEY", "").strip()
        if not resolved_key:
            raise AnalyzerError(
                "OpenAI API key is required. Enter your OpenAI API key or set OPENAI_API_KEY in backend/.env."
            )
        raw = _call_openai(_build_user_payload(product, reviews), resolved_key, model)
        provider_label = f"openai ({model or 'gpt-4o-mini'})"
    else:
        raise AnalyzerError(f"Unsupported provider: {provider}")

    sentiment_map: Dict[str, Literal["positive", "neutral", "negative"]] = {}
    for item in raw.get("review_sentiments", []):
        rid = str(item.get("id", ""))
        sent = item.get("sentiment", "neutral")
        if sent in ("positive", "neutral", "negative"):
            sentiment_map[rid] = sent

    for r in reviews:
        if r.id in sentiment_map:
            r.sentiment = sentiment_map[r.id]
        elif r.rating is not None:
            r.sentiment = "positive" if r.rating >= 4 else ("neutral" if r.rating == 3 else "negative")
        else:
            r.sentiment = "neutral"

    # If manual reviews didn't have star ratings, estimate rating buckets from sentiment so chart isn't empty
    if all(r.rating is None for r in reviews):
        for r in reviews:
            if r.sentiment == "positive":
                r.rating = 5
            elif r.sentiment == "neutral":
                r.rating = 3
            else:
                r.rating = 1

    aspects: List[AspectInsight] = []
    for a in raw.get("aspects", []):
        try:
            aspects.append(AspectInsight(**a))
        except Exception:
            continue

    verdict = raw.get("verdict", "Mixed / Consider Carefully")
    if verdict not in ("Recommended", "Mixed / Consider Carefully", "Not Recommended"):
        verdict = "Mixed / Consider Carefully"

    return AnalysisResult(
        product=product,
        reviews_analyzed=len(reviews),
        sentiment=_compute_sentiment_counts(reviews),
        rating_distribution=_compute_rating_distribution(reviews),
        verdict=verdict,
        executive_summary=raw.get("executive_summary", "Analysis complete."),
        pros=[str(p) for p in raw.get("pros", [])],
        cons=[str(c) for c in raw.get("cons", [])],
        aspects=aspects,
        reviews=reviews,
        provider_used=provider_label,
    )
