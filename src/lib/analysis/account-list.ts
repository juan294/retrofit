import { readIdList, updateIdList, type IdList } from "@/lib/store/id-list";
import type { Clock, Store } from "@/lib/store/types";

/**
 * An account's recent analyses, in one Store value: what the account page needs to offer them for a
 * claim, so it reads no analysis record (each holds a whole snapshot). The analysis record stays the
 * authority: a claim's source checks its owner and host there (src/lib/claims/sources.ts).
 */
export interface AccountAnalysis {
  readonly id: string;
  /** analysisHost: the typed origin's host, then the scored host once the report was read. */
  readonly host: string;
  /** ms: the record leaves the Store then, so the entry is no longer offered. */
  readonly keptUntil: number;
}

type Deps = { readonly store: Store; readonly clock: Clock };

/** Most entries one account's list keeps (the newest). */
export const MAX_ACCOUNT_ANALYSES = 50;
const listKey = (accountId: string) => `account-analyses:${accountId}`;

/** Appends entries (newest last), each analysis once. */
export async function addAccountAnalyses(store: Store, accountId: string, entries: readonly AccountAnalysis[], ttlSeconds: number): Promise<void> {
  if (entries.length === 0) return;
  const added = new Set(entries.map((e) => e.id));
  await updateIdList<AccountAnalysis>(store, listKey(accountId), (list) => [...list.filter((e) => !added.has(e.id)), ...entries].slice(-MAX_ACCOUNT_ANALYSES), ttlSeconds);
}

/** A repeat sign-in can restore old attachments only in free positions, behind every current entry. */
export async function mergeVisitorAnalyses(
  deps: Deps, accountId: string, attached: readonly AccountAnalysis[], repairs: readonly AccountAnalysis[], ttlSeconds: number,
): Promise<void> {
  if (!attached.length && !repairs.length) return;
  await updateIdList<AccountAnalysis>(deps.store, listKey(accountId), list => {
    // Recompute after each version conflict. Another writer may have corrected a host or added a report.
    const now = deps.clock();
    const current = list.filter(entry => now < entry.keptUntil);
    const listed = new Set(current.map(entry => entry.id));
    const missing = (entry: AccountAnalysis) => now < entry.keptUntil && !listed.has(entry.id);
    const newer = attached.filter(missing);
    const older = repairs.filter(missing);
    if (!newer.length && (!older.length || current.length >= MAX_ACCOUNT_ANALYSES)) return null;
    return [...older, ...current, ...newer].slice(-MAX_ACCOUNT_ANALYSES);
  }, ttlSeconds);
}

/** Sets the host of a listed analysis in its place. One read and no write when it is unlisted or unchanged. */
export async function setAccountAnalysisHost(store: Store, accountId: string, id: string, host: string, ttlSeconds: number): Promise<void> {
  const key = listKey(accountId);
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await store.get<IdList<AccountAnalysis>>(key);
    if (!current || !current.ids.some((e) => e.id === id && e.host !== host)) return;
    const ids = current.ids.map((e) => (e.id === id ? { ...e, host } : e));
    if (await store.compareAndSet(key, current, { version: current.version + 1, ids }, ttlSeconds)) return;
  }
  throw new Error("account analysis list kept changing");
}

/** The account's most recent analyses that are still stored, newest first, at most `max`. One Store read. */
export async function listAccountAnalyses(deps: Deps, accountId: string, max: number): Promise<AccountAnalysis[]> {
  const entries = await readIdList<AccountAnalysis>(deps.store, listKey(accountId));
  const now = deps.clock();
  return entries.filter((e) => now < e.keptUntil).slice(-max).reverse();
}
