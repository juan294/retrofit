import { MAX_ACCOUNT_ANALYSES } from "@/lib/analysis/account-list";
import { randomUUID } from "node:crypto";
import { analysisKey, type Analysis } from "../analysis/record";
import type { Snapshot } from "../snapshot/types";
import { jobKey, leaseKey, originAliasKey, type CrawlJob } from "../crawl/jobs";
import { CRAWL_QUEUE, type CrawlAlias, type CountDecision, type CountInput, type Clock, type Store, type Versioned, requireNextVersion, requirePositive, systemClock } from "./types";

interface Entry<T> {
  value: T;
  expiresAt: number;
}

interface WindowEntry {
  count: number;
  endsAt: number;
}

interface LeaseEntry {
  token: string;
  expiresAt: number;
}

interface QueueEntry {
  slot?: string;
  token?: string;
  itemId: string;
  expiresAt: number;
}

/** Shared state. Two stores over one backing model two server instances. */
export interface MemoryBacking {
  /** Installed by the account adapter when both share one database. */
  activeProfile?: (id: string) => boolean;
  readonly values: Map<string, Entry<unknown>>;
  readonly windows: Map<string, WindowEntry>;
  readonly leases: Map<string, LeaseEntry>;
  readonly queues: Map<string, QueueEntry[]>;
}

export function createMemoryBacking(): MemoryBacking {
  return { values: new Map(), windows: new Map(), leases: new Map(), queues: new Map() };
}

export interface MemoryStoreOptions {
  clock?: Clock;
  backing?: MemoryBacking;
  /** Called once per operation, before it runs. Lets performance tests count store calls. */
  instrument?: (op: string, key: string) => void;
}

/**
 * In-memory Store. Each operation yields once (a microtask) and then runs its
 * read-modify-write synchronously, so concurrent callers interleave between
 * operations but never inside one. Values are deep-cloned on write and read.
 */
