import { jsonBytes, MAX_PUBLISHED_SNAPSHOT_BYTES, MAX_REPORT_BYTES, type PublishedSite, type PublishSiteResult, type RefreshError } from "@/lib/accounts/data";
import { listAccountAnalyses, MAX_ACCOUNT_ANALYSES } from "@/lib/analysis/account-list";
import { accountAnalysis } from "@/lib/analysis/owner";
import { analysisHost, EXPIRED_GRACE_S, isExpired, readAnalysisView, readyAnalysis, reportBody, type ReadyAnalysis } from "@/lib/analysis/record";
import { claimHost } from "@/lib/claims/host";
import { ownerRereadS } from "@/lib/crawl/jobs";
import { GenerationFailed, generateNetwork, type NetworkValidator } from "@/lib/generate/network";
import type { AnalysisCandidate } from "@/lib/store/types";
import type { ServerDeps } from "@/lib/server/runtime";
import { agentSnapshot } from "@/lib/snapshot/types";

export type PublishHostDeps = Pick<ServerDeps, "config" | "store" | "accounts" | "clock"> & {
  /** Replaces the vendored validator (tests force a failure through it). */
  readonly validate?: NetworkValidator;
};

/** The publish failed. `site`: the account's unchanged publication with the code recorded on it, or null when it had none. */
export type PublishFailure = { readonly outcome: RefreshError; readonly site: PublishedSite | null };

/** Records read at once; only the best one so far is kept. */
const READ_AT_ONCE = 5;
const MINUTE_MS = 60_000;

const readOf = (a: Pick<ReadyAnalysis, "snapshot">) => Date.parse(a.snapshot.fetchedAt);

// A real report may have no numeric score. A missing report cannot replace a published one.
function hasScore(report: unknown): boolean {
  if (!report || typeof report !== "object" || !("score" in report)) return false;
  const { score } = report;
  return score === null || (typeof score === "number" && Number.isInteger(score) && score >= 0 && score <= 100);
}

/** An incomplete list needs the full scan (undefined). A complete list may have no match (null). */
function shortlist(rows: AnalysisCandidate[], ids: string[], host: string, now: number): AnalysisCandidate | null | undefined {
  if (rows.length !== ids.length) return undefined;
  let winner: AnalysisCandidate | null = null;
  let newest = -Infinity;
  for (const [i, row] of rows.entries()) {
    if (row?.id !== ids[i] || row.complete !== true || !Number.isInteger(row.version)
      || !Number.isFinite(row.expiresAt) || row.expiresAt <= now
      || typeof row.host !== "string" || typeof row.fetchedAt !== "string") return undefined;
    const time = Date.parse(row.fetchedAt);
    if (!Number.isFinite(time)) return undefined;
    if (time > newest && claimHost(row.host) === host) {
      winner = row;
      newest = time;
    }
  }
  return winner;
}

/**
 * The account's ready analysis with the newest read whose scored host is exactly `host`, or null. Not the
 * last started: that one may have used an older cached read of another address. The list entry names the
 * typed host until the report is first read, so each record decides.
 */
