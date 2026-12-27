import { Agent, request } from "undici";
import type { Config } from "@/lib/config";
import { KEPT_HEADERS, type KeptHeaders } from "@/lib/snapshot/types";
import type { Store } from "@/lib/store/types";
import { FetchTimeoutError, InvalidRedirect, NotPublicError, PrivatePathRefused, TooManyRedirects } from "./errors";
import { guardedLookup, resolvePublic, systemResolver, type Resolver } from "./guard";
import { validateUrl } from "./url";

export const MAX_REDIRECTS = 5;

/**
 * Per-host pacing slot (`createPacer`). `host` is `URL.host`. The crawl delay
 * is honored in full (up to one day). It never resolves after `notAfter` (ms):
 * a slot that would start later, or a deadline that passes during its store
 * calls or wait, throws CrawlDelayTooLong. `follow` sends at once after it
 * resolves, with no other wait between, so no request starts after `notAfter`.
 */
export type Pace = (host: string, crawlDelaySeconds?: number, notAfter?: number) => Promise<void>;

/** The robots surface `guardedFetch` needs; `createRobots` returns one. */
export interface RobotsChecker {
  /**
   * Throws RobotsBlocked or RobotsUnavailable. A robots.txt request it makes
   * starts no later than `opts.notAfter` and follows no redirect to `opts.privatePath`.
   * On permission, returns the same record's Crawl-delay in seconds, if any.
   */
  check(url: URL, opts?: FetchOptions): Promise<number | undefined>;
}

export interface FetchContext {
  readonly config: Config;
  readonly store: Pick<Store, "get" | "set">;
  readonly robots: RobotsChecker;
  readonly pace: Pace;
  /** Resolver used before connecting and at connect time. Defaults to the system resolver. */
  readonly lookup?: Resolver;
  /** Overrides the RetrofitBot user agent string. */
  readonly userAgent?: string;
}

/** Context for requests that skip the robots check (robots.txt itself). */
export type RawFetchContext = Omit<FetchContext, "robots">;

/** Per-call limits of `guardedFetch` and `rawGuardedGet`; they apply to every hop of the redirect chain. */
export interface FetchOptions {
  /**
   * Latest time (ms, the pacer's clock) at which any request of this call,
   * including robots.txt and redirect hops, may start. A later slot throws
   * CrawlDelayTooLong before contact.
   */
  readonly notAfter?: number;
  /** Paths that are never requested (given URL.pathname): a matching URL or redirect target throws PrivatePathRefused before contact. */
  readonly privatePath?: (pathname: string) => boolean;
  /** Skip non-2xx bodies when only the status and retry guidance matter. */
  readonly successBodyOnly?: boolean;
}

export interface RawGetOptions extends FetchOptions {
  /** Read the body whatever the content type (robots.txt is often served without one). */
  readonly anyContentType?: boolean;
}

export interface FetchResult {
  /** Final URL after redirects. */
  readonly url: string;
  readonly status: number;
  /** Only content-type, x-robots-tag and access-control-allow-origin. */
  readonly headers: KeptHeaders;
  /** Transient final response metadata, as delay seconds or a date. Never part of the snapshot headers. */
  readonly retryAfter?: number | Date;
  /** Null for a skipped body or when the content type is not HTML, text, XML or JSON. */
  readonly body: string | null;
  /** True when the body was cut at FETCH_MAX_BYTES. */
  readonly truncated: boolean;
  /** Every redirect target followed, in order. */
  readonly redirects: string[];
}

export function retrofitUserAgent(config: Pick<Config, "publicOrigin">): string {
  return `RetrofitBot/0.1 (+${config.publicOrigin}/bot)`;
}

const ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,application/json;q=0.8,*/*;q=0.1";
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

// One Agent per (config, resolver): global fetch ignores a custom lookup, so every
// request goes through undici `request` with this Agent's connect-time guard.
const agents = new WeakMap<Config, WeakMap<Resolver, Agent>>();

function agentFor(config: Config, resolver: Resolver): Agent {
  let byResolver = agents.get(config);
  if (!byResolver) {
    byResolver = new WeakMap();
    agents.set(config, byResolver);
  }
  let agent = byResolver.get(resolver);
  if (!agent) {
    agent = new Agent({
      connect: { lookup: guardedLookup(config, resolver), timeout: config.fetchTimeoutMs },
      headersTimeout: config.fetchTimeoutMs,
      bodyTimeout: config.fetchTimeoutMs,
    });
    byResolver.set(resolver, agent);
  }
  return agent;
}

function headerValue(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v.join(", ") : v;
}

/** Reject duplicate fields, non-integer delays and dates that a permissive Date parser would normalize. */
function parseRetryAfter(value: string | string[] | undefined): number | Date | undefined {
  if (typeof value !== "string") return undefined;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) ? seconds : undefined;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toUTCString() === value ? date : undefined;
}

function isReadableType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  const mime = (contentType.split(";")[0] ?? "").trim().toLowerCase();
  return mime.startsWith("text/") || mime === "application/json" || mime.endsWith("+json") || mime === "application/xml" || mime.endsWith("+xml");
}

