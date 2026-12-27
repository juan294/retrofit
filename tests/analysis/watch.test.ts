import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchAnalysis, type WatchUpdate } from "@/components/analysis/watch";
import legacy from "../fixtures/reports/shop-score-v1.json";

const id = "a".repeat(32);
const start = Date.parse("2026-12-26T14:00:00Z");
const progress = { status: "crawling", step: "page 8", scoreReady: false };
const ready = { status: "ready", step: "ready", scoreReady: true, report: legacy, bundleReady: false };
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const send = vi.fn<typeof fetch>();
const tab = Object.assign(new EventTarget(), { visibilityState: "visible" });
const browser = new EventTarget();
let dispose: () => void;

function watch() {
  const events: WatchUpdate[] = [];
  dispose = watchAnalysis(id, (event) => events.push(event));
  return events;
}

function wake() {
  tab.dispatchEvent(new Event("visibilitychange"));
  browser.dispatchEvent(new Event("online"));
  tab.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers({ now: start });
  tab.visibilityState = "visible";
  vi.stubGlobal("document", tab);
  vi.stubGlobal("window", browser);
  vi.stubGlobal("fetch", send.mockReset());
});

afterEach(() => {
  dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps the last step across a parsed 503 and malformed JSON and reads the result only once", async () => {
  send.mockResolvedValueOnce(Response.json(progress))
    .mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 503 }))
    .mockResolvedValueOnce(new Response("bad json"))
    .mockResolvedValueOnce(Response.json(ready));
  const events = watch();
  await advance(3999);
  expect(events).toEqual([{ kind: "progress", status: progress }]);
  await advance(1);
  wake();
  await advance(60_000);
  expect(events).toHaveLength(2);
  expect(events[1]).toEqual({ kind: "ready", report: { ...legacy, bundleReady: false } });
  expect(send).toHaveBeenCalledTimes(4);
  for (const [url, options] of send.mock.calls) {
    expect(url).toBe(`/api/analyze/${id}?include=result`);
    expect(options).toMatchObject({ cache: "no-store", credentials: "same-origin" });
    expect(options?.method ?? "GET").toBe("GET");
  }
});

it("aborts a stalled body, ignores a late report, and never starts twice on wake", async () => {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const pending = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
  send.mockResolvedValueOnce(new Response(pending)).mockResolvedValueOnce(new Response("missing", { status: 404 }));
  const events = watch();
  await advance(9999);
  wake();
  expect(send).toHaveBeenCalledTimes(1);
  const signal = send.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  await advance(1);
  expect(signal?.aborted).toBe(true);
  tab.visibilityState = "hidden";
  await advance(2000);
  expect(send).toHaveBeenCalledTimes(1);
  tab.visibilityState = "visible";
  wake();
  await advance(0);
  stream.enqueue(new TextEncoder().encode(JSON.stringify(ready)));
  stream.close();
  await advance(35_000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(events).toMatchObject([{ kind: "failed", failure: { code: "not_found" } }]);
});

it("resets the error budget on confirmed progress and then pauses after five retries", async () => {
  const times: number[] = [];
  send.mockImplementation(async () => {
    times.push(Date.now() - start);
    if (times.length === 3) return Response.json(progress);
    throw new TypeError("offline");
  });
  const events = watch();
  await advance(40_000);
  wake();
  expect(times).toEqual([0, 1000, 3000, 4000, 5000, 7000, 12000, 17000, 22000]);
  expect(events).toEqual([{ kind: "progress", status: progress }, { kind: "paused" }]);
});

it("clamps even a stalled final read to 30 seconds from the first failure", async () => {
  send.mockRejectedValueOnce(new TypeError("offline")).mockImplementation(() => new Promise<Response>(() => {}));
  const events = watch();
  await advance(29_999);
  expect(events).toEqual([]);
  expect(send).toHaveBeenCalledTimes(4);
  await advance(1);
  expect(send.mock.calls[3]?.[1]?.signal?.aborted).toBe(true);
  expect(events).toEqual([{ kind: "paused" }]);
});

it("does not bypass a retry deadline while hidden or restart after the budget expires", async () => {
  send.mockRejectedValue(new TypeError("offline"));
  const events = watch();
  await advance(0);
  tab.visibilityState = "hidden";
  wake();
  await advance(30_001);
  tab.visibilityState = "visible";
  wake();
  expect(send).toHaveBeenCalledTimes(1);
  expect(events).toEqual([{ kind: "paused" }]);
});

it("honors a 1.6 second wait even when several wake events arrive early", async () => {
  send.mockResolvedValueOnce(Response.json({ retryAt: new Date(start + 1600).toISOString() }, { status: 408 }))
    .mockResolvedValueOnce(Response.json(ready));
  const events = watch();
  await advance(1599);
  wake();
  expect(send).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(send).toHaveBeenCalledTimes(2);
  expect(events[0]?.kind).toBe("ready");
});

it("retains the latest server wait for Resume, including a wait beyond a browser timer", async () => {
  const retryAt = new Date(start + 3_000_000_000).toISOString();
  send.mockResolvedValueOnce(Response.json({ retryAt, retryAfterSeconds: 30 }, { status: 429, headers: { "Retry-After": "45" } }));
  const events = watch();
  await advance(30_000);
  wake();
  expect(send).toHaveBeenCalledTimes(1);
  expect(events).toEqual([{ kind: "paused", retryAt }]);
});

it("honors Retry-After even when the response body stalls", async () => {
  const retryAt = new Date(start + 120_000);
  send.mockResolvedValueOnce(new Response(new ReadableStream(), { status: 429, headers: { "Retry-After": retryAt.toUTCString() } }));
  const events = watch();
  await advance(30_000);
  expect(send).toHaveBeenCalledTimes(1);
  expect(events).toEqual([{ kind: "paused", retryAt: retryAt.toISOString() }]);
});

it("disposes the only request, timer and wake listeners before a late success", async () => {
  const delayed = Promise.withResolvers<Response>();
  send.mockReturnValueOnce(delayed.promise);
  const events = watch();
  dispose();
  expect(send.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  delayed.resolve(Response.json(ready));
  wake();
  await advance(35_000);
  expect(events).toEqual([]);
  expect(send).toHaveBeenCalledTimes(1);
});

it("does not turn a malformed deadline or contradictory progress into an endless wait", async () => {
  send.mockResolvedValueOnce(Response.json({ retryAt: "9999" }, { status: 503 }))
    .mockImplementation(async () => Response.json({ ...progress, status: "queued", step: "ready" }));
  const events = watch();
  await advance(30_000);
  expect(events).toEqual([{ kind: "paused" }]);
  expect(send).toHaveBeenCalledTimes(6);
});

it.each([progress, {
  status: "failed", step: "failed", scoreReady: false, report: null, bundleReady: false,
  failure: { code: "counting", message: "Later", retryAfterSeconds: 2 },
}])("preserves a longer wait on a 200 $status", async (body) => {
  send.mockResolvedValueOnce(Response.json(body, { headers: { "Retry-After": "90" } }));
  const events = watch();
  await advance(95_000);
  expect(events.at(-1)).toEqual({ kind: "paused", retryAt: new Date(start + 90_000).toISOString() });
  expect(send).toHaveBeenCalledTimes(1);
});
