import { MAX_ACCOUNT_ANALYSES } from "@/lib/analysis/account-list";
import { isUuid } from "@/lib/accounts/id";
import type { Analysis } from "@/lib/analysis/record";
import type { CrawlJob } from "@/lib/crawl/jobs";
import { serviceCall, serviceClient, ServiceUnavailable, type ServiceClientOptions, type ServiceClientSource } from "@/lib/supabase/client";
import { type AnalysisCandidate, type LeasedClaim, type Store, type Versioned, requireNextVersion, requirePositive } from "./types";

/**
 * Supabase Store (production). Server only: it holds the service role key, so
 * never import it from client code. Every operation is one PostgREST rpc call
 * to a `store_*` function in supabase/migrations/ (*_store.sql and later
 * migrations such as *_claim_with_lease.sql), so each one is a
 * single database transaction and the database clock decides expiry.
 *
 * A failed call logs `[TABLE_FALLBACK]` at ERROR with the operation and the
 * key's first segment (never the value, the full key or a secret) and throws
 * StoreUnavailable. There is no fallback: callers fail closed.
 */

/** Options for a client of its own (tests, tools); the runtime passes its shared client instead. */
export type SupabaseStoreOptions = ServiceClientOptions;

export class StoreUnavailable extends ServiceUnavailable {
  constructor(operation: string, code: string) {
    super(operation, code, `store ${operation} failed (${code})`);
    this.name = "StoreUnavailable";
  }
}

/** The key's first `:` segment, capped, for logs. Keys carry hashed or random ids after the first segment. */
export function keyPrefix(key: string): string {
  const head = key.split(":", 1)[0] ?? "";
  return head.length > 48 ? `${head.slice(0, 48)}...` : head;
}

