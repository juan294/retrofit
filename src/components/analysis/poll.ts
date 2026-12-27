import { CHECK_DEFINITIONS } from "@/lib/score/definitions";
import type { StatusBody } from "@/lib/api/status";
import type { VisitorFailure } from "@/lib/analysis/record";
import type { ReportView } from "./ScoreReport";
import { countingDelayMs } from "./request";

/** Polling interval after `elapsedMs`: every 1 s for 10 s, then every 2 s until 30 s, then every 5 s. */
export function pollDelay(elapsedMs: number): number {
  if (elapsedMs < 10_000) return 1000;
  if (elapsedMs < 30_000) return 2000;
  return 5000;
}

export type PollAction =
  | { kind: "progress"; status: StatusBody }
  | { kind: "ready"; report: ReportView & { bundleReady: boolean } }
  | { kind: "failed"; failure: VisitorFailure }
  | { kind: "retry" };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isUtcTime(value: unknown): value is string {
  if (!text(value) || !Number.isFinite(Date.parse(value))) return false;
  return new Date(value).toISOString() === value.replace(/(T\d\d:\d\d:\d\d)Z$/, "$1.000Z");
}

/** v1 and v2 have the same ordered IDs, weights and formula. Legacy summaries can omit counters. */
export function isReportView(value: unknown): value is ReportView {
  if (!record(value) || value.error !== undefined || (value.status !== undefined && value.status !== "ready")) return false;
  const { host, score, scoreVersion, summary, webmcp, fetchedAt, checks } = value;
  if (!text(host) || !text(summary) || !text(webmcp) || !isUtcTime(fetchedAt)) return false;
  if (scoreVersion !== undefined && scoreVersion !== "score/v1" && scoreVersion !== "score/v2") return false;
  if (!Array.isArray(checks) || checks.length !== CHECK_DEFINITIONS.length) return false;

  let checked = 0, passed = 0, checkedWeight = 0, passedWeight = 0;
  for (const [index, expected] of CHECK_DEFINITIONS.entries()) {
    const check: unknown = checks[index];
    if (!record(check) || check.id !== expected.id || check.weight !== expected.weight || check.group !== expected.group
      || !text(check.rule) || typeof check.evidence !== "string") return false;
    if (check.result === "not-checked") continue;
    if (check.result !== "pass" && check.result !== "fail") return false;
    checked++;
    checkedWeight += expected.weight;
    if (check.result === "pass") {
      passed++;
      passedWeight += expected.weight;
    }
  }
  return (value.checked === undefined || value.checked === checked)
    && (value.passed === undefined || value.passed === passed)
    && (value.total === undefined || value.total === checks.length)
    && (score === null || (checked >= 3 && score === Math.floor(passedWeight * 100 / checkedWeight)));
}

function isFailure(value: unknown): value is VisitorFailure {
  if (!record(value) || !text(value.code) || !text(value.message)) return false;
  if (value.code === "counting") return countingDelayMs(value, "code") !== null;
  if (value.code === "home_unavailable" || value.code === "robots_unavailable") return isUtcTime(value.retryAt);
  return value.retryAt === undefined || isUtcTime(value.retryAt);
}

/** A read can advance the UI only when its result and status agree. */
export function pollAction(body: unknown): PollAction {
  const retry = { kind: "retry" } as const;
  if (!record(body) || body.error !== undefined || !text(body.step)) return retry;
  const { status, step, failure, scoreReady, report, bundleReady } = body;
  if (status === "crawling" ? ["ready", "failed", "expired", "queued"].includes(step) : step !== status) return retry;
  if (status === "ready") {
    if (failure !== undefined || scoreReady !== true || typeof bundleReady !== "boolean" || !isReportView(report)) return retry;
    return { kind: "ready", report: { ...report, bundleReady } };
  }
  if (scoreReady !== false || report != null || (bundleReady !== undefined && bundleReady !== false)) return retry;
  if (status === "failed" || status === "expired") {
    if (!isFailure(failure) || (status === "expired") !== (failure.code === "expired")) return retry;
    if (failure.code === "counting" && (report !== null || bundleReady !== false || Object.keys(body).length !== 6)) return retry;
    return { kind: "failed", failure };
  }
  if (failure === undefined && (status === "queued" || status === "crawling")) {
    return { kind: "progress", status: { status, step, scoreReady } };
  }
  return retry;
}
