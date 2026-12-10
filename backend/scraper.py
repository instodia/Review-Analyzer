import json
import os
import re
from typing import Any, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse, urlunparse

import httpx
from bs4 import BeautifulSoup

from models import ProductInfo, ReviewItem


class ScraperError(Exception):
    """Base error for Flipkart scraping failures."""


class ScraperBlockedError(ScraperError):
    """Raised when Flipkart blocks the request with anti-bot/CAPTCHA/403."""


DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-IN,en-US;q=0.9,en;q=0.8",
    "Connection": "keep-alive",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
}


def _is_blocked_html(html: str, status_code: int) -> bool:
    if status_code in (403, 429, 503):
        return True
    lower = html[:8000].lower()
    block_signals = [
        "are you a human",
        "captcha",
        "recaptcha",
        "access denied",
        "something went wrong",
        "enter the characters you see below",
        "cloudflare",
    ]
    return any(sig in lower for sig in block_signals)


def _normalize_flipkart_url(url: str) -> str:
    raw = url.strip()
    match = re.search(
        r"https?://(?:[\w-]+\.)?(?:flipkart\.com|fkrt\.it)[^\s\"'<>]*",
        raw,
        re.IGNORECASE,
    )
    if match:
        return match.group(0).rstrip(".,);")
    if not raw.startswith(("http://", "https://")):
        return "https://" + raw
    return raw


def _build_reviews_url(product_url: str, page: int = 1) -> Tuple[str, str]:
    """
    Convert any Flipkart product URL into its /product-reviews/ URL.
    Returns (reviews_url, canonical_product_url).
    """
    parsed = urlparse(product_url)
    host = parsed.netloc.lower()
    if "flipkart.com" not in host:
        raise ScraperError("Please enter a valid Flipkart product URL (flipkart.com).")

    path = parsed.path
    query = parse_qs(parsed.query)
    pid = query.get("pid", [None])[0]

    # If already a product-reviews URL
    if "/product-reviews/" in path:
        base_query = f"pid={pid}&page={page}" if pid else f"page={page}"
        reviews_url = urlunparse(("https", "www.flipkart.com", path, "", base_query, ""))
        product_path = path.replace("/product-reviews/", "/p/")
        canonical_product = urlunparse(
            ("https", "www.flipkart.com", product_path, "", f"pid={pid}" if pid else "", "")
        )
        return reviews_url, canonical_product

    # Standard product URL: /<slug>/p/<itm_id>
    if "/p/" in path:
        reviews_path = path.replace("/p/", "/product-reviews/", 1)
        base_query = f"pid={pid}&page={page}" if pid else f"page={page}"
        reviews_url = urlunparse(("https", "www.flipkart.com", reviews_path, "", base_query, ""))
        canonical_product = urlunparse(
            ("https", "www.flipkart.com", path, "", f"pid={pid}" if pid else "", "")
        )
        return reviews_url, canonical_product

    raise ScraperError(
        "Could not detect a Flipkart product page (/p/ or /product-reviews/) in that URL."
    )


def _extract_initial_state(html: str) -> Optional[dict]:
    match = re.search(
        r"window\.__INITIAL_STATE__\s*=\s*(\{.*?\});\s*</script>",
        html,
        re.S,
    )
    if not match:
        return None
    try:
        return json.loads(match.group(1))
    except json.JSONDecodeError:
        return None


def _find_reviews_in_state(obj: Any, found: List[dict], depth: int = 0) -> None:
    if depth > 14:
        return
    if isinstance(obj, dict):
        if obj.get("type") == "ProductReviewValue" or (
            "author" in obj and "text" in obj and "rating" in obj
        ):
            found.append(obj)
            return
        for val in obj.values():
            _find_reviews_in_state(val, found, depth + 1)
    elif isinstance(obj, list):
        for item in obj:
            _find_reviews_in_state(item, found, depth + 1)


def _find_first_in_state(obj: Any, predicate, depth: int = 0) -> Optional[dict]:
    if depth > 14:
        return None
    if isinstance(obj, dict):
        if predicate(obj):
            return obj
        for val in obj.values():
            res = _find_first_in_state(val, predicate, depth + 1)
            if res is not None:
                return res
    elif isinstance(obj, list):
        for item in obj:
            res = _find_first_in_state(item, predicate, depth + 1)
            if res is not None:
                return res
    return None