function decode(bytes: Buffer, contentType: string | undefined): string {
  const charset = /charset=["']?([\w.:-]+)/i.exec(contentType ?? "")?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function notPublicCause(e: unknown): NotPublicError | undefined {
  if (e instanceof NotPublicError) return e;
  if (e instanceof Error && e.cause instanceof NotPublicError) return e.cause;
  return undefined;
}

type HopResult = Omit<FetchResult, "url" | "redirects"> & { location: string | undefined };

/** One GET within FETCH_TIMEOUT_MS: headers and body stream share the deadline. */
async function sendOnce(url: URL, ctx: RawFetchContext, resolver: Resolver, opts: RawGetOptions): Promise<HopResult> {
  const { config } = ctx;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.fetchTimeoutMs);
  try {
    const res = await request(url, {
      method: "GET",
      dispatcher: agentFor(config, resolver),
      signal: controller.signal,
      headers: {
        "user-agent": ctx.userAgent ?? retrofitUserAgent(config),
        accept: ACCEPT,
        "accept-encoding": "identity",
      },
    });
    // Destroying the body (redirect, metadata only, truncation) emits an abort error; it is expected.
    res.body.on("error", () => {});
    const headers: KeptHeaders = {};
    for (const name of KEPT_HEADERS) {
      const v = headerValue(res.headers[name]);
      if (v !== undefined) headers[name] = v;
    }
    const location = headerValue(res.headers.location);
    if (opts.successBodyOnly && (res.statusCode < 200 || res.statusCode >= 300)) {
      res.body.destroy();
      const retryAfter = res.statusCode >= 400 ? parseRetryAfter(res.headers["retry-after"]) : undefined;
      return { status: res.statusCode, location, headers, retryAfter, body: null, truncated: false };
    }
    if ((REDIRECT_STATUS.has(res.statusCode) && location) || !(opts.anyContentType || isReadableType(headers["content-type"]))) {
      res.body.destroy();
      return { status: res.statusCode, location, headers, body: null, truncated: false };
    }
    const max = config.fetchMaxBytes;
    const chunks: Buffer[] = [];
    let total = 0;
    let truncated = false;
    for await (const chunk of res.body as AsyncIterable<Buffer>) {
      chunks.push(chunk);
      total += chunk.length;
      if (total > max) {
        truncated = true;
        break;
      }
    }
    const bytes = Buffer.concat(chunks).subarray(0, max);
    return { status: res.statusCode, location, headers, body: decode(bytes, headers["content-type"]), truncated };
  } catch (e) {
    const np = notPublicCause(e);
    if (np) throw np;
    if (controller.signal.aborted) throw new FetchTimeoutError(url.href);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Each hop: private-path rule, address check, robots (when given), pacing slot
 * (the full crawl delay, refused past `opts.notAfter`), then the request.
 * Redirect targets are re-validated with validateUrl; at most MAX_REDIRECTS hops.
 */
async function follow(start: URL, ctx: RawFetchContext, robots: RobotsChecker | null, opts: RawGetOptions): Promise<FetchResult> {
  const resolver = ctx.lookup ?? systemResolver;
  const redirects: string[] = [];
  let current = start;
  for (;;) {
    if (opts.privatePath?.(current.pathname)) throw new PrivatePathRefused(current.href);
    await resolvePublic(current.hostname, ctx.config, resolver);
    const crawlDelay = await robots?.check(current, { notAfter: opts.notAfter, privatePath: opts.privatePath });
    await ctx.pace(current.host, crawlDelay, opts.notAfter);
    const { location, ...hop } = await sendOnce(current, ctx, resolver, opts);
    if (REDIRECT_STATUS.has(hop.status) && location) {
      if (redirects.length >= MAX_REDIRECTS) throw new TooManyRedirects(start.href);
      let target: URL;
      try {
        target = new URL(location, current);
      } catch {
        if (!robots) throw new NotPublicError("invalid redirect target");
        throw new InvalidRedirect();
      }
      current = validateUrl(target.href, ctx.config);
      redirects.push(current.href);
      continue;
    }
    return { url: current.href, ...hop, redirects };
  }
}

/**
 * Guarded GET without any robots check. Used for robots.txt itself.
 * Still applies validateUrl, the address guard (before and at connect time),
 * pacing, limits and redirect re-validation.
 */
export async function rawGuardedGet(url: URL, ctx: RawFetchContext, opts: RawGetOptions = {}): Promise<FetchResult> {
  return follow(validateUrl(url.href, ctx.config), ctx, null, opts);
}

/**
 * Reads one public URL: guarded lookup, robots per origin, pacing per host,
 * RetrofitBot UA, no cookies, manual redirects (each hop re-validated),
 * body cut at FETCH_MAX_BYTES, FETCH_TIMEOUT_MS per request.
 * Throws NotPublicError, RobotsBlocked, RobotsUnavailable, FetchTimeoutError,
 * TooManyRedirects, and with `opts`, PrivatePathRefused or CrawlDelayTooLong.
 */
export async function guardedFetch(url: URL, ctx: FetchContext, opts: FetchOptions = {}): Promise<FetchResult> {
  return follow(validateUrl(url.href, ctx.config), ctx, ctx.robots, opts);
}
