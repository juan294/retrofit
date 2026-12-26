import { visitorTexts } from "@/lib/analysis/texts";
import { pollAction, pollDelay, isUtcTime, type PollAction } from "./poll";

const READ_TIMEOUT = 10_000;
const RETRY_BUDGET = 30_000;
const RETRY_DELAYS = [1000, 2000, 5000, 5000, 5000];
const RETRY = { kind: "retry" } as const;

export type WatchUpdate = Exclude<PollAction, typeof RETRY> | { kind: "paused"; retryAt?: string };

function afterSeconds(seconds: unknown): number {
  if (typeof seconds !== "number" || seconds <= 0) return 0;
  const at = Date.now() + Math.ceil(seconds * 1000);
  return Number.isFinite(new Date(at).getTime()) ? at : 0;
}

function headerWait(value: string | null): number {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return afterSeconds(Number(value));
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toUTCString() === value ? date.getTime() : 0;
}

function bodyWait(body: unknown): number {
  if (!body || typeof body !== "object") return 0;
  const date = "retryAt" in body && isUtcTime(body.retryAt) ? Date.parse(body.retryAt) : 0;
  return Math.max(date || 0, "retryAfterSeconds" in body ? afterSeconds(body.retryAfterSeconds) : 0);
}

/** Watch one analysis until a terminal reply or a pause. Resume mounts a fresh watch on the same ID. */
export function watchAnalysis(id: string, update: (result: WatchUpdate) => void): () => void {
  const started = Date.now();
  let due = started;
  let budgetEnd = Infinity;
  let retries = 0;
  let done = false;
  let timer: ReturnType<typeof setTimeout>;
  let active: AbortController | undefined;

  function dispose() {
    done = true;
    clearTimeout(timer);
    active?.abort();
    active = undefined;
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", wake);
  }

  function pause(waitUntil = 0) {
    dispose();
    update(waitUntil > Date.now() ? { kind: "paused", retryAt: new Date(waitUntil).toISOString() } : { kind: "paused" });
  }

  function wake() {
    if (done || active) return;
    clearTimeout(timer);
    const now = Date.now();
    if (now >= budgetEnd) return pause();
    if (document.visibilityState === "hidden") {
      if (Number.isFinite(budgetEnd)) timer = setTimeout(wake, budgetEnd - now);
    } else if (now < due) {
      timer = setTimeout(wake, due - now);
    } else {
      void read(now);
    }
  }

  async function read(now: number) {
    const attempt = new AbortController();
    active = attempt;
    const deadline = Math.min(now + READ_TIMEOUT, budgetEnd);
    let waitUntil = 0;

    function finish(action: PollAction) {
      // A late body from a timed-out or disposed read cannot replace a newer result.
      if (active !== attempt) return;
      clearTimeout(timer);
      active = undefined;
      attempt.abort();
      const ended = Date.now();
      if (action.kind === "retry") {
        if (!retries) budgetEnd = ended + RETRY_BUDGET;
        const delay = RETRY_DELAYS[retries++];
        if (delay === undefined || Math.max(ended + delay, waitUntil) >= budgetEnd) return pause(waitUntil);
        due = Math.max(ended + delay, waitUntil);
      } else {
        update(action);
        if (action.kind !== "progress") return dispose();
        retries = 0;
        budgetEnd = Infinity;
        due = Math.max(ended + pollDelay(ended - started), waitUntil);
        if (due - ended >= RETRY_BUDGET) return pause(due);
      }
      wake();
    }

    timer = setTimeout(() => finish(RETRY), deadline - now);
    let action: PollAction = RETRY;
    try {
      const response = await fetch(`/api/analyze/${id}?include=result`, {
        credentials: "same-origin", cache: "no-store", signal: attempt.signal,
      });
      if (attempt.signal.aborted) return;
      const { status } = response;
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        const missing = status === 401 || status === 403 || status === 404;
        action = { kind: "failed", failure: missing
          ? { code: "not_found", message: visitorTexts.otherBrowser }
          : { code: "request_rejected", message: visitorTexts.unavailable } };
      } else {
        // Retain Retry-After even when the body never finishes.
        waitUntil = headerWait(response.headers.get("retry-after"));
        const body: unknown = await response.json();
        if (attempt.signal.aborted) return;
        waitUntil = Math.max(waitUntil, bodyWait(body));
        if (status === 200) {
          action = pollAction(body);
          // A conflicting wait cannot authorize a new analysis. Recheck this ID when due.
          if (action.kind === "failed" && action.failure.code === "counting" && waitUntil > Date.now()) action = RETRY;
        }
      }
    } catch {
      // A transport failure or invalid JSON leaves the last confirmed step in place.
    }
    finish(Date.now() >= deadline ? RETRY : action);
  }

  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  wake();
  return dispose;
}
