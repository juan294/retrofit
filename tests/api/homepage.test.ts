import { startCrawlJob } from "@/lib/analysis/capacity";
import { expect, it } from "vitest";
import { readAnalysisView } from "@/lib/analysis/record";
import { handleAnalyze } from "@/lib/api/analyze";
import { handleScore } from "@/lib/api/score";
import { claimDestination, destAliasKey, jobKey, originAliasKey } from "@/lib/crawl/jobs";
import { SCORE_VERSION } from "@/lib/score/definitions";
import type { Snapshot } from "@/lib/snapshot/types";
import { bakery } from "../fixtures/sites";
import { analyzeRequest, fakeClock, scoreRequest, storeAnalysis, testDeps } from "../helpers/server-deps";
import { serveSites } from "../helpers/sites";

it("never scores an unavailable homepage, respects the current wait and admits one recovered crawl", async () => {
  let down = true;
  const fc = fakeClock();
  const fail = { status: 503, body: "temporary error document", headers: { "content-type": "text/html", "retry-after": "10" } };
  const server = await serveSites(() => ({
    "bakery.fixture.test": bakery,
    "empty.fixture.test": { ...bakery, "/": { ...fail, body: "" } },
    "limited.fixture.test": { ...bakery, "/": { ...fail, status: 429 } },
    "missing.fixture.test": { ...bakery, "/": { ...fail, status: 404 } },
    "menu.fixture.test": { ...bakery, "/menu": fail },
    "manifest.fixture.test": { ...bakery, "/agent-manifest.json": fail },
    "robots.fixture.test": { ...bakery, "/robots.txt": fail },
  }), { extraRoutes: { "bakery.fixture.test": { "/": (_, res) => {
    const page = down ? fail : bakery["/"]!;
    res.writeHead(page.status ?? 200, page.headers);
    res.end(page.body);
  } } } });
  try {
    const d = testDeps({ clock: fc.clock, sleep: async () => void await new Promise((resolve) => setTimeout(resolve, 5)), env: { SCORE_WAIT_MS: "10000" } });
    const read = async (name: string) => {
      const url = server.origin(name + ".fixture.test");
      const res = await handleScore(scoreRequest("?url=" + encodeURIComponent(url)), d);
      await d.settle();
      return { status: res.status, retry: res.headers.get("retry-after"), json: await res.json() };
    };
    const refusal = await read("bakery");
    expect(refusal).toMatchObject({ status: 503, retry: "10", json: { error: "unavailable", retryAfterSeconds: 10 } });
    const until = Date.parse(refusal.json.retryAt);
    expect(until).toBe(fc.now() + 10000);
    const before = server.requests.length;
    down = false;
    fc.set(until - 1000);
    expect(await read("bakery")).toMatchObject({ status: 503, retry: "1", json: { retryAt: refusal.json.retryAt, retryAfterSeconds: 1 } });
    expect(server.requests).toHaveLength(before);
    fc.set(until);
    const recovered = await Promise.all([read("bakery"), read("bakery")]);
    for (const result of recovered) expect(result).toMatchObject({ status: 200, json: { score: 62 } });
    expect(server.requests.filter(r => r.path === "/")).toHaveLength(2);
    for (const name of ["empty", "limited"]) expect(await read(name)).toMatchObject({ status: 503, retry: "10" });
    expect(await read("missing")).toMatchObject({ status: 502, retry: null, json: { error: "crawl_error" } });
    expect(await read("menu")).toMatchObject({ status: 200, json: { score: 56 } });
    expect(await read("manifest")).toMatchObject({ status: 200, json: { score: 62 } });
    expect(await read("robots")).toMatchObject({ status: 503, json: { error: "robots_unavailable" } });
    expect(d.errors).toEqual([]);
  } finally { await server.close(); }
});