async function newestReady(deps: PublishHostDeps, accountId: string, host: string): Promise<ReadyAnalysis | null> {
  const now = deps.clock();
  // Past its life an analysis is only an expiry notice.
  const entries = (await listAccountAnalyses(deps, accountId, MAX_ACCOUNT_ANALYSES)).filter((e) => now < e.keptUntil - EXPIRED_GRACE_S * 1000);
  async function ready(id: string): Promise<ReadyAnalysis | null> {
    const analysis = await accountAnalysis(deps.store, accountId, id);
    if (!analysis || analysis.id !== id) return null;
    const found = readyAnalysis(await readAnalysisView(deps, analysis));
    if (!found || found.accountId !== accountId || !Number.isFinite(found.readyAt) || !hasScore(found.score)) return null;
    return claimHost(analysisHost(found)) === host ? found : null;
  }
  if (entries.length > 1) {
    const ids = entries.map(e => e.id);
    const rows = await deps.store.analysisCandidates(accountId, ids);
    const winner = shortlist(rows, ids, host, deps.clock());
    if (winner === null) return null;
    if (winner) {
      const full = await ready(winner.id);
      if (full && full.id === winner.id && full.version === winner.version && full.expiresAt === winner.expiresAt
        && full.expiresAt > deps.clock() && full.snapshot.host === winner.host && full.snapshot.fetchedAt === winner.fetchedAt) return full;
    }
  }

  // Also the single-candidate path. Keep at most five complete snapshots in flight.
  let best: ReadyAnalysis | null = null;
  for (let i = 0; i < entries.length; i += READ_AT_ONCE) {
    for (const a of await Promise.all(entries.slice(i, i + READ_AT_ONCE).map((e) => ready(e.id)))) {
      if (a && Number.isFinite(readOf(a)) && (!best || readOf(a) > readOf(best))) best = a;
    }
  }
  return best;
}

/** What a publish would use: the newest ready analysis (or none) and the account's current publication of the host. */
export interface PublishSource {
  readonly analysis: ReadyAnalysis | null;
  readonly current: PublishedSite | null;
}

export async function publishSource(deps: PublishHostDeps, accountId: string, host: string): Promise<PublishSource> {
  const [analysis, sites] = await Promise.all([newestReady(deps, accountId, host), deps.accounts.listPublishedSites(accountId)]);
  // Other groups or the publication list may have taken longer than the winning report had left.
  return { analysis: analysis && !isExpired(analysis, deps.clock()) ? analysis : null, current: sites.find((s) => s.host === host) ?? null };
}

/** True when the analysis has no newer read than the published copy: publishing it would change nothing. */
export function isPublished({ analysis, current }: PublishSource): boolean {
  return analysis !== null && current !== null && readOf(analysis) <= Date.parse(current.fetchedAt);
}

/** When the site's verified owner can get a new read (ownerRereadS, as the next whole minute); null when already. */
export function newReadFrom(a: Pick<ReadyAnalysis, "readyAt">, deps: Pick<PublishHostDeps, "config" | "clock">): Date | null {
  const at = Math.ceil((a.readyAt + ownerRereadS(deps.config) * 1000) / MINUTE_MS) * MINUTE_MS;
  return at > deps.clock() ? new Date(at) : null;
}

/**
 * Publishes the analysis as the account's site for `host`, or refreshes the published copy (parent plan,
 * "Publishing and the badge"). The caller has checked the account's claim; the write checks it again
 * (AccountData publishSite). The network is generated and validated from the stored form (agentSnapshot)
 * before anything is written. A failure keeps the published copy and records its code on it. Throws when
 * the account data is unavailable.
 */
export async function publishHost(deps: PublishHostDeps, accountId: string, host: string, analysis: ReadyAnalysis | null): Promise<PublishSiteResult | PublishFailure> {
  const failed = async (code: RefreshError): Promise<PublishFailure> => ({ outcome: code, site: await deps.accounts.recordRefreshError(accountId, host, code) });

  // The account limit check runs between selection and publication.
  if (!analysis || isExpired(analysis, deps.clock())) return failed("no_analysis");
  const snapshot = agentSnapshot(analysis.snapshot);
  try {
    generateNetwork({ snapshot, target: "bundle" }, { validate: deps.validate });
  } catch (e) {
    if (!(e instanceof GenerationFailed)) throw e;
    return failed("generation_failed");
  }
  const report = reportBody(analysis.score, analysis.readyAt, deps.config);
  if (jsonBytes(snapshot) > MAX_PUBLISHED_SNAPSHOT_BYTES || jsonBytes(report) > MAX_REPORT_BYTES) return failed("too_large");
  const now = deps.clock();
  if (isExpired(analysis, now)) return failed("no_analysis");
  return deps.accounts.publishSite(accountId, { host, snapshot, report, fetchedAt: snapshot.fetchedAt, now: new Date(now).toISOString() });
}
