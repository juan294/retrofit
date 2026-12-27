import { isAnalysisId } from "@/lib/analysis/id";
import { visitorTexts } from "@/lib/analysis/texts";

export interface RequestFailure {
  readonly code: string;
  readonly message: string;
  readonly retryAt?: string;
}

export type AnalysisRequestResult = { readonly ok: true; readonly id: string } | { readonly ok: false; readonly failure: RequestFailure };

export interface RequestOptions {
  readonly deadline?: number;
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Called before each automatic retry, with the text to show while the page waits. */
  readonly onRetry?: (message: string) => void;
  /** Attempts in all while the answer is `counting`. Default COUNTING_ATTEMPTS. */
  readonly attempts?: number;
  /** Aborts the request and any retry wait; the result is then the `aborted` failure. */
  readonly signal?: AbortSignal;
}

/**
 * Attempts for one start, the first included, while the site's daily count is
 * undecided (503 `counting`). Each attempt counts against the visitor's hourly
 * limit, so the page stops after a few and shows the server's text.
 */
export const COUNTING_ATTEMPTS = 3;
export const START_BUDGET_MS = 45_000;

/** Only the explicit three-field refusal authorizes a POST. Extra fields could indicate an ambiguous start. */
export function countingDelayMs(refusal: (AnalyzeBody & { code?: unknown }) | null, field: "error" | "code"): number | null {
  if (refusal?.[field] !== "counting" || Object.keys(refusal).length !== 3) return null;
  const { message, retryAfterSeconds } = refusal;
  if (typeof message !== "string" || !message.trim()) return null;
  return typeof retryAfterSeconds === "number" && retryAfterSeconds > 0 && retryAfterSeconds <= 30 ? Math.ceil(retryAfterSeconds * 1000) : null;
}

const realSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });

/** The result of an aborted start. The page that aborted it is gone and shows nothing. */
const ABORTED: AnalysisRequestResult = { ok: false, failure: { code: "aborted", message: visitorTexts.unavailable } };

interface AnalyzeBody {
  id?: unknown;
  error?: unknown;
  message?: unknown;
  retryAt?: unknown;
  retryAfterSeconds?: unknown;
}

/**
 * POST /api/analyze `{url}`. A 503 `counting` answer (another request for the
 * site is still starting, so nothing was started) is retried by itself after
 * its `retryAfterSeconds`, up to `attempts` (COUNTING_ATTEMPTS) in all. Every other
 * answer is returned at once. After `signal` aborts, nothing else is sent and
 * the result is the `aborted` failure, never an id.
 */
export async function requestAnalysis(url: string, o: RequestOptions = {}): Promise<AnalysisRequestResult> {
  const deadline = new AbortController();
  const until = Math.min(o.deadline ?? Infinity, Date.now() + START_BUDGET_MS);
  if (until <= Date.now()) return UNKNOWN;
  const timer = setTimeout(() => deadline.abort(), until - Date.now());
  const signal = o.signal ? AbortSignal.any([o.signal, deadline.signal]) : deadline.signal;
  try {
    const result = await start(url, { ...o, signal, deadline: until });
    return o.signal?.aborted ? ABORTED : signal.aborted || Date.now() >= until ? UNKNOWN : result;
  } finally {
    clearTimeout(timer);
  }
}

const UNKNOWN: AnalysisRequestResult = { ok: false, failure: {
  code: "unknown",
  message: "Retrofit could not confirm the start. A report may exist that you cannot open. Check your connection before starting again.",
} };

async function start(url: string, o: RequestOptions): Promise<AnalysisRequestResult> {
  const send = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => realSleep(ms, o.signal));
  const attempts = Math.min(o.attempts ?? COUNTING_ATTEMPTS, COUNTING_ATTEMPTS);
  for (let attempt = 1; ; attempt++) {
    if (o.signal?.aborted) return ABORTED;
    if (o.deadline && Date.now() >= o.deadline) return UNKNOWN;
    let res: Response;
    let body: AnalyzeBody | null;
    try {
      res = await send("/api/analyze", {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ url }),
        signal: o.signal,
      });
      body = (await res.json().catch(() => null)) as AnalyzeBody | null;
    } catch {
      return o.signal?.aborted ? ABORTED : UNKNOWN;
    }
    if (o.signal?.aborted) return ABORTED;
    if (res.status === 200 && isAnalysisId(body?.id) && body.error === undefined) return { ok: true, id: body.id };
    const delay = countingDelayMs(body, "error");
    const header = res.headers.get("retry-after");
    if (res.status === 503 && delay !== null && attempt < attempts && (header === null || header === String(body?.retryAfterSeconds))) {
      o.onRetry?.(visitorTexts.countingRetry);
      await sleep(delay);
      continue;
    }
    const timedRefusal = body?.error === "home_unavailable" && typeof body.retryAt === "string" && Number.isFinite(Date.parse(body.retryAt));
    const known = res.status === 503 && (delay !== null || timedRefusal);
    if (res.status < 400 || (res.status >= 500 && !known) ||
        typeof body?.message !== "string" || !body.message.trim() || typeof body.error !== "string" || !body.error) return UNKNOWN;
    const { message, error: code } = body;
    return { ok: false, failure: { code, message, ...(typeof body?.retryAt === "string" ? { retryAt: body.retryAt } : {}) } };
  }
}
