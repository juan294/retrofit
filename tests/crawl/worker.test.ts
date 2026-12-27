import { startOrJoinCrawl } from "../helpers/queued-job";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "@/lib/config";
import { destAliasKey, getJob, resolveJob, type JobDeps } from "@/lib/crawl/jobs";
import { runCrawl as runClaimedCrawl, type WorkerDeps } from "@/lib/crawl/worker";
import { createFetchContext } from "@/lib/fetch/context";
import type { FetchContext } from "@/lib/fetch/http";
import { createMemoryBacking, createMemoryStore } from "@/lib/store/memory";
import type { Snapshot } from "@/lib/snapshot/types";
import { bakery, blocked, convergeTo, redirectWww } from "../fixtures/sites";
import { FAST_TOLERANCE_MS, storeDump } from "../helpers/server-deps";
import { serveSites } from "../helpers/sites";

const config = loadConfig({ SESSION_SECRET: "x".repeat(32), RETROFIT_TEST_FIXTURES: "1" });
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

function instance(backing: ReturnType<typeof createMemoryBacking>, clock: () => number): WorkerDeps {
  const store = createMemoryStore({ backing, clock });
  return { store, config, clock, fetch: createFetchContext({ config, store, clock, minIntervalMs: 1, lateStartToleranceMs: FAST_TOLERANCE_MS }) };
}

async function runCrawl(jobId: string, deps: WorkerDeps) {
  const claim = await deps.store.claimCrawl([`slot:${jobId}`], 60);
  if (claim?.itemId !== jobId) throw new Error("Missing test reservation");
  return runClaimedCrawl(claim, deps.clock() + 30_000, deps);
}

