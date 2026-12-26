import { getJob, jobTtl, originAliasKey, proposeCrawl, type CrawlJob, type JobDeps, type StartOptions } from "@/lib/crawl/jobs";
import { runCrawl } from "@/lib/crawl/worker";
import { DECISION_WAIT_LIMIT_MS, nextUtcMidnight, shortHash, ttlUntil, utcDay } from "@/lib/fetch/limits";
import type { ServerDeps } from "@/lib/server/runtime";
import { beforeDeadline, TIMED_OUT } from "@/lib/fetch/timers";
import type { CrawlAlias } from "@/lib/store/types";

/**
 * Global crawl capacity (phase-3.md "Capacity"):
 * - CRAWL_MAX_CONCURRENT slots, each a Store lease `crawl-slot:<n>` with the
 *   crawl lease TTL, so a crashed worker's slot frees itself;
 * - the Store queue `crawl-queue`, whose items live QUEUE_MAX_WAIT_S;
 * - a daily counter of distinct input origins against CRAWL_MAX_HOSTS_PER_DAY.
 */
export { CRAWL_QUEUE } from "@/lib/store/types";
export const slotKey = (n: number) => `crawl-slot:${n}`;

export type StartCrawlResult =
  | { readonly ok: true; readonly job: CrawlJob; readonly created: boolean }
  | { readonly ok: false; readonly code: "daily_limit" | "home_unavailable"; readonly retryAt: number }
  | { readonly ok: false; readonly code: "counting" };

/** Publish the alias only with a counted, queued job. An alias conflict requires a fresh policy decision. */
export async function startCrawlJob(deps: JobDeps, inputOrigin: string, o: StartOptions = {}): Promise<StartCrawlResult> {
  const { config, clock, store } = deps;
  const deadline = o.deadline ?? Infinity;
  for (let attempt = 0; attempt < 5; attempt++) {
    if (clock() >= deadline) throw new Error("Admission timed out");
    const proposal = await proposeCrawl(deps, inputOrigin, o);
    const now = clock();
    if (now >= deadline) throw new Error("Admission timed out");
    if ("current" in proposal) {
      if (proposal.retryAt !== undefined) return { ok: false, code: "home_unavailable", retryAt: proposal.retryAt };
      return { ok: true, job: proposal.current, created: false };
    }
    const { job, expected, fallback } = proposal;
    const day = utcDay(now);
    const midnight = nextUtcMidnight(now);
    const waitMs = Math.min(DECISION_WAIT_LIMIT_MS, deadline - now, midnight - now);
    const end = Date.now() + waitMs;
    let decision;
    try {
      decision = await beforeDeadline(store.admitCrawl({
        job, expected, aliasTtl: config.crawlCacheTtlS, jobTtl: jobTtl(config), queueTtl: config.queueMaxWaitS,
        count: {
          marker: `crawl-origin-day:${day}:${shortHash(inputOrigin)}`, counter: `crawl-origins:${day}`,
          limit: config.crawlMaxHostsPerDay, endsAt: midnight, ttlSeconds: ttlUntil(midnight, now), waitMs, deadline: now + waitMs,
        },
      }), waitMs);
    } catch (error) {
      // Only a committed transaction can expose this exact new ID under the origin.
      const left = Math.min(end - Date.now(), deadline - clock());
      if (left <= 0) throw error;
      const proof = await beforeDeadline(Promise.all([
        store.get<CrawlAlias>(originAliasKey(inputOrigin)), getJob(store, job.id),
      ]), left);
      if (proof === TIMED_OUT || proof[0]?.jobId !== job.id || proof[1]?.id !== job.id || proof[1].inputOrigin !== inputOrigin) throw error;
      decision = "admitted";
    }
    if (decision === TIMED_OUT || clock() >= deadline) throw new Error("Admission unconfirmed");
    if (decision === "conflict") continue;
    if (decision === "admitted") return { ok: true, job, created: true };
    if (fallback) return { ok: true, job: fallback, created: false };
    return decision === "refused" ? { ok: false, code: "daily_limit", retryAt: midnight } : { ok: false, code: "counting" };
  }
  throw new Error("Too much crawl contention");
}

/** The routes' `maxDuration` (seconds). Route files repeat the literal 60, which Next.js needs statically. */
export const MAX_DURATION_S = 60;
/** Time kept free after a crawl's budget, for the final writes and the response. */
export const START_MARGIN_MS = 10_000;

/** The function invocation that runs a dispatch; background work started in it ends with it. */
export interface Invocation {
  /** When the request that started this invocation arrived (deps.clock()). */
  readonly startedAt: number;
}

/** Never begin queue work or compute a deadline without a valid start time. */
export function beginInvocation(deps: ServerDeps): Invocation | null {
  try {
    const startedAt = deps.clock();
    if (!Number.isFinite(startedAt)) return null;
    const invocation = { startedAt };
    deps.waitUntil(dispatchQueued(deps, invocation));
    return invocation;
  } catch {
    return null;
  }
}

/**
 * True when this invocation has time left for a whole crawl: elapsed time plus
 * CRAWL_BUDGET_MS plus START_MARGIN_MS fits in MAX_DURATION_S. A worker that
 * finishes late in its invocation therefore leaves the next job queued for the
 * next request's own dispatch.
 */
export function hasTimeForCrawl(deps: Pick<ServerDeps, "config" | "clock">, invocation: Invocation): boolean {
  return deps.clock() - invocation.startedAt + deps.config.crawlBudgetMs + START_MARGIN_MS <= MAX_DURATION_S * 1000;
}

/** Reserve each worker in one operation. An unconfirmed reservation stays on its original queue row. */
export async function dispatchQueued(deps: ServerDeps, invocation: Invocation): Promise<number> {
  const keys = Array.from({ length: deps.config.crawlMaxConcurrent }, (_, n) => slotKey(n));
  const latestStart = invocation.startedAt + MAX_DURATION_S * 1000 - START_MARGIN_MS - deps.config.crawlBudgetMs;
  let started = 0;
  while (started < keys.length && deps.clock() <= latestStart) {
    const claim = await deps.store.claimCrawl(keys, deps.config.crawlLeaseTtlS);
    if (!claim) break;
    if (deps.clock() > latestStart) {
      await deps.store.releaseLease(claim.leaseKey, claim.token);
      break;
    }
    deps.waitUntil(runCrawl(claim, latestStart, {
      store: deps.store, config: deps.config, clock: deps.clock, fetch: deps.fetch, score: deps.score,
      onFinish: async ran => {
        // A failed start must not immediately retry a still-queued item in a loop.
        if (!ran) return;
        if (hasTimeForCrawl(deps, invocation) || !deps.kick) await dispatchQueued(deps, invocation).catch(() => 0);
        else await deps.kick().catch(() => undefined);
      },
    }));
    started++;
  }
  return started;
}