def _extract_product_info(soup: BeautifulSoup, canonical_url: str, state: Optional[dict] = None) -> ProductInfo:
    title = "Flipkart Product"
    for selector in ["span.VU-ZEz", "h1.yhB1nd", "h1 span", "title"]:
        el = soup.select_one(selector)
        if el and el.get_text(strip=True):
            text = el.get_text(" ", strip=True)
            if selector == "title":
                text = text.split(" - Buy ")[0].split("|")[0].split("Reviews:")[0].strip()
            if len(text) > 3:
                title = text
                break

    price = None
    for selector in ["div.Nx9bqj.CxhGGd", "div._30jeq3._16Jk6d", "div.Nx9bqj"]:
        el = soup.select_one(selector)
        if el and "₹" in el.get_text():
            price = el.get_text(strip=True)
            break

    overall_rating = None
    total_ratings_text = None

    if state:
        rating_obj = _find_first_in_state(
            state,
            lambda d: d.get("type") == "RatingValue" and "average" in d,
        )
        if rating_obj:
            try:
                val = float(rating_obj["average"])
                if 1.0 <= val <= 5.0:
                    overall_rating = round(val, 1)
            except (TypeError, ValueError):
                pass
            rc = rating_obj.get("count")
            rvc = rating_obj.get("reviewCount")
            if rc is not None and rvc is not None:
                total_ratings_text = f"{rc:,} Ratings & {rvc:,} Reviews"

        if not price:
            price_obj = _find_first_in_state(
                state,
                lambda d: d.get("type") == "Price" and "value" in d and d.get("currency") == "INR",
            )
            if price_obj and price_obj.get("value"):
                price = f"₹{price_obj['value']:,}"

    if overall_rating is None:
        for selector in ["div.XQDdHH", "div._3LWZlK", "div.ipqd2A"]:
            el = soup.select_one(selector)
            if el:
                match = re.search(r"(\d(?:\.\d)?)", el.get_text(strip=True))
                if match:
                    val = float(match.group(1))
                    if 1.0 <= val <= 5.0:
                        overall_rating = val
                        break

    if not total_ratings_text:
        for selector in ["span.Wphh3N", "span._2_R_DZ"]:
            el = soup.select_one(selector)
            if el and el.get_text(strip=True):
                total_ratings_text = el.get_text(" ", strip=True)
                break

    image_url = None
    for selector in ["img.DByuf4", "img._396cs4", "img.q6DClP"]:
        el = soup.select_one(selector)
        if el and el.get("src"):
            image_url = el["src"]
            break

    return ProductInfo(
        title=title,
        url=canonical_url,
        image_url=image_url,
        price=price,
        overall_rating=overall_rating,
        total_ratings_text=total_ratings_text,
        source="flipkart_live",
    )


def _parse_reviews_from_state(state: dict, page_num: int) -> List[ReviewItem]:
    raw_reviews: List[dict] = []
    _find_reviews_in_state(state, raw_reviews)
    reviews: List[ReviewItem] = []

    for idx, item in enumerate(raw_reviews):
        body = str(item.get("text") or "").strip()
        title = str(item.get("title") or "").strip()
        if not body and not title:
            continue

        rating_val = item.get("rating")
        rating: Optional[int] = None
        if isinstance(rating_val, (int, float)) and 1 <= int(rating_val) <= 5:
            rating = int(rating_val)

        reviews.append(
            ReviewItem(
                id=str(item.get("id") or f"fk-{page_num}-{idx + 1}"),
                rating=rating,
                title=title,
                body=body or title,
                author=str(item.get("author") or "Flipkart Customer").strip(),
                date=str(item.get("created") or "").strip(),
                verified=bool(item.get("certifiedBuyer", False)),
            )
        )
    return reviews


def _parse_reviews_from_soup(soup: BeautifulSoup, page_num: int) -> List[ReviewItem]:
    reviews: List[ReviewItem] = []

    # Flipkart uses several container classes depending on category/layout
    containers = soup.select("div.cPHDOP div.col.EPCmJX")
    if not containers:
        containers = soup.select("div._27M-vq, div.col._2wzgFH.K0kLPL")

    for idx, card in enumerate(containers):
        rating: Optional[int] = None
        rating_el = card.select_one("div.XQDdHH, div._3LWZlK")
        if rating_el:
            m = re.search(r"([1-5])", rating_el.get_text(strip=True))
            if m:
                rating = int(m.group(1))

        title = ""
        title_el = card.select_one("p.z9E0IG, p._2-N8zT")
        if title_el:
            title = title_el.get_text(" ", strip=True)

        body = ""
        body_el = card.select_one("div.ZmyHeo, div.t-ZTKy")
        if body_el:
            # Remove "READ MORE" span if present
            for rm in body_el.select("span.wTYmpv, span._1BWGvX"):
                rm.decompose()
            body = body_el.get_text(" ", strip=True)

        if not body and not title:
            continue

        author = "Flipkart Customer"
        author_el = card.select_one("p._2NsDsF.AwS1CA, p._2sc7ZR._2V5EHH")
        if author_el:
            author = author_el.get_text(" ", strip=True)

        date = ""
        date_els = card.select("p._2NsDsF, p._2sc7ZR")
        if len(date_els) >= 2:
            date = date_els[-1].get_text(" ", strip=True)

        verified = "certified buyer" in card.get_text(" ", strip=True).lower()

        reviews.append(
            ReviewItem(
                id=f"fk-{page_num}-{idx + 1}",
                rating=rating,
                title=title,
                body=body or title,
                author=author,
                date=date,
                verified=verified,
            )
        )

    return reviews