it.each(["invalid", "throw"])("a failed clock refuses both starts without dispatch (%s)", async (fault) => {
  const d = testDeps({ clock: () => {
    if (fault === "throw") throw new Error("clock stopped");
    return NaN;
  } });
  const url = "https://legacy.example.com";
  for (const response of [await handleScore(scoreRequest("?url=" + url), d), await handleAnalyze(analyzeRequest({ url }), d)]) {
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "unavailable" });
    expect(response.headers.get("retry-after")).not.toBe("NaN");
  }
  await d.settle();
  expect(d.backing.values.size + d.backing.windows.size + d.errors.length).toBe(0);
});

it("a malformed wait cannot start another scan or expose an invalid deadline", async () => {
  const d = testDeps();
  const inputOrigin = "https://legacy.example.com";
  const jobId = "bad";
  const failure = { code: "home_unavailable", retryAt: "2030" };
  await d.store.set(originAliasKey(inputOrigin), { version: 1, jobId }, 3600);
  await d.store.set(jobKey(jobId), { version: 1, id: jobId, inputOrigin, status: "failed", failure }, 3600);
  const a = await storeAnalysis(d, { inputOrigin, jobId });
  const reply = await handleScore(scoreRequest("?url=" + inputOrigin), d);
  expect(reply.status).toBe(503);
  expect(await reply.json()).not.toHaveProperty("retryAt");
  expect((await readAnalysisView(d, a)).failure).toEqual({ code: "unavailable", message: "Retrofit is having trouble. Try again in a few minutes." });
  expect(await d.store.get(originAliasKey(inputOrigin))).toMatchObject({ jobId });
});

it.each([false, true])("rejects a failed final home before reusing a legacy job or copied report, joined %s", async (joined) => {
  const fc = fakeClock();
  const d = testDeps({ clock: fc.clock });
  const inputOrigin = "https://legacy.example.com";
  const host = new URL(inputOrigin).host;
  const finalUrl = inputOrigin + "/";
  const snapshot = { finalUrl, pages: [{ url: finalUrl + "ok", status: 200 }, { url: finalUrl, status: 503 }] } as Snapshot;
  const job = { version: 1, id: "original", inputOrigin, status: "ready", snapshot, score: { scoreVersion: SCORE_VERSION }, updatedAt: d.clock() };
  const jobId = joined ? "via" : "original";
  await d.store.set(jobKey(job.id), job, 3600);
  if (joined) await d.store.set(jobKey("via"), { ...job, id: "via", status: "joined", joinedTo: job.id }, 3600);
  for (const key of [originAliasKey(inputOrigin), destAliasKey(host)]) await d.store.set(key, { version: 1, jobId }, 3600);
  const a = await storeAnalysis(d, { inputOrigin, jobId: job.id });
  const retryAt = new Date(d.clock() + 120000).toISOString();
  for (const analysis of [a, { ...a, snapshot, readyAt: d.clock() }]) {
    expect(await readAnalysisView(d, analysis)).toMatchObject({ status: "failed", failure: { code: "home_unavailable", retryAt } });
  }
  const missing = { ...snapshot, pages: snapshot.pages.map((p) => ({ ...p, status: 404 })) };
  expect(await readAnalysisView(d, { ...a, snapshot: missing })).toMatchObject({ status: "failed", failure: { code: "home_address" } });
  expect(await startCrawlJob(d, inputOrigin)).toMatchObject({ ok: false, code: "home_unavailable", retryAt: Date.parse(retryAt) });
  fc.advance(120000);
  expect(await readAnalysisView(d, { ...a, snapshot: { ...snapshot, finalUrl: finalUrl + "ok" } })).toMatchObject({ status: "ready" });
  expect(await readAnalysisView(d, { ...a, snapshot: { ...snapshot, pages: [] } })).toMatchObject({ status: "ready" });
  expect(await startCrawlJob(d, inputOrigin)).toMatchObject({ created: true });
  expect(await claimDestination(d, "fresh", host)).toBeNull();
});
