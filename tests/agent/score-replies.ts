import { CHECK_DEFINITIONS } from "@/lib/score/definitions";
import expected from "../fixtures/expected-scores.json";
import legacy from "../fixtures/reports/shop-score-v1.json";

export function report(overrides: Record<string, unknown> = {}) {
  if (overrides.scoreVersion === "score/v1") return { status: "ready", ...legacy, cachedUntil: "2026-11-21T08:00:00.000Z" };
  const bakery = expected.sites.bakery;
  const unread = overrides.score === null;
  return {
    status: "ready",
    scoreVersion: "score/v2",
    url: "http://bakery.example.com/",
    finalUrl: "http://bakery.example.com/",
    host: "bakery.example.com",
    fetchedAt: "2026-11-15T10:00:00.000Z",
    cachedUntil: "2026-11-16T10:00:00.000Z",
    score: bakery.score,
    checked: unread ? 2 : bakery.checked,
    total: 16,
    passed: unread ? 0 : bakery.passed,
    webmcp: "not checked",
    summary: "Agent-readiness score 62 of 100 (score/v2). 11 of 16 checked checks passed. All 16 checks were checked.",
    checks: CHECK_DEFINITIONS.map((c, i) => ({ ...c, result: unread && i >= 2 ? "not-checked" : bakery.checks[c.id], evidence: "Test response" })),
    ...overrides,
  };
}

export function json(status: number, body: unknown) {
  const headers = new Headers({ "content-type": "application/json" });
  if (body && typeof body === "object" && "retryAfterSeconds" in body) headers.set("retry-after", String(body.retryAfterSeconds));
  return new Response(JSON.stringify(body), { status, headers });
}
export const running = () => json(202, { status: "running", retryAfterSeconds: 20, message: "The score is still running. Call again in 20 seconds with the same URL." });
