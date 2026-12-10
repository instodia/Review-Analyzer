import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Moon,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AnalysisResult, HealthStatus, SentimentLabel } from "./types";

const STORAGE_KEY = "flipkart_analyzer_gemini_key";
const THEME_STORAGE_KEY = "flipkart_analyzer_theme";

function extractFlipkartUrl(input: string): string | null {
  const match = input.match(/https?:\/\/(?:[\w-]+\.)?(?:flipkart\.com|fkrt\.it)[^\s"'<>]*/i);
  if (match) {
    return match[0].replace(/[.,);]+$/, "");
  }
  const bareMatch = input.match(/(?:www\.|dl\.)?flipkart\.com\/[^\s"'<>]*/i);
  if (bareMatch) {
    return "https://" + bareMatch[0].replace(/[.,);]+$/, "");
  }
  return null;
}

const SENTIMENT_COLORS: Record<SentimentLabel, string> = {
  positive: "#10b981",
  neutral: "#f59e0b",
  negative: "#ef4444",
};

export default function App() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });

  const themeBtnRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const isDark = theme === "dark";

  function handleToggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    const btn = themeBtnRef.current;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!btn || !doc.startViewTransition || prefersReducedMotion) {
      setTheme(nextTheme);
      return;
    }

    const rect = btn.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        setTheme(nextTheme);
      });
    });

    transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 480,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          pseudoElement: "::view-transition-new(root)",
        }
      );
    });
  }

  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(3);

  const [savedApiKey, setSavedApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });

  // Settings modal state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftKey, setDraftKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null);
  const recaptchaRef = useRef<HTMLDivElement>(null);
  const recaptchaWidgetId = useRef<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);

  const [sentimentFilter, setSentimentFilter] = useState<"all" | SentimentLabel>("all");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    fetch("/api/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setHealth(data);
      })
      .catch(() => {});
  }, []);

  // Load and render Google reCAPTCHA v2 widget when enabled
  useEffect(() => {
    const siteKey = health?.recaptcha_site_key;
    if (!health?.recaptcha_enabled || !siteKey) return;

    const renderWidget = () => {
      const g = (window as unknown as {
        grecaptcha?: {
          render: (el: HTMLElement, opts: Record<string, unknown>) => number;
          reset: (id?: number) => void;
        };
      }).grecaptcha;

      if (!g || !recaptchaRef.current || recaptchaWidgetId.current !== null) return;
      recaptchaWidgetId.current = g.render(recaptchaRef.current, {
        sitekey: siteKey,
        theme: theme === "dark" ? "dark" : "light",
        callback: (token: string) => setRecaptchaToken(token),
        "expired-callback": () => setRecaptchaToken(null),
      });
    };

    const existingScript = document.getElementById("recaptcha-script");
    if (!existingScript) {
      (window as unknown as { onRecaptchaLoad?: () => void }).onRecaptchaLoad = renderWidget;
      const script = document.createElement("script");
      script.id = "recaptcha-script";
      script.src = "https://www.google.com/recaptcha/api.js?onload=onRecaptchaLoad&render=explicit";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    } else {
      renderWidget();
    }
  }, [health?.recaptcha_enabled, health?.recaptcha_site_key, theme]);

  const isKeyConfigured = Boolean(savedApiKey.trim() || health?.has_gemini_env_key);

  function openSettings() {
    setDraftKey(savedApiKey);
    setKeyStatus(null);
    setShowKey(false);
    setSettingsOpen(true);
  }

  const isSameAsSavedKey = Boolean(
    savedApiKey.trim() && draftKey.trim() === savedApiKey.trim()
  );

  async function handleSaveOrTestKey(e: React.FormEvent) {
    e.preventDefault();
    const candidate = draftKey.trim();
    if (!candidate) {
      setKeyStatus({
        ok: false,
        message: "Please enter your Gemini API key first.",
      });
      return;
    }

    setSavingKey(true);
    setKeyStatus(null);

    try {
      const res = await fetch("/api/test-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "gemini",
          api_key: candidate,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setKeyStatus({
          ok: false,
          message: isSameAsSavedKey
            ? `Saved API key test failed: ${data?.detail || "Verification failed"}`
            : `API key is invalid or not working. Key was NOT saved. (${
                data?.detail || "Verification failed"
              })`,
        });
        return;
      }

      if (isSameAsSavedKey) {
        setKeyStatus({
          ok: true,
          message: data.message || "Gemini API key is working!",
        });
        return;
      }

      try {
        localStorage.setItem(STORAGE_KEY, candidate);
      } catch {
        // Ignore storage quota errors
      }
      setSavedApiKey(candidate);
      setKeyStatus({
        ok: true,
        message: "Gemini API key verified and saved! You won't need to enter it again.",
      });
    } catch (err) {
      setKeyStatus({
        ok: false,
        message: `Could not verify API key: ${
          err instanceof Error ? err.message : "Backend unreachable"
        }.${isSameAsSavedKey ? "" : " Key was NOT saved."}`,
      });
    } finally {
      setSavingKey(false);
    }
  }

  function handleClearSavedKey() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    setSavedApiKey("");
    setDraftKey("");
    setKeyStatus({ ok: true, message: "Saved API key removed." });
  }

  async function handleAnalyzeUrl(e: React.FormEvent) {
    e.preventDefault();
    const extracted = extractFlipkartUrl(url);
    if (!extracted) {
      setError("Please enter a valid Flipkart product link (flipkart.com or dl.flipkart.com).");
      return;
    }
    const targetUrl = extracted.trim();
    if (extracted !== url) {
      setUrl(extracted);
    }

    if (!isKeyConfigured) {
      setError("Please configure your Gemini API key in Settings first.");
      openSettings();
      return;
    }

    if (health?.recaptcha_enabled && !recaptchaToken) {
      setError("Please complete the reCAPTCHA checkbox first.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/analyze-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: targetUrl,
          provider: "gemini",
          api_key: savedApiKey.trim() || null,
          max_pages: maxPages,
          recaptcha_token: recaptchaToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail || "Failed to analyze Flipkart URL.");
      }
      setResult(data);
      setSentimentFilter("all");
      setSearchQuery("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error.");
    } finally {
      setLoading(false);
      if (health?.recaptcha_enabled) {
        setRecaptchaToken(null);
        const g = (window as unknown as { grecaptcha?: { reset: (id?: number) => void } })
          .grecaptcha;
        if (g && recaptchaWidgetId.current !== null) {
          g.reset(recaptchaWidgetId.current);
        }
      }
    }
  }

  async function handlePasteOrClear() {
    if (url.trim().length > 0) {
      setUrl("");
      setError(null);
      return;
    }

    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return;
      const extracted = extractFlipkartUrl(text);
      setUrl(extracted || text.trim());
      setError(null);
    } catch {
      setError("Clipboard access denied. Please paste the link manually.");
    }
  }

  function handleExportCsv() {
    if (!result) return;
    const header = ["ID", "Rating", "Sentiment", "Title", "Body", "Author", "Date", "Verified"];
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = result.reviews.map((r) => [
      r.id,
      r.rating?.toString() ?? "",
      r.sentiment ?? "",
      escape(r.title),
      escape(r.body),
      escape(r.author),
      escape(r.date),
      r.verified ? "Yes" : "No",
    ]);
    const csv = [header.join(","), ...rows.map((row) => row.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "flipkart-reviews-analysis.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  const filteredReviews = useMemo(() => {
    if (!result) return [];
    return result.reviews.filter((r) => {
      if (sentimentFilter !== "all" && r.sentiment !== sentimentFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          r.body.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.author.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [result, sentimentFilter, searchQuery]);

  const sentimentPieData = useMemo(() => {
    if (!result) return [];
    return [
      { name: "Positive", value: result.sentiment.positive, color: SENTIMENT_COLORS.positive },
      { name: "Neutral", value: result.sentiment.neutral, color: SENTIMENT_COLORS.neutral },
      { name: "Negative", value: result.sentiment.negative, color: SENTIMENT_COLORS.negative },
    ].filter((d) => d.value > 0);
  }, [result]);

  const ratingChartData = useMemo(() => {
    if (!result) return [];
    return result.rating_distribution.map((b) => ({
      label: `${b.stars}★`,
      count: b.count,
      percentage: b.percentage,
    }));
  }, [result]);

  const tooltipStyle = {
    backgroundColor: isDark ? "#0f172a" : "#ffffff",
    borderColor: isDark ? "#334155" : "#e2e8f0",
    borderRadius: "0.75rem",
    color: isDark ? "#f8fafc" : "#0f172a",
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-gradient-to-b dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3 sm:px-4 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-600/25 sm:h-10 sm:w-10">
              <Sparkles className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold tracking-tight text-slate-900 dark:text-white sm:text-lg">
                Flipkart Review Analyzer
              </h1>
              <p className="hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
                Powered by Google Gemini • Sentiment, ratings &amp; buyer insights
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Dark / Light Mode Toggle */}
            <button
              ref={themeBtnRef}
              type="button"
              onClick={handleToggleTheme}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-200 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700"
              aria-label="Toggle Dark/Light Mode"
              title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {isDark ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={openSettings}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-700 transition hover:bg-slate-200 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
              aria-label="Open Settings"
              title="Settings"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-3 py-4 sm:space-y-6 sm:px-4 sm:py-6">
        {/* Input Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/70 dark:shadow-2xl dark:shadow-black/20 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 sm:text-sm">
              <Link2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Flipkart Product Link
            </span>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium sm:px-2.5 sm:py-1 sm:text-xs ${
                health?.status === "ok"
                  ? "bg-emerald-50 text-emerald-700 dark:bg-slate-800/90 dark:text-emerald-400"
                  : "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health?.status === "ok" ? "bg-emerald-500 dark:bg-emerald-400" : "bg-rose-500"
                }`}
              />
              {health?.status === "ok" ? "Online" : "Offline"}
            </span>
          </div>

          <form onSubmit={handleAnalyzeUrl} className="space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:gap-3">
              <div className="relative flex-1">
                <input
                  type="text"
                  inputMode="url"
                  required
                  value={url}
                  onChange={(e) => {
                    const val = e.target.value;
                    const extracted = extractFlipkartUrl(val);
                    setUrl(extracted && val !== extracted ? extracted : val);
                  }}
                  placeholder="Paste Flipkart product link..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-3.5 pr-10 text-sm text-slate-900 placeholder-slate-400 transition focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700/90 dark:bg-slate-950/90 dark:text-white dark:placeholder-slate-500 dark:focus:bg-slate-950 sm:pl-4"
                />
                <button
                  type="button"
                  onClick={handlePasteOrClear}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label={url.trim() ? "Clear link" : "Paste link"}
                  title={url.trim() ? "Clear" : "Paste from clipboard"}
                >
                  {url.trim() ? (
                    <X className="h-4 w-4" />
                  ) : (
                    <ClipboardPaste className="h-4 w-4" />
                  )}
                </button>
              </div>

              <div className="relative sm:w-44">
                <select
                  value={maxPages}
                  onChange={(e) => setMaxPages(Number(e.target.value))}
                  className="w-full cursor-pointer appearance-none rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-3.5 pr-9 text-xs font-medium text-slate-800 transition hover:border-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700/90 dark:bg-slate-950/90 dark:text-slate-200 dark:hover:border-slate-600 sm:text-sm"
                  title="Number of reviews to analyze"
                >
                  <option value={1}>~10 reviews</option>
                  <option value={2}>~20 reviews</option>
                  <option value={3}>~30 reviews</option>
                  <option value={5}>~50 reviews</option>
                  <option value={10}>~100 reviews</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-400" />
              </div>
            </div>

            <div className="flex flex-col items-center justify-end gap-3 sm:flex-row">
              {health?.recaptcha_enabled && (
                <div className="flex justify-center">
                  <div ref={recaptchaRef} />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-500 disabled:opacity-50 sm:w-auto"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Analyze
                  </>
                )}
              </button>
            </div>
          </form>

          {error && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" />
              <span className="break-all">{error}</span>
            </div>
          )}
        </section>

        {/* Empty State */}
        {!result && !loading && (
          <section className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-4 py-10 text-center dark:border-slate-800 dark:bg-slate-900/30 sm:px-6 sm:py-12">
            <Sparkles className="mx-auto mb-2.5 h-7 w-7 text-blue-500 dark:text-blue-400/80 sm:h-8 sm:w-8" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200 sm:text-base">
              Analyze any Flipkart product
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Paste a Flipkart link above for sentiment charts, pros &amp; cons, and AI insights.
            </p>
            {!isKeyConfigured && (
              <button
                type="button"
                onClick={openSettings}
                className="mt-4 inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
              >
                <Settings className="h-3.5 w-3.5" />
                Configure API Key
              </button>
            )}
          </section>
        )}

        {/* Results Dashboard */}
        {result && (
          <div className="space-y-4 sm:space-y-6">
            {/* Quick Stat Strip */}
            <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-4">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">Reviews</p>
                <p className="mt-0.5 text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
                  {result.reviews_analyzed}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-4">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">Positive</p>
                <p className="mt-0.5 text-xl font-bold text-emerald-600 dark:text-emerald-400 sm:text-2xl">
                  {result.sentiment.positive_pct}%
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-4">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">Negative</p>
                <p className="mt-0.5 text-xl font-bold text-rose-600 dark:text-rose-400 sm:text-2xl">
                  {result.sentiment.negative_pct}%
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-4">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">Verdict</p>
                <p
                  className={`mt-1 truncate text-sm font-bold sm:text-lg ${
                    result.verdict === "Recommended"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : result.verdict === "Not Recommended"
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {result.verdict}
                </p>
              </div>
            </section>

            {/* Product Overview */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-6">
              <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
                <div className="space-y-1.5 sm:space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:text-xs">
                      Live Flipkart
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400 sm:text-xs">
                      {result.provider_used}
                    </span>
                  </div>

                  <h2 className="text-base font-bold leading-snug text-slate-900 dark:text-white sm:text-xl">
                    {result.product.title}
                  </h2>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 sm:gap-4 sm:text-sm">
                    {result.product.price && (
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {result.product.price}
                      </span>
                    )}
                    {result.product.overall_rating && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                        {result.product.overall_rating} <Star className="h-3 w-3 fill-current" />
                      </span>
                    )}
                    {result.product.total_ratings_text && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {result.product.total_ratings_text}
                      </span>
                    )}
                    {result.product.url && (
                      <a
                        href={result.product.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline dark:text-blue-400"
                      >
                        Flipkart <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div
                  className={`inline-flex shrink-0 items-center gap-2 self-start rounded-xl border px-3 py-2 text-xs font-semibold sm:px-4 sm:py-2.5 sm:text-sm ${
                    result.verdict === "Recommended"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400"
                      : result.verdict === "Not Recommended"
                      ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400"
                      : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400"
                  }`}
                >
                  {result.verdict === "Recommended" ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : result.verdict === "Not Recommended" ? (
                    <XCircle className="h-4 w-4" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                  {result.verdict}
                </div>
              </div>

              <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 sm:mt-4 sm:p-4 sm:text-sm">
                {result.executive_summary}
              </p>
            </section>

            {/* Charts Grid */}
            <section className="grid gap-4 sm:gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-5">
                <h3 className="mb-1 text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
                  Sentiment Breakdown
                </h3>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Across {result.reviews_analyzed} analyzed reviews
                </p>

                <div className="grid items-center gap-4 sm:grid-cols-2">
                  <div className="h-48 sm:h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={sentimentPieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={48}
                          outerRadius={76}
                          paddingAngle={3}
                        >
                          {sentimentPieData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="space-y-2.5 sm:space-y-3">
                    <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                      <span className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 sm:text-sm">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                        Positive
                      </span>
                      <span className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                        {result.sentiment.positive} ({result.sentiment.positive_pct}%)
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                      <span className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 sm:text-sm">
                        <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                        Neutral
                      </span>
                      <span className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                        {result.sentiment.neutral} ({result.sentiment.neutral_pct}%)
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                      <span className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400 sm:text-sm">
                        <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                        Negative
                      </span>
                      <span className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                        {result.sentiment.negative} ({result.sentiment.negative_pct}%)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-5">
                <h3 className="mb-1 text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
                  Rating Distribution
                </h3>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Star ratings from 5★ down to 1★
                </p>

                <div className="h-48 sm:h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={ratingChartData} layout="vertical" margin={{ left: 0, right: 20 }}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={isDark ? "#1e293b" : "#e2e8f0"}
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        stroke={isDark ? "#64748b" : "#64748b"}
                        fontSize={12}
                        allowDecimals={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="label"
                        stroke={isDark ? "#cbd5e1" : "#334155"}
                        fontSize={12}
                        width={38}
                      />
                      <Tooltip
                        formatter={(value) => [`${value ?? 0} reviews`, "Count"]}
                        contentStyle={tooltipStyle}
                      />
                      <Bar dataKey="count" radius={[0, 6, 6, 0]} fill="#3b82f6" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>

            {/* Pros & Cons */}
            <section className="grid gap-4 sm:gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm dark:border-emerald-500/20 dark:bg-slate-900/70 sm:p-5">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 sm:text-base">
                  <ThumbsUp className="h-4 w-4" />
                  Key Pros
                </h3>
                <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300 sm:text-sm">
                  {result.pros.map((pro, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
                      <span>{pro}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-sm dark:border-rose-500/20 dark:bg-slate-900/70 sm:p-5">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-400 sm:text-base">
                  <ThumbsDown className="h-4 w-4" />
                  Key Cons
                </h3>
                <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300 sm:text-sm">
                  {result.cons.map((con, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" />
                      <span>{con}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            {/* Aspect Insights */}
            {result.aspects.length > 0 && (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-5">
                <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
                  Aspect Breakdown
                </h3>
                <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                  {result.aspects.map((asp, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/70 sm:p-4"
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-medium text-slate-900 dark:text-white">
                          {asp.aspect}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            asp.sentiment === "positive"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : asp.sentiment === "negative"
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {asp.score}/100
                        </span>
                      </div>
                      <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            asp.sentiment === "positive"
                              ? "bg-emerald-500"
                              : asp.sentiment === "negative"
                              ? "bg-rose-500"
                              : "bg-amber-500"
                          }`}
                          style={{ width: `${asp.score}%` }}
                        />
                      </div>
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {asp.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Review Explorer */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 sm:p-5">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
                  Reviews ({filteredReviews.length})
                </h3>

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search reviews..."
                      className="w-full rounded-lg border border-slate-300 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500 sm:w-48"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                      {(["all", "positive", "neutral", "negative"] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setSentimentFilter(tab)}
                          className={`rounded-md px-2.5 py-1 capitalize transition ${
                            sentimentFilter === tab
                              ? "bg-white font-medium text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
                              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                          }`}
                        >
                          {tab}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 sm:space-y-3">
                {filteredReviews.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60 sm:p-4"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {r.rating !== null && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-900 dark:bg-slate-800 dark:text-white">
                            {r.rating} <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          </span>
                        )}
                        {r.title && (
                          <span className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                            {r.title}
                          </span>
                        )}
                      </div>

                      {r.sentiment && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize sm:px-2.5 sm:text-xs ${
                            r.sentiment === "positive"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                              : r.sentiment === "negative"
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400"
                              : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400"
                          }`}
                        >
                          {r.sentiment}
                        </span>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 sm:text-sm">
                      {r.body}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 sm:gap-3 sm:text-xs">
                      <span>{r.author}</span>
                      {r.verified && (
                        <span className="text-emerald-600 dark:text-emerald-400/90">
                          ✓ Certified Buyer
                        </span>
                      )}
                      {r.date && <span>{r.date}</span>}
                    </div>
                  </div>
                ))}

                {filteredReviews.length === 0 && (
                  <p className="py-6 text-center text-sm text-slate-500">
                    No reviews match the current filter.
                  </p>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-600/20 dark:text-blue-400">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Configure API Key
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Google Gemini (gemini-3.5-flash-lite)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                aria-label="Close Settings"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOrTestKey} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Gemini API Key
                </label>
                <div className="relative">
                  <input
                    type={showKey ? "text" : "password"}
                    value={draftKey}
                    onChange={(e) => {
                      setDraftKey(e.target.value);
                      setKeyStatus(null);
                    }}
                    placeholder="AIza..."
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-3.5 pr-10 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500 dark:focus:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label="Toggle API key visibility"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Your key is tested automatically before saving and stored locally in your browser.
                  {health?.has_gemini_env_key &&
                    " (A server .env GEMINI_API_KEY is also available as fallback.)"}
                </p>
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-500 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                >
                  Get your Gemini API key from Google AI Studio
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {keyStatus && (
                <div
                  className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                    keyStatus.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                      : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                  }`}
                >
                  {keyStatus.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  )}
                  <span className="break-all">{keyStatus.message}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {savedApiKey ? (
                  <button
                    type="button"
                    onClick={handleClearSavedKey}
                    disabled={savingKey}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Key
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="submit"
                  disabled={savingKey}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
                >
                  {savingKey ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {isSameAsSavedKey ? "Testing..." : "Testing & Saving..."}
                    </>
                  ) : isSameAsSavedKey ? (
                    "Test Key"
                  ) : (
                    "Save API Key"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