async def _fetch_page(
    client: httpx.AsyncClient, url: str, scraper_api_key: str
) -> Tuple[httpx.Response, str]:
    """Fetch a URL directly or via ScraperAPI when SCRAPER_API_KEY is configured."""
    if scraper_api_key:
        resp = await client.get(
            "https://api.scraperapi.com",
            params={
                "api_key": scraper_api_key,
                "url": url,
                "country_code": "in",
            },
            timeout=httpx.Timeout(35.0),
        )
        final_url = resp.headers.get("sa-final-url") or url
        return resp, final_url

    resp = await client.get(url)
    return resp, str(resp.url)


def _validate_flipkart_input_url(normalized: str) -> None:
    """Validate that the URL is a real Flipkart link before making any network/ScraperAPI call."""
    parsed = urlparse(normalized)
    host = parsed.netloc.lower().split(":")[0]
    if parsed.scheme not in ("http", "https") or not host:
        raise ScraperError("Invalid URL. Please enter a valid Flipkart product link.")

    is_flipkart_host = (
        host == "flipkart.com"
        or host.endswith(".flipkart.com")
        or host == "fkrt.it"
        or host.endswith(".fkrt.it")
    )
    if not is_flipkart_host:
        raise ScraperError("Only Flipkart links (flipkart.com / dl.flipkart.com / fkrt.it) are supported.")

    is_short_link = host in ("dl.flipkart.com", "fkrt.it") or parsed.path.startswith("/s/")
    if not is_short_link and "/p/" not in parsed.path and "/product-reviews/" not in parsed.path:
        raise ScraperError(
            "Please enter a valid Flipkart product link (containing /p/ or /product-reviews/)."
        )


async def scrape_flipkart_reviews(url: str, max_pages: int = 3) -> Tuple[ProductInfo, List[ReviewItem]]:
    normalized = _normalize_flipkart_url(url)
    _validate_flipkart_input_url(normalized)
    scraper_api_key = os.getenv("SCRAPER_API_KEY", "").strip()

    async with httpx.AsyncClient(
        headers=DEFAULT_HEADERS,
        follow_redirects=True,
        timeout=httpx.Timeout(25.0),
    ) as client:
        # Resolve short links (dl.flipkart.com, fkrt.it, etc.)
        try:
            initial_resp, resolved_url = await _fetch_page(client, normalized, scraper_api_key)
        except httpx.RequestError as exc:
            raise ScraperError(f"Network error reaching Flipkart: {exc}") from exc

        if _is_blocked_html(initial_resp.text, initial_resp.status_code):
            raise ScraperBlockedError(
                f"Flipkart blocked automated access from the server IP (HTTP {initial_resp.status_code}). "
                "Cloud/datacenter IPs like Vercel are often blocked by Flipkart."
            )

        reviews_base_url, canonical_product_url = _build_reviews_url(resolved_url, page=1)

        initial_soup = BeautifulSoup(initial_resp.text, "lxml")
        initial_state = _extract_initial_state(initial_resp.text)
        product_info = _extract_product_info(initial_soup, canonical_product_url, initial_state)

        all_reviews: List[ReviewItem] = []
        seen_texts = set()
        last_status = initial_resp.status_code
        had_state = False

        for page in range(1, max_pages + 1):
            page_url, _ = _build_reviews_url(resolved_url, page=page)
            try:
                resp, _ = await _fetch_page(client, page_url, scraper_api_key)
                last_status = resp.status_code
            except httpx.RequestError as exc:
                if page == 1 and not all_reviews:
                    raise ScraperError(f"Network error fetching reviews page: {exc}") from exc
                break

            if _is_blocked_html(resp.text, resp.status_code):
                if page == 1 and not all_reviews:
                    raise ScraperBlockedError(
                        f"Flipkart blocked the reviews page (HTTP {resp.status_code} on {page_url}). "
                        "Cloud/datacenter IPs like Vercel are often blocked by Flipkart."
                    )
                break

            soup = BeautifulSoup(resp.text, "lxml")
            state = _extract_initial_state(resp.text)
            if state:
                had_state = True

            if page == 1 and product_info.title == "Flipkart Product":
                extracted = _extract_product_info(soup, canonical_product_url, state)
                product_info.title = extracted.title
                product_info.overall_rating = product_info.overall_rating or extracted.overall_rating
                product_info.total_ratings_text = (
                    product_info.total_ratings_text or extracted.total_ratings_text
                )

            page_reviews = _parse_reviews_from_state(state, page) if state else []
            if not page_reviews:
                page_reviews = _parse_reviews_from_soup(soup, page)
            if not page_reviews:
                break

            for r in page_reviews:
                key = (r.title.strip(), r.body.strip())
                if key not in seen_texts:
                    seen_texts.add(key)
                    all_reviews.append(r)

        if not all_reviews:
            raise ScraperBlockedError(
                f"No reviews found (HTTP {last_status}, INITIAL_STATE={'present' if had_state else 'missing'}, "
                f"URL={reviews_base_url}). The product may have 0 reviews or Flipkart returned a JS/login wall."
            )

        return product_info, all_reviews
