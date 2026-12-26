/** Direct RPCs and committed rows on the disposable gate. Queue claims must never use a developer stack. */
import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { dispatchQueued, slotKey, startCrawlJob } from "@/lib/analysis/capacity";
import { jobKey, leaseKey, newJobId, originAliasKey, type CrawlJob } from "@/lib/crawl/jobs";
import { createSupabaseStore } from "@/lib/store/supabase";
import type { LeasedClaim } from "@/lib/store/types";
import { createServiceClient } from "@/lib/supabase/client";
import { bakery } from "../fixtures/sites";
import { serveGatedSites, testDeps } from "../helpers/server-deps";
import { holdTransaction, query, waiterOf } from "./psql";

const url = process.env.SUPABASE_GATE_URL;
const serviceRoleKey = process.env.SUPABASE_GATE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) throw new Error("Run admission tests through pnpm test:db.");
const options = { url, serviceRoleKey };
const first = createServiceClient(options);
const second = createServiceClient(options);
const store = createSupabaseStore(second);
const queue = "crawl-queue";
const ids = new Set<string>();
const slot = () => `crawl-slot:${randomUUID()}`;
const dbNow = () => query("select floor(extract(epoch from clock_timestamp()) * 1000)::bigint").then(Number);
const counter = (key: string) => query(`select count from public.counters where key = '${key}'`);
const item = (id: string) => `public.queue where queue = '${queue}' and item_id = '${id}'`;
const position = (id: string) => query(`select seq, (extract(epoch from expires_at) * 1000)::bigint from ${item(id)}`);
const owner = (key: string) => query(`select token from public.leases where key = '${key}' and expires_at > clock_timestamp()`);
const expire = (key: string) => query(`update public.leases set expires_at = now() where key = '${key}'`);

afterEach(async () => {
  if (ids.size) await query(`delete from public.queue where queue = '${queue}' and item_id in (${[...ids].map(id => `'${id}'`).join(",")})`);
  ids.clear();
});

async function rpc<T = string>(name: string, args: Record<string, unknown>, client = first) {
  const { data, error } = await client.rpc(name, args);
  expect(error).toBeNull();
  return data as T;
}

async function loseReply(name: string, args: Record<string, unknown>) {
  const original = globalThis.fetch;
  const replies: number[] = [];
  const drop = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const response = await original(input, init);
    await response.arrayBuffer();
    replies.push(response.status);
    throw new Error("Reply lost after commit");
  });
  try {
    expect((await createServiceClient(options).rpc(name, args)).error).not.toBeNull();
    expect(replies).toEqual([200]);
  } finally {
    drop.mockRestore();
  }
}

function windowArgs() {
  return { p_marker: `marker:${randomUUID()}`, p_counter: `counter:${randomUUID()}`, p_limit: 1, p_ends_at_ms: Date.now() + 60_000, p_wait_ms: 1000 };
}

function candidate(inputOrigin = `https://${newJobId()}.example.test`) {
  const id = newJobId();
  ids.add(id);
  const now = Date.now() - 4000;
  const job: CrawlJob = { id, inputOrigin, version: 1, status: "queued", step: "queued", createdAt: now, updatedAt: now, queuedAt: now };
  return { ...windowArgs(), p_job: job, p_expected: null, p_job_ttl_seconds: 900, p_alias_ttl_seconds: 600, p_queue_ttl_seconds: 120 };
}

const claimArgs = (keys: string[]) => ({ p_lease_keys: keys, p_ttl_seconds: 60 });
const claim = (keys: string[], client = first) => rpc<LeasedClaim | null>("store_claim_crawl", claimArgs(keys), client);

function startArgs(c: LeasedClaim) {
  return {
    p_id: c.itemId, p_version: 1, p_slot: c.leaseKey, p_token: c.token, p_ttl_seconds: 60,
    p_job_ttl_seconds: 900, p_max_age_seconds: 120, p_latest_start_ms: Date.now() + 30_000, p_verify_only: false,
  };
}

async function queued() {
  const input = candidate();
  expect(await rpc("store_admit_crawl", input)).toBe("admitted");
  return input.p_job;
}

