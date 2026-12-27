/** Private demand, job completion and expiry on two real clients of the disposable gate. */
import { expect, it, vi } from "vitest";
import { createSupabaseAccountData } from "@/lib/accounts/supabase";
import { analysisKey, createAnalysis, getAnalysis, newAnalysisId, type Analysis } from "@/lib/analysis/record";
import { loadConfig } from "@/lib/config";
import { jobKey, leaseKey, newJobId, type CrawlJob } from "@/lib/crawl/jobs";
import { sha256Hex } from "@/lib/security/tokens";
import { createSupabaseStore } from "@/lib/store/supabase";
import { createServiceClient } from "@/lib/supabase/client";
import { newAccount } from "./new-account";
import { holdTransaction, query, waiterOf } from "./psql";

const url = process.env.SUPABASE_GATE_URL;
const serviceRoleKey = process.env.SUPABASE_GATE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) throw new Error("Run private result tests through pnpm test:db.");
const store = createSupabaseStore({ url, serviceRoleKey });
const other = createSupabaseStore({ url, serviceRoleKey });
const config = loadConfig({ SESSION_SECRET: "x".repeat(32) });
const privateKey = (id: string) => `crawl-private:${id}`;
const expiry = (key: string) => query(`select (extract(epoch from expires_at) * 1000)::bigint from public.kv where key = '${key}'`).then(Number);
const owner = () => sha256Hex(crypto.randomUUID());

it("registers both owners before a poll and keeps exactly the last private expiry without changing public reuse", async () => {
  const deps = { store, clock: Date.now, config };
  const inputOrigin = `https://${newJobId()}.example.test`;
  const jobId = newJobId();
  const now = Date.now();
  // This registration fixture must not compete with the dispatch suite for the real queue.
  await store.set<CrawlJob>(jobKey(jobId), { id: jobId, inputOrigin, version: 1, status: "queued", step: "queued", createdAt: now, updatedAt: now, queuedAt: now }, 600);
  const publicExpiry = await expiry(jobKey(jobId));
  const later = Date.now() + 731;
  const [a, b] = await Promise.all([
    createAnalysis({ ...deps, clock: () => later }, { ownerHash: owner(), jobId, inputOrigin }),
    createAnalysis({ ...deps, store: other }, { ownerHash: owner(), jobId, inputOrigin }),
  ]);
  expect(a.id).not.toBe(b.id);
  expect(await getAnalysis(other, a.id)).toEqual(a);
  expect(await getAnalysis(store, b.id)).toEqual(b);
  expect(await store.get(privateKey(jobId))).toStrictEqual({ depth: 0 });
  expect(await expiry(privateKey(jobId))).toBe(Math.max(a.expiresAt, b.expiresAt));
  expect(await expiry(analysisKey(a.id))).toBeGreaterThan(a.expiresAt);
  expect(await expiry(jobKey(jobId))).toBe(publicExpiry);
});

const inputOrigin = "https://private.example.test";
const snapshot = { host: "private.example.test", fetchedAt: "2026-12-01T10:00:00Z" };
const score = { scoreVersion: "v1", score: 62 };
const failure = { code: "robots_unavailable", message: "Unavailable", retryAt: "2026-12-01T10:05:00Z" };
const pending = (jobId: string): Analysis => ({
  id: newAnalysisId(), jobId, inputOrigin, ownerHash: owner(), version: 1, createdAt: Date.now(), expiresAt: Date.now() + 604_800_000,
});

async function crawling() {
  const id = newJobId();
  const job: CrawlJob = { id, version: 2, inputOrigin, createdAt: Date.now(), updatedAt: Date.now(), status: "crawling", step: "home" };
  await store.set(jobKey(id), job, 600);
  const token = await store.acquireLease(leaseKey(id), 120);
  if (!token) throw new Error("Missing test lease");
  const next = { ...job, version: 3, updatedAt: job.updatedAt + 1 };
  return {
    id, job, token,
    ready: { ...next, status: "ready", step: "ready", snapshot, score } as const,
    failed: { ...next, status: "failed", step: "failed", failure } as const,
    join: (joinedTo: string): CrawlJob => ({ ...next, status: "joined", step: "joined", joinedTo }),
  };
}

