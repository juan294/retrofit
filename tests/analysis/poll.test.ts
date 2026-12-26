import { describe, expect, it } from "vitest";
import { pollAction, pollDelay } from "@/components/analysis/poll";
import legacy from "../fixtures/reports/shop-score-v1.json";

describe("pollDelay", () => {
  // Fails if the backoff schedule in phase-3.md changes.
  it.each([
    [0, 1000],
    [9_999, 1000],
    [10_000, 2000],
    [29_999, 2000],
    [30_000, 5000],
    [600_000, 5000],
  ])("at %i ms waits %i ms", (elapsed, delay) => {
    expect(pollDelay(elapsed)).toBe(delay);
  });

  const ready = { status: "ready", step: "ready", scoreReady: true, report: legacy, bundleReady: false };

  it("stops on failed and expired only, and reads the result once the score is ready", () => {
    for (const status of ["failed", "expired"]) {
      const failure = { code: status === "expired" ? "expired" : "robots_blocked", message: "Stopped" };
      expect(pollAction({ status, step: status, scoreReady: false, failure })).toEqual({ kind: "failed", failure });
    }
    expect(pollAction(ready)).toEqual({ kind: "ready", report: { ...legacy, bundleReady: false } });
    for (const status of ["queued", "crawling"]) {
      const body = { status, step: status, scoreReady: false };
      expect(pollAction(body)).toEqual({ kind: "progress", status: body });
    }
  });

  it("keeps polling when the status is ready but the score is not", () => {
    expect(pollAction({ ...ready, scoreReady: false })).toEqual({ kind: "retry" });
  });

  it("accepts a legacy report without a version and a real null score", () => {
    for (const scoreVersion of ["score/v2", undefined]) {
      const report = { ...legacy, scoreVersion, score: null };
      expect(pollAction({ ...ready, report })).toEqual({ kind: "ready", report: { ...report, bundleReady: false } });
    }
  });

  it("treats a readable but incomplete result as a failed read", () => {
    expect(pollAction({ status: "ready", step: "ready", scoreReady: true, report: null, bundleReady: false })).toEqual({ kind: "retry" });
  });

  it("rejects malformed or contradictory progress, failures and reports", () => {
    for (const body of [
      { status: "crawling", step: "expired", scoreReady: false },
      { ...ready, step: "queued" },
      null, {}, { status: "crawling", step: null, scoreReady: false },
      { status: "failed", step: "failed", scoreReady: false, failure: { code: "counting" } },
      { ...ready, bundleReady: "yes" }, { ...ready, status: "queued" }, { ...ready, error: "unavailable" },
      ...[{}, { ...legacy, score: 150 }, { ...legacy, status: "failed" }, { ...legacy, checks: [null] }, { ...legacy, fetchedAt: "bad" },
        { ...legacy, checks: [{ ...legacy.checks[0], evidence: {} }] }].map((report) => ({ ...ready, report })),
    ]) expect(pollAction(body)).toEqual({ kind: "retry" });
  });

  it("requires all 16 checks, a possible score and consistent counters when present", () => {
    const { checks } = legacy;
    for (const change of [
      { checks: checks.slice(0, 15) },
      { checks: [checks[1], ...checks.slice(1)] },
      { score: 99 }, { checked: 1 }, { passed: 16 }, { total: 17 },
      { checks: [{ ...checks[0], evidence: {} }, ...checks.slice(1)] },
      { checks: [{ ...checks[0], weight: 2 }, ...checks.slice(1)] },
    ]) expect(pollAction({ ...ready, report: { ...legacy, ...change } })).toEqual({ kind: "retry" });
    const report = { ...legacy, passed: undefined, total: undefined, checked: undefined };
    expect(pollAction({ ...ready, report }).kind).toBe("ready");
  });

  it("requires a valid deadline for a stopped homepage or robots read", () => {
    const failed = { status: "failed", step: "failed", scoreReady: false, report: null, bundleReady: false };
    for (const code of ["home_unavailable", "robots_unavailable"]) {
      const failure = { code, message: "Unavailable", retryAt: "2026-12-26T14:00:01.600Z" };
      expect(pollAction({ ...failed, failure })).toEqual({ kind: "failed", failure });
      for (const retryAt of [undefined, "2026-02-31T14:00:01.600Z", "bad"]) {
        expect(pollAction({ ...failed, failure: { ...failure, retryAt } })).toEqual({ kind: "retry" });
      }
    }
  });

  it("requires a confirmed counting refusal and a bounded delay before any automatic start", () => {
    const failed = { status: "failed", step: "failed", scoreReady: false, report: null, bundleReady: false };
    const refusal = { code: "counting", message: "Please wait", retryAfterSeconds: 2 };
    expect(pollAction({ ...failed, failure: refusal })).toEqual({ kind: "failed", failure: refusal });
    for (const retryAfterSeconds of [undefined, 0, "2", 1_000_000_000]) {
      expect(pollAction({ ...failed, failure: { ...refusal, retryAfterSeconds } })).toEqual({ kind: "retry" });
    }
    expect(pollAction({ ...failed, status: "expired", failure: refusal })).toEqual({ kind: "retry" });
    expect(pollAction({ ...failed, step: "ready", failure: refusal })).toEqual({ kind: "retry" });
    expect(pollAction({ ...failed, failure: { ...refusal, id: "c".repeat(32) } })).toEqual({ kind: "retry" });
    expect(pollAction({ ...failed, failure: refusal, bundleReady: undefined })).toEqual({ kind: "retry" });
    expect(pollAction({ ...ready, failure: refusal })).toEqual({ kind: "retry" });
  });
});