it("checks readiness in a read-only transaction and exposes it to the service client", async () => {
  expect(await rpc("store_crawl_ready", {})).toBe(true);
  expect(await query("begin read only; set local role service_role; select public.store_crawl_ready(); rollback")).toContain("\nt\n");
});

it("recovers a lost increment, admits concurrent duplicates at the cap and charges each distinct refusal", async () => {
  const args = { ...windowArgs(), p_ttl_seconds: 3600 };
  await loseReply("store_count_once", args);
  expect(await store.get(args.p_marker)).toStrictEqual({ version: 2, state: "counted" });
  expect(await query(`select k.expires_at = c.expires_at, extract(epoch from k.expires_at) * 1000 = ${args.p_ends_at_ms}
    from public.kv k, public.counters c where k.key = '${args.p_marker}' and c.key = '${args.p_counter}'`)).toBe("t|t");
  expect(await rpc("store_count_once", args, second)).toBe("admitted");
  expect(await counter(args.p_counter)).toBe("1");
  const other = { ...args, p_marker: `other:${randomUUID()}` };
  expect(await Promise.all([first, second].map(client => rpc("store_count_once", other, client)))).toEqual(["refused", "refused"]);
  expect(await counter(args.p_counter)).toBe("3");
  expect(await store.get(other.p_marker)).toBeNull();

  const fresh = { ...windowArgs(), p_ttl_seconds: 600, p_ends_at_ms: null };
  expect(await Promise.all([first, second].map(client => rpc("store_count_once", fresh, client)))).toEqual(["admitted", "admitted"]);
  expect(await store.incrementWindow(fresh.p_counter, 600)).toBe(2);
});

it("observes a legacy pending marker without deciding for it and shares the old fixed counter", async () => {
  const args = { ...windowArgs(), p_ttl_seconds: 60 };
  const pending = { version: 1, state: "pending" };
  await store.set(args.p_marker, pending, 60);
  expect(await rpc("store_count_once", args)).toBe("undecided");
  expect(await counter(args.p_counter)).toBe("");
  expect(await store.incrementWindow(args.p_counter, 60)).toBe(1);
  expect(await store.compareAndSet(args.p_marker, pending, { version: 2, state: "counted" }, 60)).toBe(true);
  expect(await rpc("store_count_once", args)).toBe("admitted");
  expect(await rpc("store_count_once", { ...args, p_marker: randomUUID() })).toBe("refused");
  expect(await counter(args.p_counter)).toBe("2");
  expect(await rpc("store_count_once", { ...args, p_ends_at_ms: await dbNow() })).toBe("undecided");
});

it("bounds lock waits and never writes an old window when the existing counter serializes two clients", async () => {
  const args = { ...windowArgs(), p_ttl_seconds: 60 };
  const held = await holdTransaction(`select pg_advisory_xact_lock(hashtextextended('retrofit.counters:${args.p_counter}', 0))`);
  try {
    const before = performance.now();
    expect(await rpc("store_count_once", { ...args, p_wait_ms: 50 })).toBe("undecided");
    expect(performance.now() - before).toBeLessThan(950);
    expect(await rpc("store_count_once", { ...args, p_ends_at_ms: await dbNow() + 100 })).toBe("undecided");
  } finally {
    await held.release();
  }
  expect(await counter(args.p_counter)).toBe("");
  expect(await store.get(args.p_marker)).toBeNull();
  expect(await rpc("store_count_once", args)).toBe("admitted");
});

it.each(["store_count_once", "store_admit_crawl"])("%s cannot spend a fresh wait budget after late delivery", async name => {
  const input = candidate();
  const count = { p_marker: input.p_marker, p_counter: input.p_counter, p_limit: 1, p_ttl_seconds: 60, p_ends_at_ms: input.p_ends_at_ms, p_wait_ms: 1000 };
  const args = name === "store_count_once" ? count : input;
  // No lock is held, and the original bucket is still live.
  const late = await dbNow() - 1;
  expect(await rpc(name, { ...args, p_deadline_ms: late })).toBe("undecided");
  expect(await counter(input.p_counter)).toBe("");
  expect(await store.get(input.p_marker)).toBeNull();
  expect(await store.get(originAliasKey(input.p_job.inputOrigin))).toBeNull();
  expect(await store.get(jobKey(input.p_job.id))).toBeNull();
  expect(await position(input.p_job.id)).toBe("");
  expect(await rpc(name, { ...args, p_deadline_ms: await dbNow() + 5000 })).toBe("admitted");
  expect(await counter(input.p_counter)).toBe("1");
  expect(await rpc("store_count_once", { ...count, p_deadline_ms: late })).toBe("undecided");
});

