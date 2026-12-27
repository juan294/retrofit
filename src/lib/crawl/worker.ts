import { visitorTexts } from "../analysis/texts";
import { CrawlClockError, HomeAddressError, HomeUnavailable, InvalidRedirect, NotPublicError, RobotsBlocked, RobotsUnavailable, TooManyRedirects } from "../fetch/errors";
import { crawlSite, LeaseLost } from "../fetch/crawl";
import type { FetchContext } from "../fetch/http";
import type { LeasedClaim } from "../store/types";
import type { Snapshot } from "../snapshot/types";
import { claimDestination, getJob, jobTtl, leaseKey, updateJob, type CrawlFailure, type CrawlJob, type JobDeps } from "./jobs";

export interface WorkerDeps<R = unknown> extends JobDeps {
  readonly fetch: FetchContext;
  /** Computes the score stored on a ready job (Phase 3). */
  readonly score?: (snapshot: Snapshot) => R;
  /** Runs after the worker finishes, whatever the outcome (Phase 3 dispatches queued jobs here). */
  readonly onFinish?: (ran: boolean) => Promise<void>;
}

export type WorkerOutcome = "ready" | "failed" | "joined" | "lease-lost" | "busy" | "skipped";

export function failureFor(e: unknown): CrawlFailure {
  if (e instanceof HomeUnavailable) return { code: e.code, message: visitorTexts.homeUnavailable, retryAt: e.retryAt.toISOString() };
  if (e instanceof HomeAddressError || e instanceof TooManyRedirects || e instanceof InvalidRedirect) return { code: "home_address", message: visitorTexts.homeAddress };
  if (e instanceof CrawlClockError) return { code: e.code, message: visitorTexts.unavailable };
  if (e instanceof RobotsBlocked) return { code: "robots_blocked", message: visitorTexts.robotsBlocked };
  if (e instanceof RobotsUnavailable) return { code: "robots_unavailable", message: "Retrofit could not read this site's robots rules, so it stopped.", retryAt: e.retryAt.toISOString() };
  if (e instanceof NotPublicError) return { code: "not_public", message: visitorTexts.notPublic };
  return { code: "crawl_error", message: visitorTexts.crawlError };
}

/**
 * Runs one crawl job under a lease. Every write is fenced: it happens only
 * while this worker's lease token is valid and the job version is the one
 * this worker last wrote.
 */
export async function runCrawl<R>(claim: LeasedClaim, latestStart: number, deps: WorkerDeps<R>): Promise<WorkerOutcome> {
  const { itemId: jobId, token: owned } = claim;
  const ttl = deps.config.crawlLeaseTtlS;
  const key = leaseKey(jobId);
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  try {
    const initial = await getJob(deps.store, jobId);
    if (!initial || initial.status !== "queued" || deps.clock() > latestStart) return "skipped";
    const start = {
      ...claim, latestStart, version: initial.version, ttlSeconds: ttl,
      jobTtl: jobTtl(deps.config), maxAgeSeconds: deps.config.queueMaxWaitS,
    };
    // A lost reply permits one read of the exact transition, never a second start.
    let job = await deps.store.startCrawl(start).catch(() => deps.store.startCrawl(start, true));
    if (!job) return "busy";
    const now = deps.clock();
    if (now > latestStart || !job.leaseExpiresAt || now >= job.leaseExpiresAt) return "lease-lost";
    const interval = Math.max(1, Math.floor((ttl * 1000) / 3));
    // A delayed reply may leave less time than the first heartbeat or the crawl itself.
    const required = Math.max(interval, deps.config.crawlBudgetMs);
    if (job.leaseExpiresAt - now < required) {
      const [slot, lease] = await Promise.all([claim.leaseKey, key].map(k => deps.store.renewLease(k, owned, ttl)));
      if (!slot || !lease || deps.clock() > latestStart || now + ttl * 1000 - deps.clock() < required) return "lease-lost";
    }
    heartbeat = setInterval(() => {
      deps.store.renewLease(claim.leaseKey, owned, ttl).catch(() => false);
    }, interval);

    /** Renews the lease and records progress; false when this worker no longer owns the job. */
    const write = async (patch: Partial<CrawlJob>): Promise<boolean> => {
      if (!job || !(await deps.store.renewLease(key, owned, ttl))) return false;
      job = await updateJob(deps, job, { leaseExpiresAt: deps.clock() + ttl * 1000, ...patch });
      return job !== null;
    };

    // A terminal write checks the lease and commits any private result in the same transaction.
    async function finish(status: "ready" | "joined" | "failed", patch: Partial<CrawlJob>): Promise<WorkerOutcome> {
      if (!job) return "lease-lost";
      const next = { ...job, ...patch, status, step: status, version: job.version + 1, updatedAt: deps.clock(), leaseExpiresAt: undefined };
      try {
        return await deps.store.finishCrawl(next, owned, jobTtl(deps.config)) ? status : "lease-lost";
      } catch (error) {
        // A missing acknowledgement can follow a commit. Never turn that success into a failure.
        const actual = await getJob(deps.store, jobId);
        if (actual?.version === next.version && actual.status === status && actual.updatedAt === next.updatedAt) return status;
        if (actual?.version !== job.version || actual.status !== "crawling") return "lease-lost";
        throw error;
      }
    }

    let joinedTo: string | null = null;
    let snapshot: Snapshot | null;
    let score: R | undefined;
    try {
      snapshot = await crawlSite(initial.inputOrigin, {
        config: deps.config,
        fetch: deps.fetch,
        clock: deps.clock,
        hooks: {
          afterHome: async (host) => {
            // Prove the lease is still ours before touching the shared destination alias.
            if (!(await write({ step: "claim" }))) throw new LeaseLost();
            joinedTo = await claimDestination(deps, jobId, host, initial.rereadHosts);
            if (joinedTo) return false;
            if (!(await write({ destinationHost: host, step: "probes" }))) throw new LeaseLost();
            return true;
          },
          progress: (step) => write({ step }),
        },
      });
      if (snapshot) score = deps.score?.(snapshot);
    } catch (e) {
      if (e instanceof LeaseLost) return "lease-lost";
      return await finish("failed", { failure: failureFor(e) });
    }
    // A failure to confirm the final write is not a crawl failure. Leave it for the next reader.
    if (!snapshot) return await finish("joined", { joinedTo: joinedTo ?? undefined });
    return await finish("ready", { snapshot, score });
  } finally {
    clearInterval(heartbeat);
    if (heartbeat) await deps.store.releaseLease(key, owned).catch(() => false);
    await deps.store.releaseLease(claim.leaseKey, owned).catch(() => false);
    await deps.onFinish?.(heartbeat !== undefined);
  }
}
