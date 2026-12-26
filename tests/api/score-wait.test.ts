import { afterEach, describe, expect, it, vi } from "vitest";
import { CRAWL_QUEUE } from "@/lib/analysis/capacity";
import { handleScore } from "@/lib/api/score";
import { newApiKey } from "@/lib/billing/api-keys";
import { jobKey, originAliasKey, updateJob, type CrawlJob } from "@/lib/crawl/jobs";
import { clientIdFor, clientWindow } from "@/lib/fetch/limits";
import { countReads } from "@/lib/store/counting";
import { fakeClock, holdAllSlots, scoreRequest, testDeps, TEST_ACCOUNT, type TestDeps } from "../helpers/server-deps";

const origin = "https://bakery.example.com";
const query = `?url=${encodeURIComponent(origin)}`;
const score = { scoreVersion: "score/v2", score: 62 };
const isJob = (key: string) => key.startsWith("crawl-job:");

afterEach(() => {
  vi.useRealTimers();
});

/** Count just the caller and its dispatches. Fixture setup and simulated worker writes use the original store. */
async function measure(d: TestDeps, auth?: string) {
  const meter = countReads(d.store, isJob);
  const started = d.clock();
  const response = await handleScore(scoreRequest(query, { auth }), { ...d, store: meter.store });
  const elapsed = d.clock() - started;
  await d.settle();
  expect(d.errors).toEqual([]);
  expect(response.headers.get("access-control-allow-origin")).toBe("*");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-type")).toBe("application/json");
  expect(response.headers.get("set-cookie")).toBeNull();
  const body: unknown = await response.json();
  expect(JSON.stringify(body)).not.toMatch(/analysisId|retrofit_visitor|\/r\/|\/p\/|[0-9a-f]{32}/);
  return { status: response.status, retry: response.headers.get("retry-after"), body, elapsed, reads: meter.reads(), operations: meter.operations() };
}

async function queued(wait?: number, startedAt?: number) {
  const time = fakeClock(startedAt);
  const start = time.now();
  const reads: number[] = [];
  const d = testDeps({
    clock: time.clock,
    sleep: async (ms) => time.advance(ms),
    instrument: (op, key) => {
      if (op === "get" && isJob(key)) reads.push(time.now() - start);
    },
  });
  await holdAllSlots(d);
  return { time, reads, d: { ...d, config: { ...d.config, scoreWaitMs: wait ?? d.config.scoreWaitMs } } };
}

const running = {
  status: 202,
  retry: "20",
  body: { status: "running", retryAfterSeconds: 20, message: "The score is still running. Call again in 20 seconds with the same URL." },
};

function delayJobReads(d: TestDeps, delay: () => void) {
  const store = {
    ...d.store,
    async get<T>(key: string) {
      if (isJob(key)) delay();
      return d.store.get<T>(key);
    },
  };
  return { ...d, store };
}