describe("runCrawl", () => {
  it.each([
    { status: 503, body: "", code: "home_unavailable" },
    { status: 429, body: "<main>Outage marker</main>", code: "home_unavailable" },
    { status: 404, body: "<main>Outage marker</main>", code: "home_address" },
    { status: 302, body: "<main>Outage marker</main>", code: "home_address" },
  ])("fails on a final $status before claiming the destination or scoring", async ({ status, body, code }) => {
    const server = await serveSites((origin) => ({
      "start.fixture.test": { ...bakery, "/": { status: 302, headers: { location: origin("dest.fixture.test"), "retry-after": "70", "set-cookie": "sid=private" } } },
      "dest.fixture.test": { ...bakery, "/": { status, headers: { "content-type": "text/html", "retry-after": "10", "x-secret": "marker-header" }, body } },
    }));
    close = () => server.close();
    const backing = createMemoryBacking();
    let now = Date.parse("2026-11-15T10:00:00Z");
    const clock = () => now;
    const store = createMemoryStore({ clock, backing });
    const fetch = createFetchContext({ config, store, clock, sleep: async (ms) => void (now += ms) });
    const deps = { config, store, clock, fetch };
    const { jobId } = await startOrJoinCrawl(deps, server.origin("start.fixture.test"));
    let scores = 0;
    expect(await runCrawl(jobId, { ...deps, score: () => ++scores })).toBe("failed");
    const job = await getJob(store, jobId);
    const retry = code === "home_unavailable" ? { retryAt: "2026-11-15T10:00:12.500Z" } : {};
    expect(job?.failure).toStrictEqual({ code, message: expect.any(String), ...retry });
    expect(job?.status).toBe("failed");
    expect(job?.destinationHost).toBeUndefined();
    expect(await store.get(destAliasKey(new URL(server.origin("dest.fixture.test")).host))).toBeNull();
    expect(job?.snapshot).toBeUndefined();
    expect(job?.score).toBeUndefined();
    expect(scores).toBe(0);
    expect(storeDump(backing)).not.toMatch(/Outage marker|marker-header|sid=private|retry-after/i);
    expect(server.requests.map((r) => r.host + r.path)).toEqual(["start.fixture.test/robots.txt", "start.fixture.test/", "dest.fixture.test/robots.txt", "dest.fixture.test/"]);
    for (const r of server.requests) expect(r.headers.cookie).toBeUndefined();
  });

  it.each([{ location: "/", attempts: 6 }, { location: "http://[", attempts: 1 }])("classifies an unresolved redirect to $location without a retry time", async ({ location, attempts }) => {
    const server = await serveSites(() => ({ "loop.fixture.test": { ...bakery, "/": { status: 301, headers: { location } } } }));
    close = () => server.close();
    const w = instance(createMemoryBacking(), Date.now);
    const { jobId } = await startOrJoinCrawl(w, server.origin("loop.fixture.test"));
    expect(await runCrawl(jobId, w)).toBe("failed");
    expect((await getJob(w.store, jobId))?.failure).toStrictEqual({ code: "home_address", message: expect.any(String) });
    expect(server.requests.filter((r) => r.path === "/")).toHaveLength(attempts);
  });

  // Fails if the worker does not write the snapshot to the job.
  it("crawls a queued job to ready", async () => {
    const server = await serveSites(() => ({ "bakery.fixture.test": bakery }));
    close = () => server.close();
    const w = instance(createMemoryBacking(), Date.now);
    const { jobId } = await startOrJoinCrawl(w, server.origin("bakery.fixture.test"));
    expect(await runCrawl(jobId, w)).toBe("ready");
    const job = await getJob<Snapshot, unknown>(w.store, jobId);
    expect(job?.status).toBe("ready");
    expect(job?.snapshot?.pages.length).toBe(4);
    expect(job?.leaseExpiresAt).toBeUndefined();
  });

  // Fails if two input hosts that redirect to one destination each crawl it.
  it("makes converge-a and converge-b share one crawl of the destination", async () => {
    const server = await serveSites((o) => ({
      "dest.fixture.test": bakery,
      "converge-a.fixture.test": convergeTo(o("dest.fixture.test")),
      "converge-b.fixture.test": convergeTo(o("dest.fixture.test")),
    }));
    close = () => server.close();
    const backing = createMemoryBacking();
    const a = instance(backing, Date.now);
    const b = instance(backing, Date.now);
    const ja = await startOrJoinCrawl(a, server.origin("converge-a.fixture.test"));
    const jb = await startOrJoinCrawl(b, server.origin("converge-b.fixture.test"));
    const outcomes = (await Promise.all([runCrawl(ja.jobId, a), runCrawl(jb.jobId, b)])).sort();
    expect(outcomes).toEqual(["joined", "ready"]);
    const ra = await resolveJob<Snapshot, unknown>(a.store, ja.jobId);
    const rb = await resolveJob<Snapshot, unknown>(b.store, jb.jobId);
    expect(ra?.id).toBe(rb?.id);
    expect(ra?.status).toBe("ready");
    const menuFetches = server.requests.filter((r) => r.host === "dest.fixture.test" && r.path === "/menu");
    expect(menuFetches).toHaveLength(1);
  });

  // Fails if a home page that redirects to a sign-in path is requested, or the job does not fail with the
  // contract's crawl_error (the tool contract has no dedicated code for it).
  it("fails with crawl_error, without contacting it, when the home page redirects to a private path", async () => {
    const server = await serveSites(() => ({ "gated.fixture.test": { ...bakery, "/": { status: 302, headers: { location: "/login" } } } }));
    close = () => server.close();
    const w = instance(createMemoryBacking(), Date.now);
    const { jobId } = await startOrJoinCrawl(w, server.origin("gated.fixture.test"));
    expect(await runCrawl(jobId, w)).toBe("failed");
    expect((await getJob(w.store, jobId))?.failure?.code).toBe("crawl_error");
    expect(server.requests.map((r) => r.path)).toEqual(["/robots.txt", "/"]);
  });

  // Fails if a robots refusal on the redirect target is not recorded as robots_blocked.
  it("fails with robots_blocked when the redirect target disallows RetrofitBot", async () => {
    const server = await serveSites((o) => ({ "www.fixture.test": redirectWww(o("apex.fixture.test")), "apex.fixture.test": blocked }));
    close = () => server.close();
    const w = instance(createMemoryBacking(), Date.now);
    const { jobId } = await startOrJoinCrawl(w, server.origin("www.fixture.test"));
    expect(await runCrawl(jobId, w)).toBe("failed");
    expect((await getJob(w.store, jobId))?.failure?.code).toBe("robots_blocked");
    expect(server.requests.filter((r) => r.host === "apex.fixture.test").map((r) => r.path)).toEqual(["/robots.txt"]);
  });

  // Fails if a worker whose lease expired can still write (the fence).
  it("writes nothing after its lease expires and another worker takes over", async () => {
    const server = await serveSites(() => ({ "bakery.fixture.test": bakery }));
    close = () => server.close();
    // Real time plus a jump, so pacing sleeps still end.
    let offset = 0;
    const clock = () => Date.now() + offset;
    const backing = createMemoryBacking();
    const a = instance(backing, clock);
    const b = instance(backing, clock);
    const { jobId } = await startOrJoinCrawl(a, server.origin("bakery.fixture.test"));
    let takenOver = false;
    const slowFetch: FetchContext = {
      ...a.fetch,
      pace: async (host, delay) => {
        await a.fetch.pace(host, delay);
        if (!takenOver && host.startsWith("bakery.fixture.test") && (await getJob(a.store, jobId))?.step?.startsWith("probe ")) {
          takenOver = true;
          offset += (config.crawlLeaseTtlS + 1) * 1000;
          // Another instance acquires the expired lease, as a retry would.
          expect(await b.store.acquireLease(`crawl-lease:${jobId}`, config.crawlLeaseTtlS)).not.toBeNull();
        }
      },
    };
    const outcome = await runCrawl(jobId, { ...a, fetch: slowFetch } satisfies WorkerDeps);
    expect(takenOver).toBe(true);
    expect(outcome).toBe("lease-lost");
    expect((await getJob(a.store, jobId))?.status).toBe("crawling");
  });

  // Fails if a second worker can run the same job while the first holds its lease,
  // or if a busy worker skips onFinish (Phase 3 frees its capacity slot there).
  it("returns busy when the lease is held and still runs onFinish", async () => {
    const w = instance(createMemoryBacking(), Date.now);
    const { jobId } = await startOrJoinCrawl(w as JobDeps & WorkerDeps, "https://bakery.example");
    const claim = await w.store.claimCrawl(["slot"], 60);
    await w.store.acquireLease(`crawl-lease:${jobId}`, 60);
    let finished = 0;
    expect(await runClaimedCrawl(claim!, w.clock() + 30_000, { ...w, onFinish: async () => void finished++ })).toBe("busy");
    expect(finished).toBe(1);
  });
});