it("serializes first creation on the origin alias before spending and publishes exactly one complete candidate", async () => {
  const a = candidate();
  const b = candidate(a.p_job.inputOrigin);
  const decisions = await Promise.all([rpc("store_admit_crawl", a), rpc("store_admit_crawl", b, second)]);
  expect(decisions.toSorted()).toEqual(["admitted", "conflict"]);
  const [winner, loser] = decisions[0] === "admitted" ? [a, b] : [b, a];
  const job = winner.p_job;
  expect(await store.get(originAliasKey(job.inputOrigin))).toEqual({ version: 1, jobId: job.id });
  expect(await store.get(jobKey(job.id))).toStrictEqual(job);
  expect((await position(job.id)).split("|")[1]).toBe(String(job.queuedAt! + 120_000));
  expect(await counter(winner.p_counter)).toBe("1");
  expect(await counter(loser.p_counter)).toBe("");
  expect(await store.get(jobKey(loser.p_job.id))).toBeNull();
  expect(await position(loser.p_job.id)).toBe("");
});

it("rolls back a provisional origin when the day ends while the counter is locked", async () => {
  const args = candidate();
  const held = await holdTransaction(`select pg_advisory_xact_lock(hashtextextended('retrofit.counters:${args.p_counter}', 0))`);
  try {
    const end = await dbNow() + 500;
    const answer = rpc("store_admit_crawl", { ...args, p_ends_at_ms: end });
    await waiterOf(held.pid);
    expect(await store.get(originAliasKey(args.p_job.inputOrigin))).toBeNull();
    expect(await answer).toBe("undecided");
  } finally {
    await held.release();
  }
  expect(await counter(args.p_counter)).toBe("");
  expect(await store.get(args.p_marker)).toBeNull();
  expect(await store.get(originAliasKey(args.p_job.inputOrigin))).toBeNull();
  expect(await store.get(jobKey(args.p_job.id))).toBeNull();
  expect(await position(args.p_job.id)).toBe("");
  expect(await rpc("store_admit_crawl", args)).toBe("admitted");
}, 15_000);

it("keeps the previous alias on conflict, pending, refusal and failed insertion, then advances it exactly once", async () => {
  const input = candidate();
  const key = originAliasKey(input.p_job.inputOrigin);
  const old = { version: 4, jobId: newJobId() };
  await store.set(key, old, 600);
  const args = { ...input, p_expected: old };
  expect(await rpc("store_admit_crawl", { ...args, p_expected: { ...old, jobId: newJobId() } })).toBe("conflict");
  expect(await rpc("store_admit_crawl", { ...args, p_expected: { ...old, version: 3 } })).toBe("conflict");
  await store.set(args.p_marker, { version: 1, state: "pending" }, 60);
  expect(await rpc("store_admit_crawl", args)).toBe("undecided");
  await store.delete(args.p_marker);
  expect(await rpc("store_admit_crawl", { ...args, p_limit: 0 })).toBe("refused");
  expect(await store.get(key)).toStrictEqual(old);
  expect(await store.get(jobKey(input.p_job.id))).toBeNull();
  expect(await position(input.p_job.id)).toBe("");
  expect(await counter(input.p_counter)).toBe("1");

  // A pre-existing item forces a real unique violation after the provisional count.
  await store.enqueue(queue, input.p_job.id, 600);
  const before = await position(input.p_job.id);
  const allowed = { ...args, p_limit: 2 };
  expect((await first.rpc("store_admit_crawl", allowed)).error?.code).toBe("23505");
  expect(await counter(input.p_counter)).toBe("1");
  expect(await store.get(args.p_marker)).toBeNull();
  expect(await store.get(key)).toStrictEqual(old);
  expect(await store.get(jobKey(input.p_job.id))).toBeNull();
  expect(await position(input.p_job.id)).toBe(before);
  await query(`delete from ${item(input.p_job.id)}`);
  await loseReply("store_admit_crawl", allowed);
  expect(await store.get(key)).toStrictEqual({ version: 5, jobId: input.p_job.id });
  expect(await store.get(jobKey(input.p_job.id))).toStrictEqual(input.p_job);
  expect(await position(input.p_job.id)).not.toBe("");
  expect(await counter(input.p_counter)).toBe("2");
});

