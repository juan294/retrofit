import { describe, expect, it, vi } from "vitest";
import { COUNTING_ATTEMPTS, requestAnalysis } from "@/components/analysis/request";
import { visitorTexts } from "@/lib/analysis/texts";

const COUNTING = { error: "counting", message: visitorTexts.counting, retryAfterSeconds: 2 };

/** A fetch that answers each POST /api/analyze with the next scripted response and records the calls. */
function scripted(answers: { status: number; body: unknown }[]) {
  const calls: { url: string; body: unknown }[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body)) });
    const next = answers.shift();
    if (!next) throw new Error("no scripted answer left");
    return new Response(JSON.stringify(next.body), { status: next.status, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("requestAnalysis (validation V04)", () => {
  // Fails if a 503 counting answer becomes a failure screen at once, if the retry ignores the server's
  // retryAfterSeconds, or if the visitor is not told that Retrofit is trying again.
  it("tries again after retryAfterSeconds on 503 counting and returns the new analysis id", async () => {
    const { fetch, calls } = scripted([
      { status: 503, body: COUNTING },
      { status: 200, body: { id: "a".repeat(32) } },
    ]);
    const sleeps: number[] = [];
    const shown: string[] = [];
    const r = await requestAnalysis("https://pending.example.com", { fetch, sleep: async (ms) => void sleeps.push(ms), onRetry: (m) => void shown.push(m) });
    expect(r).toEqual({ ok: true, id: "a".repeat(32) });
    expect(sleeps).toEqual([2000]);
    expect(shown).toEqual([visitorTexts.countingRetry]);
    expect(calls).toEqual([
      { url: "/api/analyze", body: { url: "https://pending.example.com" } },
      { url: "/api/analyze", body: { url: "https://pending.example.com" } },
    ]);
  });

  // Fails if the automatic retry never ends (each attempt counts against the visitor's hourly limit), or if
  // the final answer is not the server's truthful counting text.
  it(`stops after ${COUNTING_ATTEMPTS} attempts and returns the counting failure`, async () => {
    const { fetch, calls } = scripted(Array.from({ length: COUNTING_ATTEMPTS }, () => ({ status: 503, body: COUNTING })));
    const r = await requestAnalysis("https://pending.example.com", { fetch, sleep: async () => {} });
    expect(r).toEqual({ ok: false, failure: { code: "counting", message: visitorTexts.counting } });
    expect(calls).toHaveLength(COUNTING_ATTEMPTS);
  });

  // Fails if the page's own attempt limit is ignored (a page that already made one attempt asks for fewer).
  it("honors a smaller attempt limit", async () => {
    const { fetch, calls } = scripted([
      { status: 503, body: COUNTING },
      { status: 503, body: COUNTING },
    ]);
    const r = await requestAnalysis("https://pending.example.com", { fetch, sleep: async () => {}, attempts: 2 });
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(2);
  });

  // Fails if another failure (a limit, a bad address) is retried automatically, or loses its retryAt.
  it("returns any other failure at once, with its retryAt", async () => {
    const daily = { error: "daily_limit", message: visitorTexts.dailyLimit, retryAt: "2026-11-16T00:00:00.000Z" };
    const { fetch, calls } = scripted([{ status: 429, body: daily }]);
    const r = await requestAnalysis("https://full.example.com", { fetch, sleep: async () => {} });
    expect(r).toEqual({ ok: false, failure: { code: "daily_limit", message: visitorTexts.dailyLimit, retryAt: "2026-11-16T00:00:00.000Z" } });
    expect(calls).toHaveLength(1);
  });

  // Fails if a network error or a body without text throws instead of giving the general visitor text.
  it("warns of an unconfirmed start when the request fails or the body is unreadable", async () => {
    const down = (async () => {
      throw new TypeError("network down");
    }) as typeof globalThis.fetch;
    expect(await requestAnalysis("https://a.example.com", { fetch: down })).toEqual({ ok: false, failure: { code: "unknown", message: expect.stringMatching(/could not confirm.*report/i) } });
    const garbled = (async () => new Response("not json", { status: 502 })) as typeof globalThis.fetch;
    expect(await requestAnalysis("https://a.example.com", { fetch: garbled })).toEqual({ ok: false, failure: { code: "unknown", message: expect.stringMatching(/could not confirm.*report/i) } });
  });

  // Review F4. Fails if an aborted start keeps retrying, or resolves with an id the page would navigate to.
  it("stops when its signal aborts during the retry wait, without a second request", async () => {
    const { fetch, calls } = scripted([
      { status: 503, body: COUNTING },
      { status: 200, body: { id: "b".repeat(32) } },
    ]);
    const controller = new AbortController();
    const r = await requestAnalysis("https://pending.example.com", { fetch, signal: controller.signal, sleep: async () => controller.abort() });
    expect(r).toEqual({ ok: false, failure: { code: "aborted", message: visitorTexts.unavailable } });
    expect(calls).toHaveLength(1);
  });

  // Review F4. Fails if the signal does not reach fetch, so leaving the page cannot cancel the request.
  it("passes its signal to fetch and reports an abort as aborted", async () => {
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    const fetch = (async (_url: string, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      controller.abort();
      throw new DOMException("aborted", "AbortError");
    }) as typeof globalThis.fetch;
    const r = await requestAnalysis("https://a.example.com", { fetch, signal: controller.signal });
    expect(seen?.aborted).toBe(true);
    expect(r).toEqual({ ok: false, failure: { code: "aborted", message: visitorTexts.unavailable } });
  });
});

it("never repeats a malformed or contradictory counting refusal", async () => {
  for (const body of [
    { error: "counting" },
    { ...COUNTING, message: "" },
    { ...COUNTING, id: "c".repeat(32) },
    { ...COUNTING, status: "ready" },
    { ...COUNTING, retryAt: "2026-12-27T14:00:00.000Z" },
    ...[undefined, null, 0, -2, "2", 1_000_000_000].map((retryAfterSeconds) => ({ ...COUNTING, retryAfterSeconds })),
  ]) {
    const { fetch, calls } = scripted([{ status: 503, body }]);
    const result = await requestAnalysis("https://pending.example.com", { fetch, sleep: async () => {} });
    expect(result.ok).toBe(false);
    expect(calls, JSON.stringify(body)).toHaveLength(1);
  }
});

it("caps a caller's attempts at three even when every refusal is valid", async () => {
  const { fetch, calls } = scripted(Array.from({ length: 5 }, () => ({ status: 503, body: COUNTING })));
  await requestAnalysis("https://pending.example.com", { fetch, attempts: 5, sleep: async () => {} });
  expect(calls).toHaveLength(3);
});

it("does not start again if Retry-After contradicts the counting delay", async () => {
  let calls = 0;
  const fetch = async () => {
    calls++;
    return Response.json(COUNTING, { status: 503, headers: { "Retry-After": "90" } });
  };
  await requestAnalysis("https://pending.example.com", { fetch, sleep: async () => {} });
  expect(calls).toBe(1);
});

it.each([[200, "../account"], [201, "c".repeat(32)], [200, ""]])("an ambiguous start at %s with id %s stays on the form", async (status, id) => {
  const { fetch, calls } = scripted([{ status: Number(status), body: { id } }]);
  expect(await requestAnalysis("https://a.example", { fetch })).toMatchObject({ ok: false, failure: { code: "unknown" } });
  expect(calls).toHaveLength(1);
});

it("a start has one 45-second budget through the last counting wait", async () => {
  vi.useFakeTimers();
  try {
    const { fetch, calls } = scripted(Array(3).fill({ status: 503, body: { ...COUNTING, retryAfterSeconds: 30 } }));
    const answer = requestAnalysis("https://a.example", { fetch });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(2);
    expect(await answer).toMatchObject({ ok: false });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the home page's explicit refusal and retry time without another start", async () => {
  const retryAt = "2026-12-27T00:01:00.000Z";
  const { fetch, calls } = scripted([{ status: 503, body: { error: "home_unavailable", message: visitorTexts.homeUnavailable, retryAt, retryAfterSeconds: 30 } }]);
  expect(await requestAnalysis("https://a.example", { fetch })).toEqual({ ok: false, failure: { code: "home_unavailable", message: visitorTexts.homeUnavailable, retryAt } });
  expect(calls).toHaveLength(1);
});
