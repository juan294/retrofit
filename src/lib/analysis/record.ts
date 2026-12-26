import { randomBytes } from "node:crypto";
import type { Config } from "@/lib/config";
import { homeRetryAt, legacyHomeFailure, isQueueExpired, readJobMarkingStale, type CrawlFailure, type CrawlJob, type JobDeps } from "@/lib/crawl/jobs";
import type { Snapshot } from "@/lib/snapshot/types";
import type { Store } from "@/lib/store/types";
import { setAccountAnalysisHost } from "./account-list";
import { COUNTING_RETRY_S, visitorFailure, visitorTexts } from "./texts";

/**
 * A visitor-owned analysis. It links one visitor (by cookie hash) to a shared
 * crawl job. When the job is ready, the analysis copies the snapshot and score,
 * so the preview survives the 24 h crawl cache until the analysis expires.
 */
export type AnalysisStatus = "queued" | "crawling" | "ready" | "failed" | "expired";

export interface Analysis<R = unknown> {
  readonly version: number;
  readonly id: string;
  readonly ownerHash: string;
  /**
   * The account the analysis is attached to: set at creation for a signed-in visitor, or when the
   * visitor signs in (src/lib/analysis/owner.ts). Absent on anonymous and older records.
   */
  readonly accountId?: string;
  readonly jobId: string;
  /** Absent on analyses created before private result registration. */
  readonly privateHops?: number;
  readonly jobFailure?: CrawlFailure;
  readonly inputOrigin: string;
  readonly createdAt: number;
  /** createdAt + ANALYSIS_TTL_S. */
  readonly expiresAt: number;
  /** The ready job's updatedAt, for the report's cachedUntil. */
  readonly readyAt?: number;
  readonly snapshot?: Snapshot;
  readonly score?: R;
}

export interface VisitorFailure {
  readonly code: string;
  readonly message: string;
  readonly retryAt?: string;
  readonly retryAfterSeconds?: number;
}

export interface AnalysisView<R = unknown> {
  readonly status: AnalysisStatus;
  readonly step: string;
  readonly failure?: VisitorFailure;
  /** The analysis as now stored (with the copied snapshot and score once ready). */
  readonly analysis: Analysis<R>;
}

/** Expired analyses stay readable this long, so the visitor sees "expired on <date>" instead of a 404. */
export const EXPIRED_GRACE_S = 7 * 24 * 3600;
const ID = /^[0-9a-f]{32}$/;

export const analysisKey = (id: string) => `analysis:${id}`;

export function isAnalysisId(id: string): boolean {
  return ID.test(id);
}

export function newAnalysisId(): string {
  return randomBytes(16).toString("hex");
}

export function storeTtl(a: Pick<Analysis, "expiresAt">, now: number): number {
  return Math.max(1, Math.ceil((a.expiresAt + EXPIRED_GRACE_S * 1000 - now) / 1000));
}

export async function createAnalysis(
  deps: { store: Store; config: Config; clock: () => number },
  o: { ownerHash: string; jobId: string; inputOrigin: string; accountId?: string },
): Promise<Analysis> {
  const now = deps.clock();
  const analysis: Analysis = {
    version: 1,
    id: newAnalysisId(),
    ownerHash: o.ownerHash,
    ...(o.accountId ? { accountId: o.accountId } : {}),
    jobId: o.jobId,
    inputOrigin: o.inputOrigin,
    createdAt: now,
    expiresAt: now + deps.config.analysisTtlS * 1000,
  };
  let registered: Analysis | null;
  try {
    registered = await deps.store.registerAnalysis(analysis, storeTtl(analysis, now));
  } catch (error) {
    // Registration may have committed. Verify this exact private ID before acknowledging it.
    registered = await getAnalysis(deps.store, analysis.id);
    if (!registered || registered.id !== analysis.id || registered.ownerHash !== analysis.ownerHash
      || registered.accountId !== analysis.accountId || registered.inputOrigin !== analysis.inputOrigin
      || registered.expiresAt !== analysis.expiresAt) throw error;
  }
  if (!registered) throw new Error("Analysis registration failed");
  return registered;
}