describe("GET /api/score wait budget", () => {
  it("uses 16 reads for a full queue through 25 seconds, including the final check", async () => {
    const { d, reads } = await queued();
    expect(d.backing.leases.size).toBe(8);
    const result = await measure(d);
    // One client count, one alias lookup, one admission and two dispatch claims in addition to the job reads.
    expect(result).toEqual({ ...running, elapsed: 25_000, reads: 16, operations: 21 });
    expect(reads).toEqual([0, 250, 750, 1750, 3750, 5750, 7750, 9750, 11750, 13750, 15750, 17750, 19750, 21750, 23750, 25000]);
    expect(d.backing.queues.get(CRAWL_QUEUE)).toHaveLength(1);
    expect([...d.backing.windows.values()].map((w) => w.count)).toEqual([1, 1]);
  });

  it("uses the same queue slots and deadline with 80 ms job reads", async () => {
    const { d, reads, time } = await queued();
    const result = await measure(delayJobReads(d, () => time.advance(80)));
    expect(result).toEqual({ ...running, elapsed: 25_000, reads: 16, operations: 21 });
    expect(reads.slice(0, 4)).toEqual([80, 330, 830, 1830]);
    expect(reads.slice(-2)).toEqual([23_830, 25_000]);
  });

  it("reports queue expiry during a repeat without replacing the original job", async () => {
    const { d, time } = await queued(0);
    expect(await measure(d)).toMatchObject(running);
    time.advance(119_600);
    const repeated = await measure({ ...d, config: { ...d.config, scoreWaitMs: 1000 } });
    expect(repeated).toMatchObject({ status: 503, body: { error: "queue_expired", retryAfterSeconds: 120 }, retry: "120", elapsed: 750 });
    expect([...d.backing.values.keys()].filter(isJob)).toHaveLength(1);
  });

  it("does one immediate read at zero wait and reuses a ready report without a second charge", async () => {
    const { d } = await queued(0);
    expect(await measure(d)).toMatchObject({ ...running, elapsed: 0, reads: 1 });
    const id = await d.store.claimNext(CRAWL_QUEUE);
    const job = await d.store.get<CrawlJob>(jobKey(id!));
    await updateJob(d, job!, { status: "ready", score });
    expect(await measure(d)).toMatchObject({ status: 200, retry: null, body: { status: "ready", ...score }, elapsed: 0, reads: 1 });
    expect([...d.backing.windows.values()].map((w) => w.count)).toEqual([1, 1]);
  });

  it.each([
    { active: 0, ready: 500, wait: 1999, latency: 0, expected: [0, 250, 500] },
    { active: 750, ready: 1250, wait: 1999, latency: 0, expected: [0, 250, 750, 1000, 1250] },
    { active: 1750, ready: 1999, wait: 1999, latency: 0, expected: [0, 250, 750, 1750, 1999] },
    { active: 0, ready: 1000, wait: 1000, latency: 80, expected: [80, 330, 580, 830, 1000] },
  ])("returns a score at $ready ms with active polling from $active ms and $latency ms reads", async ({ active, ready, wait, latency, expected }) => {
    const { d, reads, time } = await queued(wait);
    const start = time.now();
    const store = {
      ...d.store,
      async get<T>(key: string) {
        if (isJob(key)) {
          time.advance(latency);
          const job = d.backing.values.get(key)!.value as CrawlJob;
          const elapsed = time.now() - start;
          if (elapsed >= ready) await updateJob(d, job, { status: "ready", score });
          else if (elapsed >= active && job.status === "queued") await updateJob(d, job, { status: "crawling" });
        }
        return d.store.get<T>(key);
      },
    };
    expect(await measure({ ...d, store })).toMatchObject({
      status: 200, retry: null, body: { status: "ready", ...score }, elapsed: ready, reads: expected.length, operations: expected.length + 5,
    });
    expect(reads).toEqual(expected);
  });

  it.each([
    ["ready", 0], ["failed", 0], ["ready", 40], ["failed", 40],
  ] as const)("follows a join and returns the destination's %s answer with %i ms reads", async (status, latency) => {
    const { d, time } = await queued();
    const sleep = async (ms: number) => {
      time.advance(ms);
      const [item] = d.backing.queues.get(CRAWL_QUEUE)!;
      const job = await d.store.get<CrawlJob>(jobKey(item!.itemId));
      const state = status === "ready" ? { score } : { failure: { code: "robots_blocked", message: "blocked" } };
      const target = { ...job!, id: "target", status, ...state };
      await d.store.set(jobKey(target.id), target, 60);
      await updateJob(d, job!, { status: "joined", joinedTo: target.id });
    };
    const expected = status === "ready" ? { status: 200, body: { status: "ready", ...score } } : { status: 422, body: { error: "robots_blocked" } };
    const result = await measure(delayJobReads({ ...d, sleep }, () => time.advance(latency)));
    expect(result).toMatchObject({ ...expected, retry: null, elapsed: 250 + 2 * latency, reads: 3, operations: 8 });
  });

  it("charges admission time to the same budget and skips a queued slot missed during a read", async () => {
    const { d, reads, time } = await queued(1500);
    const store = {
      ...d.store,
      async get<T>(key: string) {
        const value = await d.store.get<T>(key);
        if (key === originAliasKey(origin)) time.advance(200);
        if (isJob(key) && reads.length === 1) time.advance(300);
        return value;
      },
    };
    expect(await measure({ ...d, store })).toMatchObject({ ...running, elapsed: 1500 });
    expect(reads).toEqual([200, 950, 1500]);
  });

  it("does no work for an invalid key except the general arrival dispatch", async () => {
    const { d } = await queued();
    expect(await measure(d, "Bearer rk_retrofit_bad")).toMatchObject({ status: 401, body: { error: "invalid_key" }, reads: 0, operations: 1, elapsed: 0 });
    expect(d.backing.windows.size).toBe(0);
  });

  it("recomputes the network and hour when a key lookup spans UTC midnight", async () => {
    const { d, time } = await queued(500, Date.parse("2026-12-25T23:59:59.900Z"));
    const { key, stored } = newApiKey();
    await d.accounts.ensureProfile(TEST_ACCOUNT.userId);
    await d.accounts.createApiKey(TEST_ACCOUNT.userId, stored);
    const accounts = {
      ...d.accounts,
      async findApiKeyAccount(hash: string) {
        const owner = await d.accounts.findApiKeyAccount(hash);
        time.advance(200);
        return owner;
      },
    };
    const result = await measure({ ...d, accounts }, `Bearer ${key}`);
    const now = time.now();
    const id = clientIdFor("198.51.100.9", d.config, now);
    const bucket = clientWindow(now).bucket;
    expect([...d.backing.windows.keys()]).toEqual([`client-window:${id}:${bucket}`, `client-window:account-${TEST_ACCOUNT.userId}:${bucket}`, "crawl-origins:2026-12-26"]);
    expect(result).toMatchObject({ ...running, elapsed: 500 });
  });

  it("expires during key lookup and a late authorized answer never starts a count or crawl", async () => {
    vi.useFakeTimers();
    const d = testDeps({ env: { SCORE_WAIT_MS: "500" } });
    await holdAllSlots(d);
    const { key, stored } = newApiKey();
    await d.accounts.ensureProfile(TEST_ACCOUNT.userId);
    await d.accounts.createApiKey(TEST_ACCOUNT.userId, stored);
    const accounts = {
      ...d.accounts,
      async findApiKeyAccount(hash: string) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        return d.accounts.findApiKeyAccount(hash);
      },
    };
    const result = measure({ ...d, accounts }, `Bearer ${key}`);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await result).toMatchObject({ status: 503, body: { error: "unavailable" }, retry: "120", elapsed: 500, reads: 0, operations: 1 });
    expect(d.backing.windows.size).toBe(0);
    expect(d.backing.values.has(originAliasKey(origin))).toBe(false);
  });

  it("never creates a job when the alias lookup resolves after expiry", async () => {
    vi.useFakeTimers();
    const d = testDeps({ env: { SCORE_WAIT_MS: "500" } });
    await holdAllSlots(d);
    const store = {
      ...d.store,
      async get<T>(key: string) {
        if (key === originAliasKey(origin)) await new Promise((resolve) => setTimeout(resolve, 600));
        return d.store.get<T>(key);
      },
    };
    const result = measure({ ...d, store });
    await vi.advanceTimersByTimeAsync(1200);
    expect(await result).toMatchObject({ status: 503, body: { error: "unavailable" }, retry: "120", elapsed: 500, reads: 0 });
    expect(d.backing.values.has(originAliasKey(origin))).toBe(false);
    expect(d.backing.queues.get(CRAWL_QUEUE) ?? []).toEqual([]);
  });

  it("returns running for an admitted job even when its dispatch stalls", async () => {
    vi.useFakeTimers();
    const d = testDeps({ env: { SCORE_WAIT_MS: "500" } });
    await holdAllSlots(d);
    const claim = d.store.claimCrawl;
    let claims = 0;
    d.store.claimCrawl = async (...args) => {
      if (++claims === 2) await new Promise((resolve) => setTimeout(resolve, 600));
      return claim(...args);
    };
    const result = measure(d);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await result).toMatchObject({ ...running, elapsed: 500, reads: 0 });
    expect(claims).toBe(2);
    expect(d.backing.queues.get(CRAWL_QUEUE)).toHaveLength(1);
  });

  it("uses the last confirmed state on a repeat when dispatch does not reply in time", async () => {
    vi.useFakeTimers();
    const d = testDeps({ env: { SCORE_WAIT_MS: "500" } });
    await holdAllSlots(d);
    expect(await measure({ ...d, config: { ...d.config, scoreWaitMs: 0 } })).toMatchObject(running);
    const claim = d.store.claimCrawl;
    let claims = 0;
    d.store.claimCrawl = async (...args) => {
      if (++claims === 2) await new Promise(resolve => setTimeout(resolve, 600));
      return claim(...args);
    };
    const repeated = measure(d);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await repeated).toMatchObject({ ...running, elapsed: 500, reads: 1 });
    expect(d.backing.queues.get(CRAWL_QUEUE)).toHaveLength(1);
  });

  it.each([2, 3])("stops waiting for a stalled body on poll %i and ignores its late score", async (stalled) => {
    vi.useFakeTimers();
    const d = testDeps({ env: { SCORE_WAIT_MS: "500" } });
    await holdAllSlots(d);
    let polls = 0;
    const store = {
      ...d.store,
      async get<T>(key: string) {
        const value = await d.store.get<T>(key);
        if (!isJob(key) || ++polls !== stalled) return value;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            setTimeout(() => {
              controller.enqueue(new TextEncoder().encode(JSON.stringify({ ...value, status: "ready", score })));
              controller.close();
            }, 400);
          },
        });
        return await new Response(body).json() as T;
      },
    };
    const result = measure({ ...d, store });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toMatchObject({ ...running, elapsed: 500, reads: stalled });
    expect(polls).toBe(stalled);
  });
});