it("retains a lost claim through renewal, fences its late worker and verifies a lost start against both owners", async () => {
  const job = await queued();
  const key = slot();
  const before = await position(job.id);
  await loseReply("store_claim_crawl", claimArgs([key]));
  const token = await owner(key);
  expect(token).not.toBe("");
  expect(await query(`select slot_key, slot_token from ${item(job.id)}`)).toBe(`${key}|${token}`);
  expect(await store.get(jobKey(job.id))).toStrictEqual(job);
  expect(await owner(leaseKey(job.id))).toBe("");
  expect(await store.renewLease(key, token, 90)).toBe(true);
  expect(await claim([slot()], second)).toBeNull();
  await expire(key);
  const next = await claim([key], second);
  expect(next).toEqual({ itemId: job.id, leaseKey: key, token: expect.any(String) });
  expect(next!.token).not.toBe(token);
  expect(await position(job.id)).toBe(before);
  const args = startArgs(next!);
  expect(await rpc("store_start_crawl", { ...args, p_token: token })).toBeNull();
  expect(await store.renewLease(key, token, 60)).toBe(false);
  expect(await rpc("store_start_crawl", { ...args, p_version: 2 })).toBeNull();
  expect(await rpc("store_start_crawl", { ...args, p_verify_only: true })).toBeNull();
  expect(await rpc("store_start_crawl", { ...args, p_latest_start_ms: await dbNow() - 1 })).toBeNull();
  expect(await position(job.id)).toBe(before);

  await loseReply("store_start_crawl", args);
  expect(await position(job.id)).toBe("");
  expect(await owner(leaseKey(job.id))).toBe(next!.token);
  const active = await store.get<CrawlJob>(jobKey(job.id));
  expect(active).toStrictEqual({ ...job, version: 2, status: "crawling", step: "home", updatedAt: expect.any(Number), leaseExpiresAt: expect.any(Number) });
  expect(active!.leaseExpiresAt! - active!.updatedAt).toBe(60_000);
  expect(await rpc("store_start_crawl", args)).toBeNull();
  const verify = { ...args, p_verify_only: true };
  expect(await rpc("store_start_crawl", verify, second)).toStrictEqual(active);
  expect(await rpc("store_start_crawl", { ...verify, p_version: 2 })).toBeNull();
  expect(await rpc("store_start_crawl", { ...verify, p_token: token })).toBeNull();
  await expire(key);
  expect(await rpc("store_start_crawl", verify)).toBeNull();
  expect(await rpc("store_start_crawl", { ...verify, p_slot: leaseKey(job.id) })).toBeNull();
  await expire(leaseKey(job.id));
  expect(await claim([key])).toBeNull();
  expect(await owner(key)).toBe("");
  expect(await store.get(jobKey(job.id))).toStrictEqual(active);
});

it("extends a nearly expired slot through the first job lease before the first heartbeat", async () => {
  const job = await queued();
  const key = slot();
  const c = await claim([key]);
  await query(`update public.leases set expires_at = clock_timestamp() + interval '5 seconds' where key = '${key}'`);
  expect(await rpc("store_start_crawl", startArgs(c!))).toMatchObject({ id: job.id, status: "crawling" });
  expect(await query(`select s.expires_at >= j.expires_at, s.token = j.token, j.expires_at > clock_timestamp() + interval '30 seconds'
    from public.leases s, public.leases j where s.key = '${key}' and j.key = '${leaseKey(job.id)}'`)).toBe("t|t|t");
});