const expire = (key: string) => query(`update public.kv set expires_at = now() where key = '${key}'`);
const finish = (job: CrawlJob, token: string) => `select public.store_finish_crawl('${JSON.stringify(job)}', '${token}', 600)`;

// The second client must actually wait for the first transaction.
async function behind<T>(sql: string, operation: () => Promise<T>) {
  const held = await holdTransaction(sql);
  const result = operation();
  try {
    await waiterOf(held.pid);
  } finally {
    await held.release();
  }
  return result;
}

it("a completion waits for registration and survives shared cleanup without extending the private deadline", async () => {
  const { id, ready, token } = await crawling();
  const a = pending(id);
  expect(await behind(`select public.store_register_analysis('${JSON.stringify(a)}', 1209600, false)`, () => other.finishCrawl(ready, token, 600))).toBe(true);
  expect(await store.get(privateKey(id))).toStrictEqual({ depth: 0, job: ready });
  expect(await getAnalysis(store, a.id)).toEqual({ ...a, privateHops: 0 });
  await expire(jobKey(id));
  await store.cleanup();
  expect(await other.getPrivateJob(id)).toStrictEqual(ready);
  expect(await expiry(privateKey(id))).toBe(a.expiresAt);
  expect(await store.registerAnalysis(pending(id), 600)).toBeNull();
  expect(await store.get(jobKey(id))).toBeNull();
  await expire(privateKey(id));
  expect(await other.getPrivateJob(id)).toBeNull();
  await store.cleanup();
  expect(await query(`select count(*) from public.kv where key = '${privateKey(id)}'`)).toBe("0");
  expect(await getAnalysis(store, a.id)).not.toBeNull();
}, 30_000);

it("a registration waiting on a join retries from the original job, copies ready and creates no public-only demand", async () => {
  const source = await crawling();
  const target = await crawling();
  expect(await store.finishCrawl(target.ready, target.token, 600)).toBe(true);
  const a = pending(source.id);
  const result = await behind(finish(source.join(target.id), source.token), () => other.registerAnalysis(a, 600));
  expect(result).toStrictEqual({ ...a, jobId: target.id, privateHops: 0, snapshot, score, readyAt: target.ready.updatedAt });
  expect(await store.get(privateKey(source.id))).toBeNull();
  expect(await store.get(privateKey(target.id))).toBeNull();
  expect(await store.registerAnalysis({ ...a, ownerHash: owner() }, 600)).toBeNull();
  expect(await getAnalysis(store, a.id)).toStrictEqual(result);
}, 30_000);

it("adopts a legacy record once and returns the winning account on a stale attempt", async () => {
  const { id, failed, token } = await crawling();
  const admin = createServiceClient({ url, serviceRoleKey });
  const accountId = await newAccount(admin);
  await createSupabaseAccountData(admin).ensureProfile(accountId);
  const a = pending(id);
  expect(await store.registerAnalysis(a, 600, true)).toBeNull();
  await store.set(analysisKey(a.id), a, 1209600);
  const attached = { ...a, accountId, version: 2 };
  const attach = `select public.store_compare_and_set('${analysisKey(a.id)}', 1, '${JSON.stringify(attached)}', 1209600)`;
  expect(await behind(attach, () => other.registerAnalysis(a, 600, true))).toStrictEqual(attached);
  expect(await store.get(privateKey(id))).toBeNull();
  const adopted = { ...attached, version: 3, privateHops: 0 };
  const notice = await expiry(analysisKey(a.id));
  expect(await store.registerAnalysis(attached, 600, true)).toStrictEqual(adopted);
  expect(await store.registerAnalysis(attached, 600, true)).toStrictEqual(adopted);
  expect(await expiry(analysisKey(a.id))).toBe(notice);
  expect(await store.finishCrawl(failed, token, 600)).toBe(true);
  const late = pending(id);
  expect(await store.registerAnalysis(late, 600)).toStrictEqual({ ...late, privateHops: 0, jobFailure: failure });
  await expire(jobKey(id));
  expect(await other.getPrivateJob(id)).toStrictEqual(failed);
}, 30_000);

