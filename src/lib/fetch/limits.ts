import { createHash, createHmac } from "node:crypto";
import ipaddr from "ipaddr.js";
import type { Config } from "@/lib/config";
import type { CountDecision, Store } from "@/lib/store/types";
import { realSleep, beforeDeadline, TIMED_OUT } from "./timers";

/**
 * Per-client limits. A client is identified by SHA-256 of its network (networkOf) and a
 * daily salt derived from SESSION_SECRET. The raw IP is never stored, logged
 * or returned; only the hash reaches the Store.
 */

export const CLIENT_WINDOW_S = 3600;
const HOUR_MS = CLIENT_WINDOW_S * 1000;

/** UTC date, `YYYY-MM-DD`. */
export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** 00:00 UTC after `now`, in ms. */
export function nextUtcMidnight(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

export function dailySalt(secret: string, now: number): string {
  return createHmac("sha256", secret).update(`retrofit-client-salt:${utcDay(now)}`).digest("hex");
}

export function clientIdFor(ip: string, config: Pick<Config, "sessionSecret">, now: number): string {
  return createHash("sha256").update(`${ip}\n${dailySalt(config.sessionSecret, now)}`).digest("hex");
}

/**
 * The client's IP as the platform reports it. On Vercel, `x-real-ip` and the
 * first `x-forwarded-for` entry are set by the platform (INFERRED from Vercel's
 * header documentation; verify in Phase 7). Without either, every caller shares
 * one "unknown" client, which is the safe direction for a limit.
 */
export function clientIpFrom(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/** The network of an address: IPv4 as it is, IPv6 as its /64 (one home or one server has a whole /64). Anything else as it is. */
export function networkOf(ip: string): string {
  const bare = ip.replace(/%.*$/, "");
  if (!ipaddr.isValid(bare)) return ip;
  const address = ipaddr.process(bare);
  return address instanceof ipaddr.IPv6 ? `${address.parts.slice(0, 4).map((p) => p.toString(16)).join(":")}::/64` : address.toString();
}

export function clientIdFromRequest(request: Request, config: Pick<Config, "sessionSecret">, now: number): string {
  return clientIdFor(networkOf(clientIpFrom(request)), config, now);
}

/** Fixed one-hour windows aligned to the hour, so the retry time is known. */
export function clientWindow(now: number): { bucket: number; endsAt: number } {
  const bucket = Math.floor(now / HOUR_MS);
  return { bucket, endsAt: (bucket + 1) * HOUR_MS };
}

export type LimitResult = { readonly ok: true } | { readonly ok: false; readonly retryAt: number };

const ANALYSIS_WINDOW = "client-window";
const windowKey = (clientId: string, bucket: number, prefix = ANALYSIS_WINDOW) => `${prefix}:${clientId}:${bucket}`;

/** Counts one call in the client's hourly window under `prefix`: every call counts; more than `limit` is refused until the hour ends. */
export async function countClientWindow(store: Store, prefix: string, limit: number, clientId: string, now: number): Promise<LimitResult> {
  const { bucket, endsAt } = clientWindow(now);
  const count = await store.incrementWindow(windowKey(clientId, bucket, prefix), ttlUntil(endsAt, now));
  return count > limit ? { ok: false, retryAt: endsAt } : { ok: true };
}

/** Counts one analysis (visitor route): every call counts. */
export function countClientAnalysis(store: Store, config: Pick<Config, "analysesPerClientHour">, clientId: string, now: number): Promise<LimitResult> {
  return countClientWindow(store, ANALYSIS_WINDOW, config.analysesPerClientHour, clientId, now);
}

/** Counts one analysis of a signed-in account, whatever its network (from BILLING_START on). */
export function countAccountAnalysis(store: Store, config: Pick<Config, "analysesPerClientHour">, accountId: string, now: number): Promise<LimitResult> {
  return countClientWindow(store, "account-window", config.analysesPerClientHour, accountId, now);
}

/** Version 1 markers from old writers can stay pending for at most ten seconds. */
export const COUNT_PENDING_TTL_S = 10;
const DECISION_WAIT_MS = 50;
export const DECISION_WAIT_LIMIT_MS = 1000;

interface CountOnceOptions {
  readonly sleep?: (ms: number) => Promise<void>;
  /** Elapsed time, independent of a fixed fixture date. */
  readonly now?: () => number;
  readonly clock?: () => number;
  readonly deadline?: number;
  readonly endsAt?: number;
}

/** One atomic decision. Only a legacy pending marker needs observation. A missing reply allows a read, never another increment. */
export async function countOnce(
  store: Store,
  marker: string,
  counter: string,
  ttlSeconds: number,
  limit: number,
  opts: CountOnceOptions = {},
): Promise<CountDecision> {
  const now = opts.now ?? Date.now;
  const clock = opts.clock ?? Date.now;
  const end = now() + DECISION_WAIT_LIMIT_MS;
  const cutoff = Math.min(opts.endsAt ?? Infinity, opts.deadline ?? Infinity, clock() + DECISION_WAIT_LIMIT_MS);
  const remaining = () => Math.min(end - now(), cutoff - clock());
  for (;;) {
    const waitMs = remaining();
    if (waitMs <= 0) return "undecided";
    try {
      const decision = await beforeDeadline(store.countOnce({ marker, counter, ttlSeconds, limit, endsAt: opts.endsAt, waitMs, deadline: cutoff }), waitMs);
      if (decision === TIMED_OUT || clock() >= cutoff) return "undecided";
      if (decision !== "undecided") return decision;
    } catch {
      const left = remaining();
      if (left <= 0) return "undecided";
      const proof = await beforeDeadline(store.get<{ state?: string }>(marker).catch(() => null), left);
      return proof !== TIMED_OUT && proof?.state === "counted" && remaining() > 0 ? "admitted" : "undecided";
    }
    if (remaining() <= DECISION_WAIT_MS) return "undecided";
    await (opts.sleep ?? realSleep)(DECISION_WAIT_MS);
  }
}

export const shortHash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);
export const ttlUntil = (endsAt: number, now: number) => Math.max(1, Math.ceil((endsAt - now) / 1000));

/**
 * Counts one origin for the score API (contract validation rule 6): repeat
 * requests for the same origin by the same client in the same window do not
 * count, so polling a running score never uses up the limit.
 */
export async function countClientOrigin(
  store: Store,
  config: Pick<Config, "analysesPerClientHour">,
  clientId: string,
  origin: string,
  now: number,
  options: Pick<CountOnceOptions, "clock" | "deadline"> = {},
): Promise<LimitResult | { readonly ok: false; readonly undecided: true }> {
  const { bucket, endsAt } = clientWindow(now);
  const decision = await countOnce(store, clientOriginMarker(clientId, bucket, origin), windowKey(clientId, bucket), ttlUntil(endsAt, now), config.analysesPerClientHour, { ...options, endsAt });
  if (decision === "undecided") return { ok: false, undecided: true };
  return decision === "admitted" ? { ok: true } : { ok: false, retryAt: endsAt };
}

/** The count-once marker of one origin for one client in one window. */
export const clientOriginMarker = (clientId: string, bucket: number, origin: string) => `client-origin:${clientId}:${bucket}:${shortHash(origin)}`;
