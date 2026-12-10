# Flipkart Review Analyzer

A full-stack web application that analyzes Flipkart product reviews using **Gemini** or **OpenAI** APIs, displaying sentiment breakdowns, star rating distributions, pros & cons, aspect-level insights, and a searchable review explorer.

## Project Structure

- `backend/` — FastAPI server, Flipkart URL parser & scraper (`httpx` + `BeautifulSoup4`), and Gemini/OpenAI review analyzer.
- `frontend/` — React + TypeScript + Tailwind CSS + Recharts dashboard.

## Setup & Running Locally

### 1. Start the Backend (FastAPI)

```powershell
cd backend
# Optional: copy .env.example to .env and add GEMINI_API_KEY or OPENAI_API_KEY
# (You can also paste your API key directly in the web UI)
.\.venv\Scripts\uvicorn main:app --reload --port 8000
```

### 2. Start the Frontend (Vite + React)

In a second terminal:

```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173` in your browser.

## Features

- **Flipkart URL Analysis**: Paste any `flipkart.com` or `dl.flipkart.com` product link.
- **Gemini & OpenAI Support**: Switch between Gemini (`gemini-2.5-flash`) and OpenAI (`gpt-4o-mini`) with either `.env` keys or UI key input.
- **Paste Reviews Fallback**: If Flipkart blocks automated scraping on your network, switch to **Paste Reviews** (supports optional `5| Review text` star prefixes).
- **Demo Mode**: Click **Try Demo** in the header to preview the full dashboard immediately.
- **Dashboard & Export**: Sentiment pie chart, 5★–1★ rating distribution bar chart, Pros & Cons, Aspect Breakdown, filterable review list, and CSV export.
