import os
import re
from typing import List, Optional

import httpx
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


@app.middleware("http")
async def add_frame_protection_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Content-Security-Policy"] = "frame-ancestors 'none'"
    return response


@app.get("/api/health")
def health_check():
    site_key = os.getenv("RECAPTCHA_SITE_KEY", "").strip()
    secret_key = os.getenv("RECAPTCHA_SECRET_KEY", "").strip()
    return {
        "status": "ok",
        "has_gemini_env_key": bool(os.getenv("GEMINI_API_KEY", "").strip()),
        "has_openai_env_key": bool(os.getenv("OPENAI_API_KEY", "").strip()),
        "recaptcha_enabled": bool(site_key and secret_key),
        "recaptcha_site_key": site_key if (site_key and secret_key) else None,
    }


async def _verify_recaptcha(token: Optional[str]) -> None:
    secret_key = os.getenv("RECAPTCHA_SECRET_KEY", "").strip()
    if not secret_key:
        return
    if not token or not token.strip():
        raise HTTPException(status_code=400, detail="Please complete the reCAPTCHA verification.")

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                "https://www.google.com/recaptcha/api/siteverify",
                data={"secret": secret_key, "response": token.strip()},
            )
            data = resp.json()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"reCAPTCHA check error: {exc}") from exc

    if not data.get("success"):
        raise HTTPException(
            status_code=403,
            detail="reCAPTCHA verification failed. Please complete the checkbox again.",
        )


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
    await _verify_recaptcha(req.recaptcha_token)

    # Ensure an AI API key is available before spending ScraperAPI credits
    if req.provider == "gemini" and not (
        (req.api_key or "").strip() or os.getenv("GEMINI_API_KEY", "").strip()
    ):
        raise HTTPException(
            status_code=400,
            detail="Gemini API key is required. Configure it in Settings first.",
        )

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