it.each(["countOnce", "admitCrawl"] as const)("a late %s cannot create work after caller timeout", async stage => {
  vi.useFakeTimers();
  const d = testDeps({ env: { SCORE_WAIT_MS: "500" } });
  await holdAllSlots(d);
  const delayed = new Proxy(d.store, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== stage) return value;
      return async (...args: unknown[]) => {
        await new Promise(resolve => setTimeout(resolve, 600));
        return value.apply(target, args);
      };
    },
  });
  const result = measure({ ...d, store: delayed });
  await vi.advanceTimersByTimeAsync(1200);
  expect(await result).toMatchObject({ status: 503, elapsed: 500 });
  expect(d.backing.windows.size).toBe(stage === "countOnce" ? 0 : 1);
  expect(d.backing.values.has(originAliasKey(origin))).toBe(false);
  expect(d.backing.queues.get(CRAWL_QUEUE) ?? []).toHaveLength(0);
});

it("a confirmed queued repeat also fits the 16-read budget", async () => {
  const { d } = await queued();
  expect(await measure({ ...d, config: { ...d.config, scoreWaitMs: 0 } })).toMatchObject(running);
  expect(await measure(d)).toMatchObject({ ...running, elapsed: 25_000, reads: 16, operations: 20 });
});

it("an active repeat still sees a score ready at 350 ms after 200 ms dispatch and 80 ms reads", async () => {
  const { d, time } = await queued(500);
  expect(await measure({ ...d, config: { ...d.config, scoreWaitMs: 0 } })).toMatchObject(running);
  const id = await d.store.claimNext(CRAWL_QUEUE);
  const job = await d.store.get<CrawlJob>(jobKey(id!));
  const active = await updateJob(d, job!, { status: "crawling", step: "home" });
  const began = time.now();
  let claims = 0;
  const store = {
    ...d.store,
    async claimCrawl(...args: Parameters<typeof d.store.claimCrawl>) {
      if (++claims === 2) time.advance(200);
      return d.store.claimCrawl(...args);
    },
    async get<T>(key: string) {
      if (isJob(key)) {
        time.advance(80);
        if (time.now() - began >= 350) await updateJob(d, active!, { status: "ready", score });
      }
      return d.store.get<T>(key);
    },
  };
  expect(await measure({ ...d, store })).toMatchObject({ status: 200, elapsed: 360, reads: 2 });
});