export function createSupabaseStore(source: ServiceClientSource): Store & Required<Pick<Store, "cleanup">> {
  const client = serviceClient(source);

  function call<R>(operation: string, key: string, fn: string, args: Record<string, unknown>): Promise<R> {
    const label = { service: "store", operation, detail: `key prefix "${keyPrefix(key)}"` };
    return serviceCall<R>(label, () => client.rpc(fn, args), (code) => new StoreUnavailable(operation, code)) as Promise<R>;
  }

  return {
    async attachAnalysis({ id, ownerHash, version }, accountId, keptUntil) {
      const attached = await call<boolean>("attachAnalysis", "analysis", "store_attach_analysis", {
        p_id: id, p_owner_hash: ownerHash, p_version: version, p_account: accountId, p_kept_until: new Date(keptUntil).toISOString(),
      });
      if (typeof attached !== "boolean") throw new StoreUnavailable("attachAnalysis", "bad_outcome");
      return attached;
    },

    async analysisCandidates(accountId, ids) {
      if (ids.length > MAX_ACCOUNT_ANALYSES) return [];
      const rows = await call<AnalysisCandidate[]>("analysisCandidates", "analysis", "store_analysis_candidates", {
        p_account: accountId, p_ids: ids,
      });
      return Array.isArray(rows) ? rows : [];
    },

    async countOnce(input) {
      const result = await call<unknown>("countOnce", input.marker, "store_count_once", {
        p_marker: input.marker, p_counter: input.counter, p_limit: input.limit,
        p_ttl_seconds: input.ttlSeconds, p_ends_at_ms: input.endsAt ?? null, p_wait_ms: input.waitMs, p_deadline_ms: input.deadline ?? null,
      });
      if (result !== "admitted" && result !== "refused" && result !== "undecided") throw new StoreUnavailable("countOnce", "bad_outcome");
      return result;
    },

    async admitCrawl({ job, expected, jobTtl, aliasTtl, queueTtl, count }) {
      const result = await call<unknown>("admitCrawl", "crawl", "store_admit_crawl", {
        p_job: job, p_expected: expected, p_job_ttl_seconds: jobTtl, p_alias_ttl_seconds: aliasTtl, p_queue_ttl_seconds: queueTtl,
        p_marker: count.marker, p_counter: count.counter, p_limit: count.limit, p_ends_at_ms: count.endsAt, p_wait_ms: count.waitMs, p_deadline_ms: count.deadline ?? null,
      });
      if (result !== "admitted" && result !== "refused" && result !== "undecided" && result !== "conflict") throw new StoreUnavailable("admitCrawl", "bad_outcome");
      return result;
    },

    async claimCrawl(leaseKeys, ttlSeconds) {
      requirePositive(ttlSeconds, "ttlSeconds");
      const claim = await call<LeasedClaim | null>("claimCrawl", "crawl-queue", "store_claim_crawl", {
        p_lease_keys: [...leaseKeys], p_ttl_seconds: ttlSeconds,
      });
      if (claim !== null && (!leaseKeys.includes(claim.leaseKey) || !isUuid(claim.token) || typeof claim.itemId !== "string" || !claim.itemId)) {
        throw new StoreUnavailable("claimCrawl", "bad_outcome");
      }
      return claim;
    },

    async startCrawl(input, verifyOnly = false) {
      const job = await call<CrawlJob | null>("startCrawl", "crawl-job", "store_start_crawl", {
        p_id: input.itemId, p_version: input.version, p_slot: input.leaseKey, p_token: input.token, p_verify_only: verifyOnly,
        p_ttl_seconds: input.ttlSeconds, p_job_ttl_seconds: input.jobTtl, p_max_age_seconds: input.maxAgeSeconds, p_latest_start_ms: input.latestStart,
      });
      if (job !== null && (job.id !== input.itemId || job.version !== input.version + 1 || job.status !== "crawling" || !Number.isFinite(job.leaseExpiresAt))) {
        throw new StoreUnavailable("startCrawl", "bad_outcome");
      }
      return job;
    },

    async registerAnalysis(analysis, ttlSeconds, adopt = false) {
      requirePositive(ttlSeconds, "ttlSeconds");
      const record = await call<Analysis | null>("registerAnalysis", "analysis", "store_register_analysis", {
        p_analysis: analysis,
        p_ttl_seconds: ttlSeconds,
        p_adopt: adopt,
      });
      // Adoption may lose to an account attachment. The visitor and lifetime never change.
      if (record !== null && (record.id !== analysis.id || record.ownerHash !== analysis.ownerHash
        || record.inputOrigin !== analysis.inputOrigin || record.createdAt !== analysis.createdAt || record.expiresAt !== analysis.expiresAt
        || !record.jobId || !Number.isInteger(record.version)
        || (!adopt && (record.accountId !== analysis.accountId || record.privateHops !== 0 || record.version !== analysis.version)))) {
        throw new StoreUnavailable("registerAnalysis", "bad_outcome");
      }
      return record;
    },

    async finishCrawl(next, token, ttlSeconds) {
      requirePositive(ttlSeconds, "ttlSeconds");
      const committed = await call<boolean>("finishCrawl", "crawl-job", "store_finish_crawl", {
        p_next: next,
        p_token: token,
        p_ttl_seconds: ttlSeconds,
      });
      if (typeof committed !== "boolean") throw new StoreUnavailable("finishCrawl", "bad_outcome");
      return committed;
    },

    async getPrivateJob<S, R>(id: string) {
      const job = await call<CrawlJob<S, R> | null>("getPrivateJob", "crawl-job", "store_get_private_job", { p_id: id });
      if (job !== null && job.id !== id) throw new StoreUnavailable("getPrivateJob", "bad_outcome");
      return job;
    },

    async get<T>(key: string) {
      return call<T | null>("get", key, "store_get", { p_key: key });
    },

    async set(key, value, ttlSeconds) {
      requirePositive(ttlSeconds, "ttlSeconds");
      await call("set", key, "store_set", { p_key: key, p_value: value ?? null, p_ttl_seconds: ttlSeconds });
    },

    async delete(key) {
      await call("delete", key, "store_delete", { p_key: key });
    },

    async putIfAbsent<T>(key: string, value: T, ttlSeconds: number) {
      requirePositive(ttlSeconds, "ttlSeconds");
      const r = await call<{ created: boolean; value: T }>("putIfAbsent", key, "store_put_if_absent", {
        p_key: key,
        p_value: value ?? null,
        p_ttl_seconds: ttlSeconds,
      });
      return { created: r.created, value: r.value };
    },

    async compareAndSet<T extends Versioned>(key: string, expected: T, next: T, ttlSeconds: number) {
      requirePositive(ttlSeconds, "ttlSeconds");
      requireNextVersion(expected, next);
      return call<boolean>("compareAndSet", key, "store_compare_and_set", {
        p_key: key,
        p_expected_version: expected.version,
        p_next: next,
        p_ttl_seconds: ttlSeconds,
      });
    },

    async incrementWindow(key, windowSeconds, by = 1) {
      requirePositive(windowSeconds, "windowSeconds");
      const n = await call<number | string>("incrementWindow", key, "store_increment_window", {
        p_key: key,
        p_window_seconds: windowSeconds,
        p_by: by,
      });
      return Number(n);
    },

    async acquireLease(key, ttlSeconds) {
      requirePositive(ttlSeconds, "ttlSeconds");
      return call<string | null>("acquireLease", key, "store_acquire_lease", { p_key: key, p_ttl_seconds: ttlSeconds });
    },

    async renewLease(key, token, ttlSeconds) {
      requirePositive(ttlSeconds, "ttlSeconds");
      return call<boolean>("renewLease", key, "store_renew_lease", { p_key: key, p_token: token, p_ttl_seconds: ttlSeconds });
    },

    async releaseLease(key, token) {
      return call<boolean>("releaseLease", key, "store_release_lease", { p_key: key, p_token: token });
    },

    async enqueue(queue, itemId, ttlSeconds) {
      requirePositive(ttlSeconds, "ttlSeconds");
      await call("enqueue", queue, "store_enqueue", { p_queue: queue, p_item_id: itemId, p_ttl_seconds: ttlSeconds });
    },

    async claimNext(queue) {
      return call<string | null>("claimNext", queue, "store_claim_next", { p_queue: queue });
    },

    async claimWithLease(queue, leaseKeys, ttlSeconds) {
      requirePositive(ttlSeconds, "ttlSeconds");
      const r = await call<LeasedClaim | null>("claimWithLease", queue, "store_claim_with_lease", {
        p_queue: queue,
        p_lease_keys: [...leaseKeys],
        p_ttl_seconds: ttlSeconds,
      });
      return r ? { itemId: r.itemId, leaseKey: r.leaseKey, token: r.token } : null;
    },

    async cleanup() {
      const counts = await call<Record<string, number> | null>("cleanup", "*", "store_cleanup", {});
      return Object.values(counts ?? {}).reduce((sum, n) => sum + Number(n), 0);
    },
  };
}
