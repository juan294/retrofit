import { handleAnalyze } from "@/lib/api/analyze";
import { handleScore } from "@/lib/api/score";
import { handleAnalysisStatus } from "@/lib/api/status";
import { billingDeps } from "../billing/setup";
import { expect, it } from "vitest";
import { CRAWL_QUEUE, dispatchQueued, slotKey, startCrawlJob } from "@/lib/analysis/capacity";
import { getJob, jobKey, leaseKey, originAliasKey } from "@/lib/crawl/jobs";
import { countOnce, COUNT_PENDING_TTL_S } from "@/lib/fetch/limits";
import { countReads } from "@/lib/store/counting";
import type { Store } from "@/lib/store/types";
import { bakery } from "../fixtures/sites";
import { analyzeRequest, cookieFrom, fakeClock, holdAllSlots, scoreRequest, serveGatedSites, statusRequest, testDeps, waitFor } from "../helpers/server-deps";

const origin = "https://one.example.com";
const day = "crawl-origins:2026-11-15";

/** Fault before the database starts or after it commits. Support the old split writes for the reproduction. */
function interrupt(store: Store, operations: string[], committed = true) {
  let faults = 0;
  const wrapped = new Proxy(store, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function" || !operations.includes(String(prop))) return value;
      return async (...args: unknown[]) => {
        if (faults) return value.apply(target, args);
        faults++;
        if (committed) await value.apply(target, args);
        throw new Error("interrupted");
      };
    },
  });
  return { store: wrapped, faults: () => faults };
}

it("one fresh origin costs one operation, including the marker", async () => {
  const meter = countReads(testDeps().store);
  expect(await countOnce(meter.store, "m", "c", 3600, 1)).toBe("admitted");
  expect(meter.operations()).toBe(1);
});

it("a lost increment reply does not turn a counted origin into a denial after the old pending TTL", async () => {
  const fc = fakeClock();
  const d = testDeps({ clock: fc.clock });
  const loss = interrupt(d.store, ["incrementWindow", "countOnce"]);
  const first = await countOnce(loss.store, "m", "c", 3600, 1).catch(() => "unavailable");
  expect(loss.faults()).toBe(1);
  fc.advance(COUNT_PENDING_TTL_S * 1000 + 1);
  expect(await countOnce(d.store, "m", "c", 3600, 1)).toBe("admitted");
  expect(d.backing.windows.get("c")?.count).toBe(1);
  expect(first).toBe("admitted");
  expect(await countOnce(d.store, "other", "c", 3600, 1)).toBe("refused");
  expect(d.backing.windows.get("c")?.count).toBe(2);
  expect(await d.store.get("other")).toBeNull();
});

it("a failed admission publishes neither an alias nor an invisible job, even at the last available place", async () => {
  const d = testDeps({ clock: fakeClock().clock, env: { CRAWL_MAX_HOSTS_PER_DAY: "1" } });
  const loss = interrupt(d.store, ["enqueue", "admitCrawl"], false);
  await expect(startCrawlJob({ ...d, store: loss.store }, origin)).rejects.toThrow("interrupted");
  expect(loss.faults()).toBe(1);
  expect(await d.store.get(originAliasKey(origin))).toBeNull();
  expect(d.backing.values.size).toBe(0);
  expect(d.backing.windows.size).toBe(0);
  expect(d.backing.queues.size).toBe(0);
  expect(await startCrawlJob(d, origin)).toMatchObject({ ok: true, created: true });
});

it("a lost committed admission joins only the original candidate and leaves one count and queue row", async () => {
  const d = testDeps({ clock: fakeClock().clock });
  const loss = interrupt(d.store, ["enqueue", "admitCrawl"]);
  const started = await startCrawlJob({ ...d, store: loss.store }, origin);
  expect(loss.faults()).toBe(1);
  expect(started.ok).toBe(true);
  if (!started.ok) return;
  expect(await startCrawlJob(d, origin)).toEqual({ ok: true, job: started.job, created: false });
  expect(d.backing.windows.get(day)?.count).toBe(1);
  expect(d.backing.queues.get(CRAWL_QUEUE)?.map(item => item.itemId)).toEqual([started.job.id]);
});