export async function getAnalysis<R = unknown>(store: Store, id: string): Promise<Analysis<R> | null> {
  return store.get<Analysis<R>>(analysisKey(id));
}

/** The life of an account's analysis list (account-list.ts): every analysis it lists has left the Store by then. */
export const accountListTtl = (config: Pick<Config, "analysisTtlS">): number => config.analysisTtlS + EXPIRED_GRACE_S;

/** The host an analysis scored (its snapshot's host, after redirects), or before the score exists the typed origin's host. */
export function analysisHost(analysis: Pick<Analysis, "inputOrigin" | "snapshot">): string {
  const scored = (analysis.snapshot as { host?: unknown } | undefined)?.host;
  return typeof scored === "string" ? scored : new URL(analysis.inputOrigin).host;
}

export function isExpired(a: Pick<Analysis, "expiresAt">, now: number): boolean {
  return now >= a.expiresAt;
}

function failureView(f: CrawlFailure | undefined): VisitorFailure {
  if (f?.code === "home_unavailable" && homeRetryAt(f) === null) return { code: "unavailable", message: visitorTexts.unavailable };
  if (f?.code === "counting") return { code: f.code, message: visitorTexts.counting, retryAfterSeconds: COUNTING_RETRY_S };
  const code = f?.code ?? "unavailable";
  const retryAt = f?.retryAt ? new Date(f.retryAt) : undefined;
  const valid = retryAt && !Number.isNaN(retryAt.getTime()) ? retryAt : undefined;
  return { code, message: visitorFailure(code, { retryAt: valid }), ...(valid ? { retryAt: valid.toISOString() } : {}) };
}

/** Resolve only the owned record in hand. A missing copy belongs to the status reader. */
export function copiedView<R>(analysis: Analysis<R>, now: number): AnalysisView<R> | null {
  if (!Number.isFinite(now) || !Number.isFinite(analysis.expiresAt)) throw new Error("Cannot verify report expiry");
  if (isExpired(analysis, now)) {
    return { status: "expired", step: "expired", failure: { code: "expired", message: visitorTexts.expired(new Date(analysis.expiresAt)) }, analysis };
  }
  if (analysis.jobFailure) return { status: "failed", step: "failed", failure: failureView(analysis.jobFailure), analysis };
  if (analysis.snapshot !== undefined) {
    const failure = legacyHomeFailure(analysis.snapshot, analysis.readyAt ?? analysis.createdAt);
    if (failure) return { status: "failed", step: "failed", failure: failureView(failure), analysis };
    return { status: "ready", step: "ready", analysis };
  }

  return null;
}

