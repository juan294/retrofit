import { startOrJoinCrawl } from "../helpers/queued-job";
import { expect, it, vi } from "vitest";
import { dispatchQueued, slotKey } from "@/lib/analysis/capacity";
import { analysisKey, createAnalysis, getAnalysis, readAnalysisView } from "@/lib/analysis/record";
import { handleScore } from "@/lib/api/score";
import { handleAnalyze } from "@/lib/api/analyze";
import { handleAnalysisStatus } from "@/lib/api/status";
import { getJob, jobKey, leaseKey, type CrawlJob } from "@/lib/crawl/jobs";
import { shopSnapshot } from "../helpers/shop-snapshot";
import { bakery } from "../fixtures/sites";
import { analyzeRequest, cookieFrom, fakeClock, holdAllSlots, scoreRequest, statusRequest, storeAnalysis, TEST_ACCOUNT, testDeps } from "../helpers/server-deps";
import { serveSites } from "../helpers/sites";

it("keeps an unopened result through day six without extending public reuse or either visitor's expiry", async () => {
  const fc = fakeClock();
  const d = testDeps({ clock: fc.clock });
  const site = await serveSites(() => ({ "bakery.fixture.test": bakery }));
  const url = site.origin("bakery.fixture.test");
  async function start() {
    const res = await handleAnalyze(analyzeRequest({ url }), d);
    expect(res.status).toBe(200);
    const { id } = await res.json();
    const cookie = cookieFrom(res);
    const a = (await getAnalysis(d.store, id))!;
    const read = async () => (await handleAnalysisStatus(statusRequest(id, { cookie, include: "result" }), d, id)).json();
    return { a, read, cookie };
  }
  try {
    const slots = await holdAllSlots(d);
    const first = await start();
    fc.advance(137);
    const second = await start();
    expect(second.a.jobId).toBe(first.a.jobId);
    expect(second.a.expiresAt - first.a.expiresAt).toBe(137);
    await d.store.releaseLease(slotKey(0), slots[0]!);
    await dispatchQueued(d, { startedAt: fc.now() });
    await d.settle();
    expect(d.errors).toEqual([]);
    const job = await getJob(d.store, first.a.jobId);
    expect(job?.status).toBe("ready");
    for (const { a } of [first, second]) expect((await getAnalysis(d.store, a.id))?.snapshot).toBeUndefined();
    const { report } = await first.read();
    expect(report.score).toBe(62);
    expect(await handleAnalysisStatus(statusRequest(second.a.id, { cookie: first.cookie }), d, second.a.id)).toMatchObject({ status: 404 });
    fc.set(job!.updatedAt + 86_610_001);
    expect(await getJob(d.store, first.a.jobId)).toBeNull();
    expect((await first.read()).report).toEqual(report);
    const fresh = await handleScore(scoreRequest("?url=" + encodeURIComponent(url)), { ...d, sleep: async () => {
      await new Promise(resolve => setTimeout(resolve, 5));
    } });
    expect(fresh.status).toBe(200);
    const publicReport = await fresh.json();
    expect(publicReport.fetchedAt).not.toBe(report.fetchedAt);
    const next = await start();
    expect(next.a.snapshot?.fetchedAt).toBe(publicReport.fetchedAt);
    await d.settle();
    expect(next.a.jobId).not.toBe(first.a.jobId);
    expect(site.requests.filter((r) => r.path === "/")).toHaveLength(2);
    expect((await next.read()).report.fetchedAt).not.toBe(report.fetchedAt);
    fc.set(first.a.createdAt + 6 * 86_400_000);
    expect(await second.read()).toMatchObject({ status: "ready", report });
    fc.set(first.a.expiresAt - 1);
    expect((await first.read()).report).toEqual(report);
    fc.advance(1);
    expect((await first.read()).status).toBe("expired");
    expect((await second.read()).report).toEqual(report);
    fc.set(second.a.expiresAt);
    expect((await second.read()).status).toBe("expired");
    expect(await d.store.get("crawl-private:" + first.a.jobId)).toBeNull();
    expect(d.errors).toEqual([]);
  } finally {
    await d.settle();
    await site.close();
  }
});