export function createMemoryStore(options: MemoryStoreOptions = {}): Store {
  const clock = options.clock ?? systemClock;
  const backing = options.backing ?? createMemoryBacking();
  const instrument = options.instrument;
  const { values, windows, leases, queues } = backing;

  async function op<R>(name: string, key: string, body: (now: number) => R): Promise<R> {
    instrument?.(name, key);
    await Promise.resolve();
    return body(clock());
  }

  /** The unexpired entry for `key`; an expired one is deleted. */
  function liveIn<E extends { readonly expiresAt: number }>(map: Map<string, E>, key: string, now: number): E | undefined {
    const entry = map.get(key);
    if (entry && entry.expiresAt <= now) {
      map.delete(key);
      return undefined;
    }
    return entry;
  }
  const live = (key: string, now: number) => liveIn(values, key, now);
  const liveLease = (key: string, now: number) => liveIn(leases, key, now);

  function write(key: string, value: unknown, ttlSeconds: number, now: number): void {
    if (backing.activeProfile && (key.startsWith("account-analyses:") || key.startsWith("analysis:"))) {
      const account = (v: unknown) => (v as { accountId?: string } | undefined)?.accountId;
      const id = key.startsWith("account-analyses:") ? key.slice("account-analyses:".length) : account(value);
      if (id && id !== account(live(key, now)?.value) && !backing.activeProfile(id)) throw new Error("account inactive");
    }
    values.set(key, { value: structuredClone(value), expiresAt: now + ttlSeconds * 1000 });
  }

  type Demand = { depth: number; job?: CrawlJob };
  const privateKey = (id: string) => `crawl-private:${id}`;
  const demand = (id: string, now: number) => live(privateKey(id), now) as Entry<Demand> | undefined;
  const shared = (id: string, now: number) => live(jobKey(id), now)?.value as CrawlJob | undefined;

  // New registrations and joins can follow live public jobs only. Compress old chains on entry.
  function destination(id: string, now: number, source?: string): CrawlJob | undefined {
    const seen = new Set<string>();
    for (;;) {
      if (id === source || seen.has(id) || seen.size > 3) throw new Error("Invalid crawl join");
      seen.add(id);
      const job = shared(id, now);
      if (job?.status !== "joined") return job;
      if (!job.joinedTo) throw new Error("Missing crawl destination");
      id = job.joinedTo;
    }
  }

  function retain(job: CrawlJob, expiresAt: number, depth: number) {
    const terminal = job.status === "ready" || job.status === "failed" || job.status === "joined";
    values.set(privateKey(job.id), { expiresAt, value: terminal ? { depth, job } : { depth } });
  }

  function decide(input: CountInput, now: number): CountDecision {
    const { marker, counter, limit, ttlSeconds, endsAt } = input;
    requirePositive(ttlSeconds, "ttlSeconds");
    if (input.waitMs <= 0 || now >= (input.deadline ?? Infinity) || (endsAt !== undefined && endsAt <= now)) return "undecided";
    const seen = live(marker, now)?.value as { state?: string } | undefined;
    if (seen) return seen.state === "counted" ? "admitted" : "undecided";
    let window = windows.get(counter);
    if (!window || window.endsAt <= now) {
      window = { count: 0, endsAt: endsAt ?? now + ttlSeconds * 1000 };
      windows.set(counter, window);
    }
    if (++window.count > limit) return "refused";
    values.set(marker, { value: { version: 2, state: "counted" }, expiresAt: Math.min(endsAt ?? Infinity, window.endsAt) });
    return "admitted";
  }

  return {
    attachAnalysis({ id, ownerHash, version }, accountId, keptUntil) {
      const key = analysisKey(id);
      return op("attachAnalysis", key, now => {
        const row = live(key, now);
        const analysis = row?.value as Analysis | undefined;
        if (!row || !analysis || analysis.id !== id || analysis.ownerHash !== ownerHash
          || analysis.version !== version || analysis.accountId !== undefined || !(keptUntil > now)) return false;
        const deadline = Math.min(row.expiresAt, keptUntil);
        write(key, { ...analysis, accountId, version: version + 1 }, (deadline - now) / 1000, now);
        return true;
      });
    },

    analysisCandidates(accountId, ids) {
      return op("analysisCandidates", "analysis", now => {
        if (ids.length > MAX_ACCOUNT_ANALYSES) return [];
        return ids.flatMap(id => {
          const a = live(analysisKey(id), now)?.value as Analysis | undefined;
          if (!a || a.accountId !== accountId || a.id !== id) return [];
          const snapshot = a.snapshot;
          const status = snapshot && Array.isArray(snapshot.pages)
            ? snapshot.pages.find(p => p?.url === snapshot.finalUrl)?.status : undefined;
          return [{
            id, version: a.version, expiresAt: a.expiresAt,
            host: snapshot?.host ?? null, fetchedAt: snapshot?.fetchedAt ?? null,
            complete: !a.jobFailure && Number.isFinite(a.readyAt) && !!a.score && typeof a.score === "object"
              && typeof status === "number" && status < 300,
          }];
        });
      });
    },

    countOnce(input) {
      return op("countOnce", input.marker, now => decide(input, now));
    },

    admitCrawl({ job, expected, jobTtl, aliasTtl, queueTtl, count }) {
      const key = originAliasKey(job.inputOrigin);
      return op("admitCrawl", key, now => {
        const alias = live(key, now)?.value as CrawlAlias | undefined;
        if (alias?.version !== expected?.version || alias?.jobId !== expected?.jobId) return "conflict";
        const expiresAt = (job.queuedAt ?? now) + queueTtl * 1000;
        if (expiresAt <= now) return "undecided";
        const items = (queues.get(CRAWL_QUEUE) ?? []).filter(i => i.expiresAt > now);
        if (shared(job.id, now) || items.some(i => i.itemId === job.id)) throw new Error("Duplicate crawl ID");
        const decision = decide(count, now);
        if (decision !== "admitted") return decision;
        write(jobKey(job.id), job, jobTtl, now);
        items.push({ itemId: job.id, expiresAt });
        queues.set(CRAWL_QUEUE, items);
        write(key, { version: (expected?.version ?? 0) + 1, jobId: job.id }, aliasTtl, now);
        return decision;
      });
    },

    claimCrawl(leaseKeys, ttlSeconds) {
      return op("claimCrawl", CRAWL_QUEUE, now => {
        requirePositive(ttlSeconds, "ttlSeconds");
        const slot = leaseKeys.find(k => !liveLease(k, now));
        if (!slot) return null;
        const items = (queues.get(CRAWL_QUEUE) ?? []).filter(i => i.expiresAt > now && shared(i.itemId, now)?.status === "queued");
        if (items.length) queues.set(CRAWL_QUEUE, items);
        else queues.delete(CRAWL_QUEUE);
        const item = items.find(i => (!i.slot || liveLease(i.slot, now)?.token !== i.token) && !liveLease(leaseKey(i.itemId), now));
        if (!item) return null;
        const token = randomUUID();
        leases.set(slot, { token, expiresAt: now + ttlSeconds * 1000 });
        item.slot = slot;
        item.token = token;
        return { itemId: item.itemId, leaseKey: slot, token };
      });
    },

    startCrawl(input, verifyOnly = false) {
      const { itemId: id, leaseKey: slot, token, version, ttlSeconds, jobTtl, maxAgeSeconds, latestStart } = input;
      return op("startCrawl", jobKey(id), now => {
        const job = shared(id, now);
        if (!job || now > latestStart || liveLease(slot, now)?.token !== token) return null;
        const held = liveLease(leaseKey(id), now);
        if (verifyOnly) {
          return job.status === "crawling" && job.version === version + 1 && held?.token === token ? structuredClone(job) : null;
        }
        const items = queues.get(CRAWL_QUEUE);
        const item = items?.find(i => i.itemId === id);
        if (!items || !item || item.slot !== slot || item.token !== token || held) return null;
        if (job.status !== "queued" || job.version !== version) return null;
        items.splice(items.indexOf(item), 1);
        if (!items.length) queues.delete(CRAWL_QUEUE);
        if (item.expiresAt <= now || now - (job.queuedAt ?? job.createdAt) > maxAgeSeconds * 1000) return null;
        const leaseExpiresAt = now + ttlSeconds * 1000;
        leases.set(leaseKey(id), { token, expiresAt: leaseExpiresAt });
        const reservation = leases.get(slot)!;
        reservation.expiresAt = Math.max(reservation.expiresAt, leaseExpiresAt);
        const next: CrawlJob = { ...job, version: version + 1, status: "crawling", step: "home", updatedAt: now, leaseExpiresAt };
        write(jobKey(id), next, jobTtl, now);
        return next;
      });
    },

    registerAnalysis(analysis, ttlSeconds, adopt = false) {
      const key = analysisKey(analysis.id);
      return op("registerAnalysis", key, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        const entry = live(key, now);
        const old = entry?.value as Analysis | undefined;
        if (!Number.isFinite(analysis.expiresAt) || analysis.expiresAt <= now) return null;
        if (adopt) {
          if (!old || old.ownerHash !== analysis.ownerHash) return null;
          if (old.version !== analysis.version || old.privateHops !== undefined) return structuredClone(old);
          if (analysis.expiresAt !== old.expiresAt) return null;
          analysis = old;
        } else if (old) return null;
        const job = destination(analysis.jobId, now);
        if (!job) return null;
        const record: Analysis = {
          ...analysis, jobId: job.id, privateHops: 0, version: analysis.version + Number(adopt),
          ...(job.status === "ready" ? { snapshot: job.snapshot as Snapshot, score: job.score, readyAt: job.updatedAt } : {}),
          ...(job.status === "failed" ? { jobFailure: job.failure } : {}),
        };
        if (entry) entry.value = structuredClone(record);
        else write(key, record, ttlSeconds, now);
        if (job.status === "queued" || job.status === "crawling") {
          const prior = demand(job.id, now);
          retain(job, Math.max(analysis.expiresAt, prior?.expiresAt ?? 0), prior?.value.depth ?? 0);
        }
        return structuredClone(record);
      });
    },

    finishCrawl(next, token, ttlSeconds) {
      const key = jobKey(next.id);
      return op("finishCrawl", key, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        const current = shared(next.id, now);
        if (current?.status !== "crawling" || next.version !== current.version + 1 || liveLease(leaseKey(next.id), now)?.token !== token) return false;
        const pending = demand(next.id, now);
        let result = next;
        if (next.status === "joined") {
          const target = next.joinedTo && destination(next.joinedTo, now, next.id);
          if (!target || (pending && pending.value.depth >= 3)) throw new Error("Invalid crawl join");
          result = { ...next, joinedTo: target.id };
          if (pending) {
            const prior = demand(target.id, now);
            retain(target, Math.max(pending.expiresAt, prior?.expiresAt ?? 0), Math.max(pending.value.depth + 1, prior?.value.depth ?? 0));
          }
        } else if (next.status !== "ready" && next.status !== "failed") throw new Error("Not a terminal job");
        const copy = structuredClone(result);
        values.set(key, { value: copy, expiresAt: now + ttlSeconds * 1000 });
        if (pending) retain(copy, pending.expiresAt, pending.value.depth);
        return true;
      });
    },

    getPrivateJob<S, R>(id: string) {
      return op("getPrivateJob", jobKey(id), (now) => {
        const job = shared(id, now) ?? demand(id, now)?.value.job;
        return job ? structuredClone(job) as CrawlJob<S, R> : null;
      });
    },

    get<T>(key: string) {
      return op("get", key, (now) => {
        const entry = live(key, now);
        return entry ? (structuredClone(entry.value) as T) : null;
      });
    },

    set(key, value, ttlSeconds) {
      return op("set", key, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        write(key, value, ttlSeconds, now);
      });
    },

    delete(key) {
      return op("delete", key, () => {
        values.delete(key);
      });
    },

    putIfAbsent<T>(key: string, value: T, ttlSeconds: number) {
      return op("putIfAbsent", key, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        const existing = live(key, now);
        if (existing) return { created: false, value: structuredClone(existing.value) as T };
        write(key, value, ttlSeconds, now);
        return { created: true, value: structuredClone(value) };
      });
    },

    compareAndSet<T extends Versioned>(key: string, expected: T, next: T, ttlSeconds: number) {
      return op("compareAndSet", key, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        requireNextVersion(expected, next);
        const stored = live(key, now)?.value as Partial<Versioned> | undefined;
        if (!stored || stored.version !== expected.version) return false;
        write(key, next, ttlSeconds, now);
        return true;
      });
    },

    incrementWindow(key, windowSeconds, by = 1) {
      return op("incrementWindow", key, (now) => {
        requirePositive(windowSeconds, "windowSeconds");
        const current = windows.get(key);
        if (!current || current.endsAt <= now) {
          windows.set(key, { count: by, endsAt: now + windowSeconds * 1000 });
          return by;
        }
        current.count += by;
        return current.count;
      });
    },

    acquireLease(key, ttlSeconds) {
      return op("acquireLease", key, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        if (liveLease(key, now)) return null;
        const token = randomUUID();
        leases.set(key, { token, expiresAt: now + ttlSeconds * 1000 });
        return token;
      });
    },

    renewLease(key, token, ttlSeconds) {
      return op("renewLease", key, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        const lease = liveLease(key, now);
        if (!lease || lease.token !== token) return false;
        lease.expiresAt = now + ttlSeconds * 1000;
        return true;
      });
    },

    releaseLease(key, token) {
      return op("releaseLease", key, (now) => {
        const lease = liveLease(key, now);
        if (!lease || lease.token !== token) return false;
        leases.delete(key);
        return true;
      });
    },

    enqueue(queue, itemId, ttlSeconds) {
      return op("enqueue", queue, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        const items = (queues.get(queue) ?? []).filter((item) => item.expiresAt > now);
        if (!items.some((item) => item.itemId === itemId)) {
          items.push({ itemId, expiresAt: now + ttlSeconds * 1000 });
        }
        queues.set(queue, items);
      });
    },

    claimNext(queue) {
      return op("claimNext", queue, (now) => {
        const items = queues.get(queue);
        if (!items) return null;
        let claimed: string | null = null;
        while (items.length > 0 && claimed === null) {
          const head = items.shift() as QueueEntry;
          if (head.expiresAt > now) claimed = head.itemId;
        }
        if (items.length === 0) queues.delete(queue);
        return claimed;
      });
    },

    claimWithLease(queue, leaseKeys, ttlSeconds) {
      return op("claimWithLease", queue, (now) => {
        requirePositive(ttlSeconds, "ttlSeconds");
        const items = (queues.get(queue) ?? []).filter((item) => item.expiresAt > now);
        if (items.length === 0) {
          queues.delete(queue);
          return null;
        }
        queues.set(queue, items);
        const leaseKey = leaseKeys.find((key) => !liveLease(key, now));
        if (leaseKey === undefined) return null;
        const token = randomUUID();
        leases.set(leaseKey, { token, expiresAt: now + ttlSeconds * 1000 });
        const head = items.shift() as QueueEntry;
        if (items.length === 0) queues.delete(queue);
        return { itemId: head.itemId, leaseKey, token };
      });
    },
  };
}
