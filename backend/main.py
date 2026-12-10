import os
import re
from typing import List

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from analyzer import AnalyzerError, analyze_reviews
from demo_data import get_demo_product_and_reviews
from models import (
    AnalysisResult,
    AnalyzeManualRequest,
    AnalyzeUrlRequest,
    DemoRequest,
    ProductInfo,
    ReviewItem,
    TestKeyRequest,
)
from scraper import ScraperBlockedError, ScraperError, scrape_flipkart_reviews

load_dotenv()

app = FastAPI(title="Flipkart Review Analyzer API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "has_gemini_env_key": bool(os.getenv("GEMINI_API_KEY", "").strip()),
        "has_openai_env_key": bool(os.getenv("OPENAI_API_KEY", "").strip()),
    }


@app.post("/api/test-key")
def test_key(req: TestKeyRequest):
    from analyzer import test_api_key

    try:
        message = test_api_key(provider=req.provider, api_key=req.api_key, model=req.model)
        return {"ok": True, "message": message}
    except AnalyzerError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/analyze-url", response_model=AnalysisResult)
async def analyze_url(req: AnalyzeUrlRequest):
    try:
        product, reviews = await scrape_flipkart_reviews(req.url, max_pages=req.max_pages)
    except ScraperBlockedError as exc:
        return JSONResponse(
            status_code=422,
            content={"detail": str(exc), "error_code": "SCRAPER_BLOCKED"},
        )
    except ScraperError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        return analyze_reviews(
            product=product,
            reviews=reviews,
            provider=req.provider,
            api_key=req.api_key,
            model=req.model,
        )
    except AnalyzerError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/analyze-manual", response_model=AnalysisResult)
def analyze_manual(req: AnalyzeManualRequest):
    cleaned = [line.strip() for line in req.raw_reviews if line and line.strip()]
    if not cleaned:
        raise HTTPException(status_code=400, detail="Please provide at least one review.")

    reviews: List[ReviewItem] = []
    for idx, text in enumerate(cleaned):
        # Support optional leading rating like "5| Great product" or "[4] Good"
        rating = None
        body = text
        match = re.match(r"^(?:\[?([1-5])\]?\s*[:|\-]\s*)(.+)$", text)
        if match:
            rating = int(match.group(1))
            body = match.group(2).strip()

        reviews.append(
            ReviewItem(
                id=f"manual-{idx + 1}",
                rating=rating,
                title="",
                body=body,
                author=f"Reviewer {idx + 1}",
                verified=False,
            )
        )

    product = ProductInfo(
        title=req.product_title.strip() or "Flipkart Product",
        url=req.product_url.strip() or "https://www.flipkart.com",
        source="manual_input",
    )

    try:
        return analyze_reviews(
            product=product,
            reviews=reviews,
            provider=req.provider,
            api_key=req.api_key,
            model=req.model,
        )
    except AnalyzerError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/demo", response_model=AnalysisResult)
def run_demo(req: DemoRequest):
    product, reviews = get_demo_product_and_reviews()
    try:
        return analyze_reviews(
            product=product,
            reviews=reviews,
            provider=req.provider,
            api_key=req.api_key,
            model=req.model,
        )
    except AnalyzerError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