it("registers an old pending record even when sign-in won the race to attach it", async () => {
  const d = testDeps();
  const inputOrigin = "https://shop.example.com";
  const { jobId } = await startOrJoinCrawl(d, inputOrigin);
  const old = await storeAnalysis(d, { inputOrigin, jobId });
  await d.accounts.ensureProfile(TEST_ACCOUNT.userId);
  const attached = { ...old, version: 2, accountId: TEST_ACCOUNT.userId };
  expect(await d.store.compareAndSet(analysisKey(old.id), old, attached, 7200)).toBe(true);
  expect((await readAnalysisView(d, old)).status).toBe("queued");
  expect(await d.store.get("crawl-private:" + jobId)).toEqual({ depth: 0 });
  expect(await getAnalysis(d.store, old.id)).toMatchObject({ accountId: TEST_ACCOUNT.userId, privateHops: 0 });
});

it("recovers both lost acknowledgements with one start and no second terminal write", async () => {
  const fc = fakeClock();
  const d = testDeps({ clock: fc.clock });
  const register = d.store.registerAnalysis;
  const finish = d.store.finishCrawl;
  const registration = vi.spyOn(d.store, "registerAnalysis").mockImplementationOnce(async (...args) => {
    await register(...args);
    throw new Error("lost registration reply");
  });
  const completion = vi.spyOn(d.store, "finishCrawl").mockImplementationOnce(async (...args) => {
    await finish(...args);
    throw new Error("lost completion reply");
  });
  const site = await serveSites(() => ({ "bakery.fixture.test": bakery }));
  try {
    const start = await handleAnalyze(analyzeRequest({ url: site.origin("bakery.fixture.test") }), d);
    expect(start.status).toBe(200);
    await d.settle();
    const { id } = await start.json();
    const a = (await getAnalysis(d.store, id))!;
    expect(await getJob(d.store, a.jobId)).toMatchObject({ status: "ready" });
    fc.advance(6 * 86_400_000);
    const response = await handleAnalysisStatus(statusRequest(id, { cookie: cookieFrom(start), include: "result" }), d, id);
    expect(await response.json()).toMatchObject({ report: { score: 62 } });
    expect(registration).toHaveBeenCalledTimes(1);
    expect(completion).toHaveBeenCalledTimes(1);
    expect(d.errors).toEqual([]);
  } finally {
    await d.settle();
    await site.close();
  }
});

it.each([1, 10, 50])("%i visitors retain one large snapshot per distinct job, without personal fields", async (count) => {
  const snapshot = shopSnapshot(1000);
  for (const jobs of new Set([1, count])) {
    const fc = fakeClock();
    const d = testDeps({ clock: fc.clock });
    const inputOrigin = "https://shop.example.com";
    const pending: CrawlJob[] = Array.from({ length: jobs }, (_, i) => ({
      id: String(i), version: 1, inputOrigin, status: "crawling", step: "home", createdAt: fc.now(), updatedAt: fc.now(),
    }));
    for (const job of pending) await d.store.set(jobKey(job.id), job, 90);
    const readers = await Promise.all(Array.from({ length: count }, (_, i) =>
      createAnalysis(d, { ownerHash: "visitor-" + i, inputOrigin, jobId: pending[i % jobs]!.id })));
    for (const job of pending) {
      const lease = (await d.store.acquireLease(leaseKey(job.id), 60))!;
      const done = { ...job, version: 2, status: "ready", step: "ready", snapshot, score: { score: 62 } } as const;
      expect(await d.store.finishCrawl(done, lease, 90)).toBe(true);
      const late = await createAnalysis(d, { ownerHash: "late", inputOrigin, jobId: job.id });
      expect(late.snapshot?.host).toBe(snapshot.host);
      expect(late.readyAt).toBe(job.updatedAt);
    }
    const retained = [...d.backing.values].filter(([key]) => key.startsWith("crawl-private:"));
    expect(retained).toHaveLength(jobs);
    for (const [, entry] of retained) {
      expect(JSON.stringify(entry.value)).not.toMatch(/ownerHash|accountId|visitor-/);
      expect(Buffer.byteLength(JSON.stringify((entry.value as { job: CrawlJob }).job.snapshot))).toBe(285_549);
    }
    for (const a of readers) expect((await getAnalysis(d.store, a.id))?.snapshot).toBeUndefined();
    fc.advance(91_000);
    await expect(createAnalysis(d, { ownerHash: "new", inputOrigin, jobId: pending[0]!.id })).rejects.toThrow();
    expect((await readAnalysisView(d, readers[0]!)).status).toBe("ready");
  }
});