/** A poll reads at most one job. A one-shot reader follows the same bounded chain to completion. */
export async function readAnalysisView<R>(
  deps: JobDeps, analysis: Analysis<R>, options: { singleHop?: boolean } = {},
): Promise<AnalysisView<R>> {
  const now = deps.clock();
  const copy = copiedView(analysis, now);
  if (copy) return copy;
  const missing = (): AnalysisView<R> => copiedView(analysis, deps.clock()) ?? ({
    status: "failed", step: "failed", failure: { code: "stale", message: "This result is no longer available. Start a new analysis." }, analysis,
  });

  // Sign-in can win the first legacy upgrade. Retry once with the attached account intact.
  let current = analysis;
  for (let attempt = 0; current.privateHops === undefined; attempt++) {
    if (attempt === 2) throw new Error("Analysis changed during registration");
    const adopted = await deps.store.registerAnalysis(current, storeTtl(current, now), true) as Analysis<R> | null;
    if (!adopted) return missing();
    current = adopted;
    const complete = copiedView(current, deps.clock());
    if (complete) {
      if (complete.status === "ready") await updateHost(deps, current);
      return copiedView(current, deps.clock()) ?? missing();
    }
  }

  for (;;) {
    const job = await readJobMarkingStale<Snapshot, R>(deps, current.jobId, { privateResult: true });
    const readAt = deps.clock();
    const expired = copiedView(current, readAt);
    if (expired) return expired;
    if (!job) return missing();
    if (job.status !== "joined" && job.status !== "ready") return { ...viewOfJob(job, deps.config, readAt), analysis: current };
    const hops = current.privateHops ?? 0;
    if (job.status === "joined" && (!job.joinedTo || hops >= 3)) return missing();
    // A one-shot reader writes only the final copy. An intermediate CAS could lose to
    // sign-in and make a later hop overwrite the account with a version it never stored.
    if (job.status === "joined" && !options.singleHop) {
      current = { ...current, jobId: job.joinedTo!, privateHops: hops + 1 };
      continue;
    }
    const next: Analysis<R> = {
      ...current,
      version: current.version + 1,
      ...(job.status === "ready"
        ? { snapshot: job.snapshot, score: job.score, readyAt: job.updatedAt }
        : { jobId: job.joinedTo!, privateHops: hops + 1 }),
    };
    // A competing copy or account attachment wins the stored fields. The terminal result is immutable.
    await deps.store.compareAndSet(analysisKey(current.id), current, next, storeTtl(next, deps.clock()));
    current = next;
    if (job.status === "ready") {
      await updateHost(deps, current);
      return copiedView(current, deps.clock()) ?? missing();
    }
    return copiedView(current, deps.clock()) ?? { status: "crawling", step: "joined", analysis: current };
  }
}

async function updateHost(deps: JobDeps, analysis: Analysis) {
  if (!analysis.accountId) return;
  await setAccountAnalysisHost(deps.store, analysis.accountId, analysis.id, analysisHost(analysis), accountListTtl(deps.config)).catch((e: unknown) => {
    console.error("Account analysis host failed:", e instanceof Error ? e.name : "unknown error");
  });
}

function viewOfJob(job: CrawlJob, config: Config, now: number): Omit<AnalysisView, "analysis"> {
  switch (job.status) {
    case "ready":
      return { status: "ready", step: "ready" };
    case "crawling":
      return { status: "crawling", step: job.step };
    case "queued":
      if (isQueueExpired(job, config, now)) {
        return { status: "failed", step: "failed", failure: { code: "queue_expired", message: visitorTexts.queueExpired } };
      }
      return { status: "queued", step: "queued" };
    case "failed":
      return { status: "failed", step: "failed", failure: failureView(job.failure) };
    default:
      // A join chain longer than resolveJob follows.
      return { status: "failed", step: "failed", failure: failureView(undefined) };
  }
}

/** A ready analysis: the copied snapshot and score, and when the read was ready. */
export type ReadyAnalysis<R = unknown> = Analysis<R> & Required<Pick<Analysis<R>, "snapshot" | "score" | "readyAt">>;

/** The analysis of a ready view, with its copied snapshot and score; null when it is not ready. */
export function readyAnalysis<R>(view: AnalysisView<R>): ReadyAnalysis<R> | null {
  const { snapshot, score, readyAt } = view.analysis;
  if (view.status !== "ready" || snapshot === undefined || score === undefined || readyAt === undefined) return null;
  return { ...view.analysis, snapshot, score, readyAt };
}

/** When a read that was ready at `readyAt` stops being reused (ms): a later analysis reads the site again. */
export const cachedUntil = (readyAt: number, config: Pick<Config, "crawlCacheTtlS">): number => readyAt + config.crawlCacheTtlS * 1000;

/** The contract's ScoreReport body: `status` first, the stored score fields, and `cachedUntil`. */
export function reportBody(score: unknown, readyAt: number, config: Pick<Config, "crawlCacheTtlS">): Record<string, unknown> {
  return { status: "ready", ...(score as Record<string, unknown>), cachedUntil: new Date(cachedUntil(readyAt, config)).toISOString() };
}