it.each(["claim", "start"])("a lost %s reply permits exactly one live worker", async stage => {
  const server = await serveGatedSites({ "bakery.fixture.test": bakery }, []);
  try {
    const fc = fakeClock();
    const d = testDeps({ clock: fc.clock, env: { CRAWL_MAX_CONCURRENT: "1" } });
    const url = server.origin("bakery.fixture.test");
    const started = await startCrawlJob(d, url);
    if (!started.ok) throw new Error("no job");
    const jobId = started.job.id;
    const loss = interrupt(d.store, stage === "claim" ? ["claimWithLease", "claimCrawl"] : ["startCrawl", "compareAndSet"]);
    const dispatch = (store: Store) => dispatchQueued({ ...d, store }, { startedAt: fc.now() });
    if (stage === "claim") {
      const expiry = d.backing.queues.get(CRAWL_QUEUE)![0]!.expiresAt;
      await expect(dispatch(loss.store)).rejects.toThrow("interrupted");
      expect(d.backing.queues.get(CRAWL_QUEUE)?.[0]).toMatchObject({ itemId: jobId, expiresAt: expiry });
      expect(await getJob(d.store, jobId)).toMatchObject({ status: "queued" });
      expect(await dispatch(d.store)).toBe(0);
      expect(server.requests).toHaveLength(0);
      fc.advance(d.config.crawlLeaseTtlS * 1000 + 1);
    }
    expect(await dispatch(stage === "claim" ? d.store : loss.store)).toBe(1);
    await d.settle();
    expect(loss.faults()).toBe(1);
    expect(d.errors).toEqual([]);
    expect(server.requests.filter(r => r.path === "/")).toHaveLength(1);
    expect(await d.store.get(jobKey(jobId))).toMatchObject({ status: "ready" });
    expect(d.backing.leases.has(slotKey(0))).toBe(false);
    expect(d.backing.leases.has(leaseKey(jobId))).toBe(false);
    expect(await d.store.claimNext(CRAWL_QUEUE)).toBeNull();
  } finally {
    await server.close();
  }
});

it("does not claim success when another alias replaces a lost admission", async () => {
  const d = testDeps({ clock: fakeClock().clock });
  const store: Store = {
    ...d.store,
    async admitCrawl(input) {
      await d.store.admitCrawl(input);
      await d.store.set(originAliasKey(origin), { jobId: "other", version: 2 }, 600);
      throw new Error("unconfirmed");
    },
  };
  await expect(startCrawlJob({ ...d, store }, origin)).rejects.toThrow("unconfirmed");
  expect(d.backing.queues.get(CRAWL_QUEUE)).toHaveLength(1);
  expect(d.backing.windows.get(day)?.count).toBe(1);
});

it.each(["claim", "start", "proof"])("no site contact after a delayed %s exceeds invocation time", async stage => {
  const fc = fakeClock();
  const d = testDeps({ clock: fc.clock, env: { CRAWL_MAX_CONCURRENT: "1" } });
  const server = await serveGatedSites({ "bakery.fixture.test": bakery }, []);
  try {
    const started = await startCrawlJob(d, server.origin("bakery.fixture.test"));
    if (!started.ok) throw new Error("Missing admission");
    const store: Store = {
      ...d.store,
      async claimCrawl(...args) {
        const claim = await d.store.claimCrawl(...args);
        if (claim && stage === "claim") fc.advance(5001);
        return claim;
      },
      async startCrawl(input, verify) {
        const job = await d.store.startCrawl(input, verify);
        if (stage === "proof" && !verify) throw new Error("interrupted");
        fc.advance(5001);
        return job;
      },
    };
    expect(await dispatchQueued({ ...d, store }, { startedAt: fc.now() })).toBe(stage === "claim" ? 0 : 1);
    await d.settle();
    expect(d.errors).toEqual([]);
    expect(server.requests).toHaveLength(0);
    expect(d.backing.leases.has(slotKey(0))).toBe(false);
    expect((await getJob(d.store, started.job.id))?.status).toBe(stage === "claim" ? "queued" : "crawling");
    expect(d.backing.queues.get(CRAWL_QUEUE) ?? []).toHaveLength(stage === "claim" ? 1 : 0);
  } finally {
    await server.close();
  }
});