it("does not overwrite a winning attachment with a hypothetical intermediate join version", async () => {
  const d = testDeps();
  const inputOrigin = "https://shop.example.com";
  const a = await storeAnalysis(d, { inputOrigin, jobId: "source", privateHops: 0 });
  const snapshot = shopSnapshot(1);
  await d.store.set(jobKey("source"), { id: "source", status: "joined", joinedTo: "dest" }, 60);
  await d.store.set(jobKey("dest"), { id: "dest", status: "ready", snapshot, score: { score: 62 }, updatedAt: d.clock() }, 60);
  await d.accounts.ensureProfile(TEST_ACCOUNT.userId);
  const attached = { ...a, version: 2, accountId: TEST_ACCOUNT.userId };
  expect(await d.store.compareAndSet(analysisKey(a.id), a, attached, 7200)).toBe(true);
  expect((await readAnalysisView(d, a)).status).toBe("ready");
  const latest = (await getAnalysis(d.store, a.id))!;
  expect(latest.accountId).toBe(TEST_ACCOUNT.userId);
  expect((await readAnalysisView(d, latest)).analysis).toMatchObject({ accountId: TEST_ACCOUNT.userId, snapshot });
});

it("never submits a second terminal write when both completion and its confirmation are uncertain", async () => {
  const fc = fakeClock();
  const d = testDeps({ clock: fc.clock });
  const site = await serveSites(() => ({ "bakery.fixture.test": bakery }));
  const finish = vi.spyOn(d.store, "finishCrawl").mockImplementationOnce(async () => {
    vi.spyOn(d.store, "get").mockRejectedValueOnce(new Error("confirmation failed"));
    throw new Error("completion unavailable");
  });
  try {
    const res = await handleAnalyze(analyzeRequest({ url: site.origin("bakery.fixture.test") }), d);
    const { id } = await res.json();
    await d.settle();
    const a = (await getAnalysis(d.store, id))!;
    expect(finish).toHaveBeenCalledTimes(1);
    expect(d.errors).toHaveLength(1);
    expect(d.backing.leases.has(leaseKey(a.jobId))).toBe(false);
    expect(d.backing.leases.has(slotKey(0))).toBe(false);
    expect((await getJob(d.store, a.jobId))?.status).toBe("crawling");
    fc.advance(91_000);
    expect(await readAnalysisView(d, a)).toMatchObject({ status: "failed", failure: { code: "stale" } });
  } finally {
    await d.settle();
    await site.close();
  }
});

it("checks expiry after a slow host update for a legacy report", async () => {
  const fc = fakeClock();
  const end = fc.now() + 500;
  const d = testDeps({ clock: fc.clock, instrument: (_, key) => {
    if (key.startsWith("account-analyses:")) fc.set(end);
  } });
  const a = await storeAnalysis(d, { inputOrigin: "https://shop.example.com", jobId: "legacy", expiresAt: end, accountId: TEST_ACCOUNT.userId });
  await d.store.set(jobKey("legacy"), { id: "legacy", status: "ready", snapshot: shopSnapshot(1), score: { score: 62 }, updatedAt: d.clock() }, 60);
  expect((await readAnalysisView(d, a)).status).toBe("expired");
  expect(fc.now()).toBe(end);
});