it.each(["ready", "failed"] as const)("flattens a join through another source into an already %s public result", async (status) => {
  const source = await crawling();
  const middle = await crawling();
  const target = await crawling();
  const a = pending(source.id);
  await store.registerAnalysis(a, 1209600);
  expect(await store.finishCrawl(middle.join(target.id), middle.token, 600)).toBe(true);
  expect(await store.finishCrawl(target[status], target.token, 600)).toBe(true);
  expect(await store.finishCrawl(source.join(middle.id), source.token, 600)).toBe(true);
  const direct = source.join(target.id);
  expect(await other.get(jobKey(source.id))).toStrictEqual(direct);
  expect(await other.get(privateKey(source.id))).toStrictEqual({ depth: 0, job: direct });
  expect(await other.get(privateKey(middle.id))).toBeNull();
  expect(await other.get(privateKey(target.id))).toStrictEqual({ depth: 1, job: target[status] });
  expect(await expiry(privateKey(source.id))).toBe(a.expiresAt);
  expect(await expiry(privateKey(target.id))).toBe(a.expiresAt);
});

it("propagates the latest demand to a running destination, refusing a fourth hop and cycles without partial writes", async () => {
  const [a, b, c, d, e] = await Promise.all([crawling(), crawling(), crawling(), crawling(), crawling()]);
  const last = { ...pending(b.id), expiresAt: Date.now() + 640_000_123 };
  await store.registerAnalysis(pending(a.id), 1209600);
  await store.registerAnalysis(last, 1209600);
  for (const [source, target] of [[a, b], [b, c], [c, d]] as const) {
    expect(await store.finishCrawl(source.join(target.id), source.token, 600)).toBe(true);
  }
  expect(await expiry(privateKey(d.id))).toBe(last.expiresAt);
  expect(await store.get(privateKey(d.id))).toStrictEqual({ depth: 3 });
  await expect(store.finishCrawl(d.join(e.id), d.token, 600)).rejects.toMatchObject({ code: "22023" });
  await expect(store.finishCrawl(d.join(a.id), d.token, 600)).rejects.toMatchObject({ code: "22023" });
  expect(await store.get(jobKey(d.id))).toStrictEqual(d.job);
  expect(await store.get(privateKey(e.id))).toBeNull();
  expect(await store.finishCrawl(d.ready, d.token, 600)).toBe(true);
  await expire(jobKey(d.id));
  expect(await store.getPrivateJob(d.id)).toStrictEqual(d.ready);
});

it("opposite joins commit only one direction without a deadlock", async () => {
  const a = await crawling();
  const b = await crawling();
  const attempts = await Promise.allSettled([store.finishCrawl(a.join(b.id), a.token, 600), other.finishCrawl(b.join(a.id), b.token, 600)]);
  expect(attempts).toEqual(expect.arrayContaining([
    { status: "fulfilled", value: true },
    { status: "rejected", reason: expect.objectContaining({ code: "22023" }) },
  ]));
});

it("rejects expired demand, stale versions and a lease that expired while waiting", async () => {
  const { id, job, token, ready } = await crawling();
  const a = pending(id);
  // The host and the database can differ by more than a millisecond.
  const now = Number(await query("select floor(extract(epoch from clock_timestamp()) * 1000)::bigint"));
  expect(await store.registerAnalysis({ ...a, createdAt: now - 60_000, expiresAt: now - 1 }, 600)).toBeNull();
  expect(await store.get(privateKey(id))).toBeNull();
  expect(await store.finishCrawl({ ...ready, version: 4 }, token, 600)).toBe(false);
  expect(await store.finishCrawl(ready, "different", 600)).toBe(false);
  expect(await behind(`update public.leases set expires_at = now() where key = '${leaseKey(id)}'`, () => other.finishCrawl(ready, token, 600))).toBe(false);
  expect(await store.get(jobKey(id))).toStrictEqual(job);
  await store.registerAnalysis(a, 600);
  await expire(privateKey(id));
  const replacement = await store.acquireLease(leaseKey(id), 60);
  expect(await other.finishCrawl(ready, replacement!, 600)).toBe(true);
  expect(await store.get(privateKey(id))).toBeNull();
}, 30_000);