it.each(["analysis", "score"])("losing the second claim preserves the confirmed %s and charge", async route => {
  const { d } = billingDeps(0, { env: { CRAWL_MAX_CONCURRENT: "1", SCORE_WAIT_MS: "500" } });
  let lost = 0;
  const claim = d.store.claimCrawl;
  d.store.claimCrawl = async (...args) => {
    const row = await claim(...args);
    if (row && ++lost === 1) throw new Error("claim reply lost");
    return row;
  };
  const response = route === "analysis"
    ? await handleAnalyze(analyzeRequest({ url: origin }), d)
    : await handleScore(scoreRequest(`?url=${encodeURIComponent(origin)}`), d);
  await d.settle();
  expect(lost).toBe(1);
  expect(d.backing.queues.get(CRAWL_QUEUE)).toHaveLength(1);
  expect(response.status).toBe(route === "analysis" ? 200 : 202);
  if (route === "analysis") {
    const charges = [...d.backing.windows].filter(([key]) => key.startsWith("free-analyses:"));
    expect(charges.map(([, v]) => v.count)).toEqual([1, 1]);
    const { id } = await response.json();
    const status = await handleAnalysisStatus(statusRequest(id, { cookie: cookieFrom(response) }), d, id);
    expect(status.status).toBe(200);
    await d.settle();
  } else {
    expect(response.headers.get("retry-after")).toBe("20");
  }
});

it("an authorized status lookup cannot reset the worker start budget", async () => {
  const fc = fakeClock();
  const d = testDeps({ clock: fc.clock, env: { CRAWL_MAX_CONCURRENT: "1" } });
  const slots = await holdAllSlots(d);
  const response = await handleAnalyze(analyzeRequest({ url: origin }), d);
  const { id } = await response.json();
  await d.settle();
  await d.store.releaseLease(slotKey(0), slots[0]!);
  const get = d.store.get;
  d.store.get = async <T>(key: string) => {
    if (key.startsWith("analysis:")) fc.advance(6000);
    return get<T>(key);
  };
  const status = await handleAnalysisStatus(statusRequest(id, { cookie: cookieFrom(response) }), d, id);
  await d.settle();
  expect(status.status).toBe(200);
  expect(d.backing.queues.get(CRAWL_QUEUE)).toHaveLength(1);
  expect(d.backing.leases.size).toBe(0);
});

it.each(["start", "proof"])("a slow %s answer must not let a second worker take a live crawl's slot", async stage => {
  const host = "held.fixture.test";
  const server = await serveGatedSites({ [host]: bakery }, [host]);
  const fc = fakeClock();
  const d = testDeps({ clock: fc.clock, env: { CRAWL_MAX_CONCURRENT: "1", CRAWL_LEASE_TTL_S: "1", CRAWL_BUDGET_MS: "600", FETCH_TIMEOUT_MS: "400" } });
  try {
    const started = await startCrawlJob(d, server.origin(host));
    if (!started.ok) throw new Error("Missing admission");
    const start = d.store.startCrawl;
    d.store.startCrawl = async (input, verify) => {
      const job = await start(input, verify);
      if (stage === "proof" && !verify) throw new Error("interrupted");
      fc.advance(900);
      return job;
    };
    expect(await dispatchQueued(d, { startedAt: fc.now() })).toBe(1);
    await waitFor(() => server.maxWaiting === 1, "first home page held");
    fc.advance(150);
    expect(await startCrawlJob(d, origin)).toMatchObject({ ok: true, created: true });
    expect(await dispatchQueued(d, { startedAt: fc.now() })).toBe(0);
    expect(d.backing.leases.get(leaseKey(started.job.id))!.expiresAt).toBeGreaterThan(fc.now());
  } finally {
    server.gate(host).open();
    await d.settle();
    await server.close();
  }
});
