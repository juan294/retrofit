import type { AccountData } from "@/lib/accounts/data";
import { readAccountByToken, readAccountToken, type Account } from "@/lib/accounts/session";
import type { Config } from "@/lib/config";
import { sha256Hex } from "@/lib/security/tokens";
import { appendBounded, readIdList, updateIdList } from "@/lib/store/id-list";
import type { Clock, Store } from "@/lib/store/types";
import { addAccountAnalyses, mergeVisitorAnalyses, type AccountAnalysis } from "./account-list";
import { accountListTtl, analysisHost, EXPIRED_GRACE_S, getAnalysis, isAnalysisId, type Analysis } from "./record";
import { readVisitorToken, sameHash } from "./visitor";

/**
 * Who may read an analysis (results page, status and preview routes): the
 * visitor whose cookie created it, as before accounts, or the signed-in account
 * it is attached to. The visitor check runs first and needs no extra read, so
 * the anonymous path does exactly the reads it did before accounts.
 *
 * The Store has no per-visitor index, so starting an anonymous analysis also
 * appends its id to a short list per visitor; sign-in reads that list to attach
 * the visitor's analyses to the account (parent plan, `confirm` step 4). An
 * account has a list of the same kind (analyses started signed in, and those
 * attached at sign-in), so the account page can offer them for a claim.
 */

export const MAX_INDEXED_ANALYSES = 50;
const visitorAnalysesKey = (ownerHash: string) => `visitor-analyses:${ownerHash}`;
const ATTACH_ATTEMPTS = 3;

type Deps = { readonly store: Store; readonly clock: Clock; readonly waitUntil?: (task: Promise<unknown>) => void };

/** The visitor and account cookies of a request (or of a page's cookie store). */
export interface Requester {
  readonly visitorToken: string | null;
  readonly accountToken: string | null;
}

export function requesterOf(request: Request, config: Pick<Config, "publicOrigin">): Requester {
  return { visitorToken: readVisitorToken(request), accountToken: readAccountToken(request, config) };
}

type Owned = Pick<Analysis, "ownerHash" | "accountId">;

/** True when the visitor cookie created the analysis, or the signed-in account is the one it is attached to. */
export function ownedBy(analysis: Owned, visitorToken: string | null, account: Pick<Account, "accountId"> | null): boolean {
  if (visitorToken !== null && sameHash(analysis.ownerHash, sha256Hex(visitorToken))) return true;
  return !!analysis.accountId && account !== null && sameHash(account.accountId, analysis.accountId);
}

/**
 * The one owner lookup for the results page, the status and preview routes and saved reports:
 * the analysis when the requester owns it (else null: another visitor's or account's, unknown or a
 * malformed id), and the signed-in account. The analysis and the session are read in parallel,
 * each at most once; without cookies or with a malformed id nothing is read, and without an
 * account cookie the session is not read (so the anonymous path reads only the analysis).
 */
export async function findOwnedAnalysis(id: string, who: Requester, deps: Deps & { accounts: AccountData }): Promise<{ analysis: Analysis | null; account: Account | null }> {
  const [analysis, account] = await Promise.all([
    (who.visitorToken || who.accountToken) && isAnalysisId(id) ? getAnalysis(deps.store, id) : null,
    readAccountByToken(who.accountToken, deps),
  ]);
  return { analysis: analysis && ownedBy(analysis, who.visitorToken, account) ? analysis : null, account };
}

/** The analysis when it is attached to the account, else null (another account's, a visitor's, or unknown). */
export async function accountAnalysis(store: Store, accountId: string, id: string): Promise<Analysis | null> {
  const analysis = await getAnalysis(store, id);
  return analysis && ownedBy(analysis, null, { accountId }) ? analysis : null;
}

/** Lists a new anonymous analysis under its visitor, for attaching at sign-in. Lives as long as the analysis record. */
export async function indexVisitorAnalysis(deps: Deps & { readonly config: Pick<Config, "analysisTtlS"> }, ownerHash: string, id: string): Promise<void> {
  await updateIdList(deps.store, visitorAnalysesKey(ownerHash), appendBounded(id, MAX_INDEXED_ANALYSES), deps.config.analysisTtlS + EXPIRED_GRACE_S);
}

function accountEntry(a: Analysis): AccountAnalysis {
  return { id: a.id, host: analysisHost(a), keptUntil: a.expiresAt + EXPIRED_GRACE_S * 1000 };
}

/** Lists analyses under their account (account-list.ts), for the account page. The list outlives every analysis it holds. */
export async function indexAccountAnalyses(deps: Deps & { readonly config: Pick<Config, "analysisTtlS"> }, accountId: string, analyses: readonly Analysis[]): Promise<void> {
  await addAccountAnalyses(deps.store, accountId, analyses.map(accountEntry), accountListTtl(deps.config));
}

/**
 * Count only new attachments. A later sign-in checks existing attachments
 * for gaps after a lost reply or failed list write.
 */
export async function attachVisitorAnalyses(deps: Deps & { readonly config: Pick<Config, "analysisTtlS"> }, ownerHash: string, accountId: string): Promise<number> {
  async function attach(id: string) {
    for (let attempt = 0; attempt < ATTACH_ATTEMPTS; attempt++) {
      const analysis = await getAnalysis(deps.store, id);
      if (!analysis || analysis.id !== id || !sameHash(analysis.ownerHash, ownerHash)) return null;
      if (analysis.accountId !== undefined && analysis.accountId !== accountId) return null;
      const entry = accountEntry(analysis);
      // The expiry notice is still owned during the grace period. Keep its original deadline.
      if (!Number.isFinite(analysis.expiresAt) || !(deps.clock() < entry.keptUntil)) return null;
      if (analysis.accountId === accountId) return { entry, attached: false };
      if (await deps.store.attachAnalysis({ id, ownerHash, version: analysis.version }, accountId, entry.keptUntil)) return { entry, attached: true };
    }
    throw new Error("Analysis kept changing during sign-in");
  }

  const index = await readIdList(deps.store, visitorAnalysesKey(ownerHash));
  const ids = [...new Set(index.slice(-MAX_INDEXED_ANALYSES).filter(isAnalysisId))];
  const results = await Promise.allSettled(ids.map(attach));
  const attached: AccountAnalysis[] = [];
  const repairs: AccountAnalysis[] = [];
  let failed = 0;
  for (const result of results) {
    if (result.status === "rejected") failed++;
    else if (result.value) (result.value.attached ? attached : repairs).push(result.value.entry);
  }
  if (failed) console.error("Visitor analysis attachment incomplete", { failed });
  try {
    await mergeVisitorAnalyses(deps, accountId, attached, repairs, accountListTtl(deps.config));
  } catch {
    console.error("Account analysis list update failed");
  }
  return attached.length;
}