it("rollback restores both sides and losing a successful reply cannot replace ready with failure", async () => {
  const { id, job, token, ready, failed } = await crawling();
  const a = pending(id);
  await store.registerAnalysis(a, 1209600);
  const rolled = await query(`begin; ${finish(ready, token)};
    select value -> 'job' ->> 'status' from public.kv where key = '${privateKey(id)}'; rollback;`);
  expect(rolled.split("\n")).toEqual(["BEGIN", "t", "ready", "ROLLBACK"]);
  expect(await store.get(jobKey(id))).toStrictEqual(job);
  expect(await store.get(privateKey(id))).toStrictEqual({ depth: 0 });
  const realFetch = globalThis.fetch;
  const replies: number[] = [];
  const drop = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const response = await realFetch(input, init);
    replies.push(response.status);
    await response.arrayBuffer();
    throw new Error("Response lost after commit");
  });
  try {
    const interrupted = createSupabaseStore({ url, serviceRoleKey });
    await expect(interrupted.finishCrawl(ready, token, 600)).rejects.toMatchObject({ operation: "finishCrawl" });
  } finally {
    drop.mockRestore();
  }
  expect(replies).toEqual([200]);
  expect(await other.finishCrawl(failed, token, 600)).toBe(false);
  expect(await store.get(jobKey(id))).toStrictEqual(ready);
  expect(await other.get(privateKey(id))).toStrictEqual({ depth: 0, job: ready });
});

// Inspect the actual inner statement. EXPLAIN of the outer RPC hides its
// account of the public and private index probes behind a Result node.
it("performs only one lookup for live work and two on a public miss", async () => {
  const { id, ready, job } = await crawling();
  await store.set(privateKey(id), { depth: 0, job: ready }, 600);
  const statement = await query("select prosrc from pg_catalog.pg_proc where oid = 'public.store_get_private_job(text)'::regprocedure");
  for (const live of [true, false]) {
    if (!live) await expire(jobKey(id));
    expect(await other.getPrivateJob(id)).toStrictEqual(live ? job : ready);
    const output = await query(`begin;
      insert into public.kv(key, value, version, expires_at)
        select 'analysis:unrelated:${id}:' || n, '{}', 1, now() + interval '1 hour' from generate_series(1,10000) n;
      explain (analyze, buffers, format json) ${statement.replaceAll("p_id", `'${id}'`)};
      rollback;`);
    const plan = JSON.parse(output.slice(output.indexOf("["), output.lastIndexOf("]") + 1))[0].Plan;
    const probes = plan.Plans.map((part: Record<string, unknown>) => part["Actual Loops"]);
    expect(probes).toEqual(live ? [1, 0] : [1, 1]);
    console.info("private job lookup", { live, probes, unrelated: 10000, hits: plan["Shared Hit Blocks"], reads: plan["Shared Read Blocks"] });
  }
}, 30_000);

it.each([1, 10, 50])("%i pending analyses retain one result in one terminal companion write", async (count) => {
  const { id, ready, token } = await crawling();
  const analyses = Array.from({ length: count }, () => pending(id));
  const results = await Promise.all(analyses.map((a, i) => (i % 2 ? store : other).registerAnalysis(a, 1209600)));
  expect(results.every((result, i) => result?.id === analyses[i]?.id)).toBe(true);
  const before = await query(`select version from public.kv where key = '${privateKey(id)}'`);
  expect(await store.finishCrawl(ready, token, 600)).toBe(true);
  const summary = await query(`select version - ${before}, octet_length((value -> 'job' -> 'snapshot')::text)
    from public.kv where key = '${privateKey(id)}';
    select count(*) from public.kv where key = any(array[${analyses.map((a) => `'${analysisKey(a.id)}'`).join(",")}])
      and version = 1 and not (value ? 'snapshot');`);
  const [writes, bytes, untouched] = summary.split(/[|\n]/).map(Number);
  expect([writes, untouched]).toEqual([1, count]);
  expect(bytes).toBeGreaterThan(0);
  expect(await store.get(privateKey(id))).toStrictEqual({ depth: 0, job: ready });
  console.info("retained private result", { analyses: count, writes, snapshotJsonBytes: bytes, untouched });
}, 30_000);