it("leaves a full queue intact and skips locked, busy and live claims in order", async () => {
  const key = slot();
  expect(await claim([key])).toBeNull();
  const full = await store.acquireLease(key, 60);
  expect(full).toBeTruthy();
  const a = await queued();
  const b = await queued();
  const c = await queued();
  const before = await position(a.id);
  expect(await claim([key])).toBeNull();
  expect(await position(a.id)).toBe(before);
  expect(await store.releaseLease(key, full!)).toBe(true);
  const busy = await store.acquireLease(leaseKey(b.id), 60);
  const held = await holdTransaction(`select seq from ${item(a.id)} for update`);
  try {
    expect(await claim([key])).toMatchObject({ itemId: c.id, leaseKey: key });
  } finally {
    await held.release();
  }
  expect(await claim([slot()])).toMatchObject({ itemId: a.id });
  expect(await claim([slot()])).toBeNull();
  expect(await store.releaseLease(leaseKey(b.id), busy!)).toBe(true);
  const competing = await Promise.all([claim([slot()]), claim([slot()], second)]);
  expect(competing.filter(Boolean)).toEqual([expect.objectContaining({ itemId: b.id })]);
});

it("a claim with no available slot never takes the job row lock", async () => {
  const job = await queued();
  const key = slot();
  const live = await store.acquireLease(key, 60);
  const before = await position(job.id);
  const held = await holdTransaction(`select public.store_claim_crawl(array['${key}'], 60)`);
  try {
    // Keep every lock taken by the full round. A competing writer must still see the job.
    expect(await query(`select key from public.kv where key = '${jobKey(job.id)}' for update skip locked`)).toBe(jobKey(job.id));
  } finally {
    await held.release();
  }
  expect(await owner(key)).toBe(live);
  expect(await position(job.id)).toBe(before);
  expect(await store.releaseLease(key, live!)).toBe(true);
  expect(await claim([key])).toMatchObject({ itemId: job.id });
});

it("rolls back a provisional slot when either job lock is busy, preserving its old token and queue position", async () => {
  const job = await queued();
  const key = slot();
  const token = await store.acquireLease(key, 60);
  const before = await position(job.id);
  const held = await holdTransaction(`select key from public.kv where key = '${jobKey(job.id)}' for update`);
  try {
    // The test transaction alone sees the slot as expired. A skipped job
    // must restore that exact row instead of deleting the previous lease.
    const result = await query(`begin;
      update public.leases set expires_at = now() where key = '${key}';
      select public.store_claim_crawl(array['${key}'], 60) is null;
      select token::text = '${token}', expires_at = now() from public.leases where key = '${key}';
      rollback`);
    expect(result.split("\n")).toEqual(["BEGIN", "UPDATE 1", "t", "t|t", "ROLLBACK"]);
  } finally {
    await held.release();
  }
  const busy = await store.acquireLease(leaseKey(job.id), 60);
  const free = slot();
  expect(await claim([free])).toBeNull();
  expect(await owner(free)).toBe("");
  expect(await owner(key)).toBe(token);
  expect(await position(job.id)).toBe(before);
  expect(await store.releaseLease(leaseKey(job.id), busy!)).toBe(true);
  expect(await claim([free])).toMatchObject({ itemId: job.id });
});

it("does not steal a renewed slot while its transaction still holds the old expiry", async () => {
  const job = await queued();
  const key = slot();
  const c = await claim([key]);
  expect(c!.itemId).toBe(job.id);
  const until = await dbNow() + 800;
  await query(`update public.leases set expires_at = to_timestamp(${until} / 1000.0) where key = '${key}'`);
  const renewal = await holdTransaction(`select public.store_renew_lease('${key}', '${c!.token}', 60)`);
  try {
    await query(`select pg_sleep_until(to_timestamp(${until} / 1000.0))`);
    expect(await claim([slot()], second)).toBeNull();
  } finally {
    await renewal.release();
  }
  expect(await owner(key)).toBe(c!.token);
  expect(await rpc("store_start_crawl", startArgs(c!))).toMatchObject({ id: job.id, status: "crawling" });
  await expire(leaseKey(job.id));
  expect(await rpc("store_start_crawl", { ...startArgs(c!), p_verify_only: true })).toBeNull();
});

