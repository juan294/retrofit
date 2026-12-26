import type { MemoryBacking } from "@/lib/store/memory";
import { SHA256_HEX_PATTERN } from "@/lib/security/tokens";
import { isUuid, normalizeEmail, type AccountData } from "./data";
import type { AccountMemoryBacking } from "./memory";
import { ACCOUNT_SESSION_REFRESH_S, ACCOUNT_SESSION_TTL_S, MAX_SESSIONS_PER_ACCOUNT } from "./session";

const session = "account-session:";
const index = "account-sessions:";
const recovery = "account-recovery:";
type Row = { accountId: string; email: string; version: number; refreshedAt: number; createdAt: number };
type Operations = Pick<AccountData, "issueSession" | "readSession" | "endSession" | "commitDeletion" | "finishDeletion">;

/** Each body runs synchronously on the shared account and KV maps, as in account_session. */
export function memorySessions(
  { profiles, pending, billing }: AccountMemoryBacking,
  { values, leases }: MemoryBacking,
  op: <T>(run: (now: number) => T) => Promise<T>,
  removeData: (id: string) => void,
  instrument?: (op: string, key: string) => void,
  hasIdentity?: (email: string, id: string) => boolean,
): Operations {
  function live<T>(key: string, now: number) {
    const row = values.get(key);
    return row && row.expiresAt > now ? row.value as T : null;
  }
  function keys(id: string, prefix: string) {
    return [...values.keys()].filter((k) => k.startsWith(prefix) && (values.get(k)?.value as Partial<Row> | null)?.accountId === id);
  }
  function clear(id: string) {
    for (const prefix of [session, recovery]) for (const k of keys(id, prefix)) values.delete(k);
    values.delete(index + id);
    values.delete("account-analyses:" + id);
  }
  function grant(id: string, hash: string, cancelled: boolean, expiresAt: number) {
    clear(id);
    values.set(recovery + hash, { value: { accountId: id, cancelled }, expiresAt });
  }
  function updateIndex(id: string, hash: string, now: number, append: boolean) {
    const old = live<{ ids: string[]; version: number }>(index + id, now);
    // A legacy index can omit live sessions. Rebuild only when issuing or renewing.
    const ids = append
      ? keys(id, session).map((key) => key.slice(session.length)).filter((item) => active(item, now))
        .sort((a, b) => live<Row>(session + a, now)!.createdAt - live<Row>(session + b, now)!.createdAt)
      : (old?.ids ?? []).filter((item) => item !== hash);
    while (ids.length > MAX_SESSIONS_PER_ACCOUNT) values.delete(session + ids.shift());
    if (ids.length) values.set(index + id, { value: { ids, version: (old?.version ?? 0) + 1 }, expiresAt: now + ACCOUNT_SESSION_TTL_S * 1000 });
    else values.delete(index + id);
  }
  function end(hash: string, now: number) {
    const row = live<Row>(session + hash, now);
    if (row) updateIndex(row.accountId, hash, now, false);
    values.delete(session + hash);
    values.delete(recovery + hash);
  }
  function active(hash: string, now: number) {
    const row = live<Row>(session + hash, now);
    return row && isUuid(row.accountId) && profiles.has(row.accountId) && !pending.has(row.accountId) &&
      typeof row.email === "string" && normalizeEmail(row.email) === row.email && Number.isInteger(row.version) &&
      Number.isFinite(row.createdAt) && Number.isFinite(row.refreshedAt) ? row : null;
  }

  return {
    issueSession(hash, { accountId: id, email, createdAt, verifiedAt, replaceHash, replaceAccountId }) {
      return op((now) => {
        if (hasIdentity && !hasIdentity(email, id)) return "refused";
        if (!isUuid(id) || !SHA256_HEX_PATTERN.test(hash) || normalizeEmail(email) !== email ||
          live<{ ids: string[] }>("account-deleting:" + id, now)?.ids.length) return "refused";
        const deletedAt = pending.get(id);
        const orphan = !profiles.has(id) && keys(id, session).length > 0;
        if (orphan && billing.has(id)) return "refused";
        if (!profiles.has(id) && verifiedAt === 0) return "refused";
        if ((deletedAt !== undefined || orphan) && (!verifiedAt || verifiedAt < (deletedAt ?? 0))) return "refused";
        const prior = replaceHash && (active(replaceHash, now) ?? live<{ accountId: string }>(recovery + replaceHash, now));
        const replace = () => { if (replaceHash && prior && prior.accountId === replaceAccountId) end(replaceHash, now); };
        if (deletedAt !== undefined || orphan) {
          const cancelled = keys(id, recovery).some((key) => live<{ cancelled: boolean }>(key, now)?.cancelled);
          replace();
          pending.set(id, deletedAt ?? now);
          grant(id, hash, cancelled, now + 600_000);
          return "recovery";
        }
        if (!profiles.has(id)) profiles.set(id, now);
        replace();
        values.set(session + hash, { value: { version: 1, accountId: id, email, createdAt, refreshedAt: createdAt }, expiresAt: now + ACCOUNT_SESSION_TTL_S * 1000 });
        updateIndex(id, hash, now, true);
        return "active";
      });
    },
    readSession(hash, at, renew) {
      instrument?.("readSession", session + hash);
      return op((now) => {
        const row = active(hash, now);
        if (!row) {
          const grant = live<{ accountId: string; cancelled: boolean }>(recovery + hash, now);
          return grant && pending.has(grant.accountId) ? { ...grant } : null;
        }
        if (renew && at - row.refreshedAt >= ACCOUNT_SESSION_REFRESH_S * 1000) {
          instrument?.("renewSession", session + hash);
          values.set(session + hash, { value: { ...row, refreshedAt: at, version: row.version + 1 }, expiresAt: now + ACCOUNT_SESSION_TTL_S * 1000 });
          updateIndex(row.accountId, hash, now, true);
          if (!values.has(session + hash)) return null;
        }
        return { accountId: row.accountId, email: row.email };
      });
    },
    endSession(hash) { return op((now) => end(hash, now)); },
    commitDeletion(hash, { accountId: id, lease, customerId, cancelled }) {
      return op((now) => {
        const lock = leases.get("billing-checkout:" + id);
        if (!lock || lock.expiresAt <= now || lock.token !== lease || active(hash, now)?.accountId !== id ||
            (billing.get(id)?.customerId ?? null) !== customerId) return false;
        const expiresAt = values.get(session + hash)!.expiresAt;
        removeData(id);
        pending.set(id, now);
        grant(id, hash, cancelled, expiresAt);
        return true;
      });
    },
    finishDeletion(hash, id) {
      return op(() => {
        if (profiles.has(id)) return false;
        if (pending.has(id) && (values.get(recovery + hash)?.value as Partial<Row> | undefined)?.accountId !== id) return false;
        clear(id);
        pending.delete(id);
        return true;
      });
    },
  };
}