it("refuses a late start after waiting on the job and preserves a live queue item while its job lease is busy", async () => {
  const job = await queued();
  const c = await claim([slot()]);
  const args = startArgs(c!);
  const before = await position(job.id);
  const held = await holdTransaction(`select key from public.kv where key = '${jobKey(job.id)}' for update`);
  const deadline = await dbNow() + 450;
  const late = rpc("store_start_crawl", { ...args, p_latest_start_ms: deadline });
  try {
    await waiterOf(held.pid);
    await query(`select pg_sleep_until(to_timestamp(${deadline} / 1000.0))`);
  } finally {
    await held.release();
  }
  expect(await late).toBeNull();
  expect(await owner(leaseKey(job.id))).toBe("");
  const busy = await store.acquireLease(leaseKey(job.id), 60);
  expect(await rpc("store_start_crawl", args)).toBeNull();
  expect(await owner(leaseKey(job.id))).toBe(busy);
  expect(await position(job.id)).toBe(before);
  expect(await store.get(jobKey(job.id))).toStrictEqual(job);
  expect(await store.releaseLease(leaseKey(job.id), busy!)).toBe(true);
  expect(await rpc("store_start_crawl", args)).toMatchObject({ id: job.id, version: 2, status: "crawling" });
}, 15_000);

it("cleans ineligible work without leasing idle slots and enforces the original age for legacy queue rows", async () => {
  const missing = candidate().p_job;
  await store.enqueue(queue, missing.id, 600);
  const ready = await queued();
  await store.set(jobKey(ready.id), { ...ready, status: "ready" }, 600);
  const expired = await queued();
  await query(`update public.queue set expires_at = now() where queue = '${queue}' and item_id = '${expired.id}'`);
  const key = slot();
  expect(await claim([key])).toBeNull();
  for (const job of [missing, ready, expired]) expect(await position(job.id)).toBe("");
  expect(await owner(key)).toBe("");

  const legacy = candidate().p_job;
  await store.set(jobKey(legacy.id), { ...legacy, queuedAt: undefined, createdAt: Date.now() - 130_000 }, 600);
  await store.enqueue(queue, legacy.id, 600);
  const c = await claim([key]);
  expect(c!.itemId).toBe(legacy.id);
  expect(await rpc("store_start_crawl", startArgs(c!))).toBeNull();
  expect(await position(legacy.id)).toBe("");
  expect(await owner(leaseKey(legacy.id))).toBe("");
  expect(await store.releaseLease(key, c!.token)).toBe(true);
  expect(await claim([key])).toBeNull();
});

it("two Supabase dispatchers contact the fixture only once after a lost claim and a normal redispatch", async () => {
  const host = "bakery.fixture.test";
  const server = await serveGatedSites({ [host]: bakery }, []);
  const env = { CRAWL_MAX_CONCURRENT: "1" };
  const a = testDeps({ store: createSupabaseStore(first), env });
  const b = testDeps({ store, env });
  const dispatch = (d: typeof a) => dispatchQueued(d, { startedAt: d.clock() });
  try {
    const origin = server.origin(host);
    const result = await startCrawlJob(a, origin);
    if (!result.ok) throw new Error("Missing admission");
    ids.add(result.job.id);
    await loseReply("store_claim_crawl", claimArgs([slotKey(0)]));
    expect(await startCrawlJob(b, origin)).toEqual({ ok: true, job: result.job, created: false });
    expect(await dispatch(b)).toBe(0);
    expect(server.requests).toHaveLength(0);
    await expire(slotKey(0));
    expect((await Promise.all([dispatch(a), dispatch(b)])).toSorted()).toEqual([0, 1]);
    await Promise.all([a.settle(), b.settle()]);
    expect([...a.errors, ...b.errors]).toEqual([]);
    expect(server.requests.filter(r => r.path === "/")).toHaveLength(1);
    expect(await store.get(jobKey(result.job.id))).toMatchObject({ status: "ready" });
    expect(await position(result.job.id)).toBe("");
    expect(await owner(slotKey(0))).toBe("");
    expect(await owner(leaseKey(result.job.id))).toBe("");
    expect(await dispatch(b)).toBe(0);
  } finally {
    await Promise.all([a.settle(), b.settle()]);
    await server.close();
  }
}, 30_000);
