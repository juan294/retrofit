import { beginInvocation, dispatchQueued, startCrawlJob } from "@/lib/analysis/capacity";
import { reportBody } from "@/lib/analysis/record";
import { withDefaultScheme } from "@/lib/analysis/address";
import { agentTexts, COUNTING_RETRY_S, type AgentErrorCode } from "@/lib/analysis/texts";
import { VISITOR_COOKIE } from "@/lib/analysis/visitor";
import { homeRetryAt, isQueueExpired, readJobMarkingStale, type CrawlJob } from "@/lib/crawl/jobs";
import { readApiKey } from "@/lib/billing/api-keys";
import { accountPlan, billingStarted } from "@/lib/billing/entitlements";
import { countAccountSite } from "@/lib/billing/daily-sites";
import { planOf, type PlanId } from "@/lib/billing/plans";
import { NotPublicError } from "@/lib/fetch/errors";
import { clientIdFromRequest, countClientOrigin, nextUtcMidnight } from "@/lib/fetch/limits";
import { beforeDeadline, realSleep, TIMED_OUT } from "@/lib/fetch/timers";
import { validateUrl } from "@/lib/fetch/url";
import type { ServerDeps } from "@/lib/server/runtime";

/**
 * GET /api/score?url= (docs/research/score-tool-contract.md, Surface 1). Open to
 * agents: CORS `*`, no cookie is read or set, no analysis id or preview path is
 * ever returned. Validation rules 1 to 10 of the contract run in order. With an API key
 * (`Authorization: Bearer rk_retrofit_...`, for servers: the preflight does not allow the header) rule 6
 * counts per account with the plan's limit.
 */

export const MAX_REPORT_BYTES = 16 * 1024;
const POLL_MS = 250;
const MAX_QUEUED_POLL_MS = 2000;
const RUNNING_RETRY_S = 20;
const BUSY_RETRY_S = 120;

const HTTP: Record<AgentErrorCode, number> = {
  missing_url: 400,
  invalid_url: 400,
  not_public: 400,
  robots_blocked: 422,
  robots_unavailable: 503,
  crawl_error: 502,
  stale: 503,
  queue_expired: 503,
  client_limit: 429,
  daily_limit: 429,
  unavailable: 503,
  method_not_allowed: 405,
  invalid_key: 401,
  plan_required: 403,
};

function headers(retryAfterSeconds?: number): Headers {
  const h = new Headers({ "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" });
  if (retryAfterSeconds !== undefined) h.set("retry-after", String(retryAfterSeconds));
  return h;
}

function json(status: number, body: Record<string, unknown>): Response {
  const retry = typeof body.retryAfterSeconds === "number" ? body.retryAfterSeconds : undefined;
  return new Response(JSON.stringify(body), { status, headers: headers(retry) });
}

function error(code: AgentErrorCode, message: string, o: { retryAfterSeconds?: number; retryAt?: Date } = {}): Response {
  return json(HTTP[code], {
    status: "error",
    error: code,
    message,
    ...(o.retryAfterSeconds !== undefined ? { retryAfterSeconds: o.retryAfterSeconds } : {}),
    ...(o.retryAt ? { retryAt: o.retryAt.toISOString() } : {}),
  });
}

const fixed = (code: "missing_url" | "invalid_url" | "not_public" | "robots_blocked" | "crawl_error" | "method_not_allowed" | "invalid_key" | "plan_required") => error(code, agentTexts[code]);
const unavailable = () => error("unavailable", agentTexts.unavailable, { retryAfterSeconds: BUSY_RETRY_S });
const runningResponse = () => json(202, { status: "running", retryAfterSeconds: RUNNING_RETRY_S, message: agentTexts.running });
/** A job held back because the site's daily count was undecided (agentTexts.countingSite says 2 seconds). */
const countingSite = () => error("unavailable", agentTexts.countingSite, { retryAfterSeconds: COUNTING_RETRY_S });
const secondsUntil = (at: number, now: number) => Math.max(0, Math.ceil((at - now) / 1000));

/** Validation rule 4: NotPublicError.reason (free text, url.ts) to the contract's error code. */
export function codeForNotPublicReason(reason: string): "missing_url" | "invalid_url" | "not_public" {
  switch (reason) {
    case "empty":
      return "missing_url";
    case "too long":
    case "not a URL":
    case "scheme":
    case "credentials":
      return "invalid_url";
    default:
      // "port", "IP literal", "no public suffix", and the guard's resolution reasons.
      return "not_public";
  }
}

/** OPTIONS /api/score. */
export function handleScoreOptions(): Response {
  const h = headers();
  h.set("access-control-allow-methods", "GET");
  return new Response(null, { status: 204, headers: h });
}

/** Any method other than GET and OPTIONS. */
export function handleScoreMethodNotAllowed(): Response {
  return fixed("method_not_allowed");
}

// At the deadline only a read that settles in this turn can count. A zero-ms timer would add a millisecond.
const endOfTurn = () => new Promise<void>((resolve) => process.nextTick(resolve));

/** One deadline for every stage, including the body of each read. A zero-wait fixture still makes its first read. */
function scoreBudget(deps: ServerDeps, startedAt: number) {
  const deadline = deps.config.scoreWaitMs === 0 ? undefined : startedAt + deps.config.scoreWaitMs;
  async function run<T>(task: () => Promise<T>, finalRead = false): Promise<T | typeof TIMED_OUT> {
    if (deadline === undefined) return task();
    const remaining = deadline - deps.clock();
    if (!Number.isFinite(remaining) || remaining < 0 || (remaining === 0 && !finalRead)) return TIMED_OUT;
    const result = await beforeDeadline(task(), remaining, remaining === 0 ? endOfTurn : undefined);
    // A reply can arrive after the deadline before the timer callback runs.
    return deps.clock() <= deadline ? result : TIMED_OUT;
  }
  return { deadline, run };
}

type ScoreBudget = ReturnType<typeof scoreBudget>;

/** An omitted id uses the network's daily salt at the time of the count. */
interface ScoreWindow {
  readonly id?: string;
  readonly limit: number;
}

/** The hourly windows a call counts in, and with a key from BILLING_START on the account whose daily sites it counts in. */
interface ScoreCaller {
  readonly windows: readonly ScoreWindow[];
  readonly daily?: { readonly accountId: string; readonly plan: PlanId | null };
}

/**
 * The caller of rule 6. Without a key: the network, with the anonymous limit, and no read. With a key of
 * an account: the account (all its keys together) with its plan's limit. A key that is malformed, unknown
 * or revoked is refused (401), and so is one whose account's plan has no API keys any more (403): a key
 * never becomes an anonymous call. Before BILLING_START, and when the plan cannot be read, a key gives no
 * capacity: the call counts against its network exactly as an anonymous one, and also per account with
 * the anonymous limit. Throws when the key cannot be looked up.
 */
async function scoreCaller(request: Request, deps: ServerDeps, budget: ScoreBudget): Promise<ScoreCaller | Response> {
  const network: ScoreWindow = { limit: deps.config.analysesPerClientHour };
  const key = readApiKey(request);
  if (key.kind === "none") return { windows: [network] };
  const accountId = key.kind === "key" ? await budget.run(() => deps.accounts.findApiKeyAccount(key.hash)) : null;
  if (accountId === TIMED_OUT) return unavailable();
  if (accountId === null) {
    const refused = fixed("invalid_key");
    refused.headers.set("www-authenticate", "Bearer");
    return refused;
  }
  const account = (limit: number): ScoreWindow => ({ id: `account-${accountId}`, limit });
  if (!billingStarted(deps)) return { windows: [network, account(network.limit)] };
  const plan = await budget.run(() => accountPlan(deps, accountId));
  if (plan === TIMED_OUT) return unavailable();
  if (plan === null) return { windows: [network, account(network.limit)], daily: { accountId, plan } };
  const limit = planOf(plan).limits.scoresPerHour;
  return limit === null ? fixed("plan_required") : { windows: [account(limit)], daily: { accountId, plan } };
}

export async function handleScore(request: Request, deps: ServerDeps): Promise<Response> {
  const invocation = beginInvocation(deps);
  if (!invocation) return unavailable();

  // Rule 1: method.
  if (request.method === "OPTIONS") return handleScoreOptions();
  if (request.method !== "GET") return handleScoreMethodNotAllowed();

  // Rule 2: exactly one url.
  const values = new URL(request.url).searchParams.getAll("url");
  if (values.length > 1) return fixed("invalid_url");
  const raw = values[0] ?? "";
  if (raw.trim() === "") return fixed("missing_url");

  // Rules 3 to 5: https:// prefix, validateUrl, origin as the job key.
  let origin: string;
  try {
    origin = validateUrl(withDefaultScheme(raw), deps.config).origin;
  } catch (e) {
    if (e instanceof NotPublicError) return fixed(codeForNotPublicReason(e.reason));
    return unavailable();
  }

  try {
    // Rule 6: client limit, each origin counted once per client per window.
    const budget = scoreBudget(deps, invocation.startedAt);
    const caller = await scoreCaller(request, deps, budget);
    if (caller instanceof Response) return caller;
    // Another call for this origin by this client is still being counted: retry in a moment.
    const counting = () => error("unavailable", agentTexts.counting, { retryAfterSeconds: COUNTING_RETRY_S });
    const limited = (at: number, text: (retryAfterSeconds: number, retryAt: Date) => string) => {
      const retryAfterSeconds = secondsUntil(at, deps.clock());
      const retryAt = new Date(at);
      return error("client_limit", text(retryAfterSeconds, retryAt), { retryAfterSeconds, retryAt });
    };
    for (const window of caller.windows) {
      const limit = await budget.run(() => {
        const now = deps.clock();
        const id = window.id ?? clientIdFromRequest(request, deps.config, now);
        return countClientOrigin(deps.store, { analysesPerClientHour: window.limit }, id, origin, now, { clock: deps.clock, deadline: budget.deadline });
      });
      if (limit === TIMED_OUT) return unavailable();
      if (!limit.ok && "undecided" in limit) return counting();
      if (!limit.ok) return limited(limit.retryAt, (s, at) => agentTexts.client_limit(window.limit, s, at));
    }
    const daily = caller.daily;
    if (daily) {
      const sites = await budget.run(() => countAccountSite(deps, daily.accountId, daily.plan, origin, deps.clock(), budget.deadline));
      if (sites === TIMED_OUT) return unavailable();
      if (!sites.ok && "undecided" in sites) return counting();
      if (!sites.ok) return limited(sites.retryAt, (s, at) => agentTexts.account_limit(sites.limit, s, at));
    }

    // Rule 7: start or join, capacity and daily cap, then dispatch.
    const crawl = await budget.run(() => startCrawlJob(deps, origin, { deadline: budget.deadline }));
    if (crawl === TIMED_OUT) return unavailable();
    // The site's daily count is undecided: nothing was queued; retry in a moment.
    if (!crawl.ok && crawl.code === "counting") return countingSite();
    if (!crawl.ok && crawl.code === "home_unavailable") return homeUnavailable(crawl.retryAt, deps.clock());
    if (!crawl.ok) {
      return error("daily_limit", agentTexts.daily_limit, { retryAfterSeconds: secondsUntil(crawl.retryAt, deps.clock()), retryAt: new Date(crawl.retryAt) });
    }
    // Reuse already read the complete ready report. Arrival dispatch still runs on every request.
    if (crawl.job.status === "ready") return readyReport(crawl.job, deps);
    const observed = deps.clock();
    const onTimeout = () => respondFor(crawl.job, deps);
    const dispatched = await budget.run(() => {
      // The dispatch may outlive this response, under the invocation's own worker deadline.
      const task = dispatchQueued(deps, invocation);
      deps.waitUntil(task);
      return task.catch(() => 0);
    });
    if (dispatched === TIMED_OUT) return onTimeout();

    // Rules 8 and 9: wait for a final state, then map it.
    // Only reuse a recent queued read. Active work gets an immediate check after dispatch.
    const queuedAt = !crawl.created && crawl.job.status === "queued" && deps.clock() - observed < POLL_MS ? observed : undefined;
    const job = await waitForJob(deps, crawl.job, queuedAt, budget);
    return job === TIMED_OUT ? onTimeout() : respondFor(job, deps);
  } catch (e) {
    console.error("GET /api/score failed:", e instanceof Error ? e.message : String(e));
    return unavailable();
  }
}

function running(job: CrawlJob, deps: ServerDeps): boolean {
  return (job.status === "queued" && !isQueueExpired(job, deps.config, deps.clock())) || job.status === "crawling";
}

async function waitForJob(deps: ServerDeps, initial: CrawlJob, observed: number | undefined, budget: ScoreBudget): Promise<CrawlJob | null | typeof TIMED_OUT> {
  const sleep = deps.sleep ?? realSleep;
  let slot = observed ?? deps.clock();
  let interval = POLL_MS;
  let previous: CrawlJob | typeof TIMED_OUT = TIMED_OUT;
  for (;;) {
    const sent = deps.clock();
    const job: CrawlJob | null | typeof TIMED_OUT = observed !== undefined && previous === TIMED_OUT
      ? initial : await budget.run(() => readJobMarkingStale(deps, initial.id), previous !== TIMED_OUT);
    if (job === TIMED_OUT) return previous;
    const now = deps.clock();
    if (!job || !running(job, deps) || budget.deadline === undefined || now >= budget.deadline) return job;
    previous = job;

    // Schedule by start time. A slow read consumes missed slots without delaying subsequent active checks.
    if (job.status === "crawling") interval = POLL_MS;
    do {
      slot += interval;
      if (job.status === "queued") interval = Math.min(interval * 2, MAX_QUEUED_POLL_MS);
    } while (slot < now);
    // Leave room for the last measured round trip. Zero-cost reads can still finish exactly at the deadline.
    const lastStart = budget.deadline - Math.max(0, now - sent);
    const pause = Math.min(slot, lastStart) - now;
    if (pause > 0 && await budget.run(() => sleep(pause)) === TIMED_OUT) return job;
  }
}

function respondFor(job: CrawlJob | null, deps: ServerDeps): Response {
  if (!job) return unavailable();
  const now = deps.clock();
  switch (job.status) {
    case "ready":
      return readyReport(job, deps);
    case "queued":
      if (isQueueExpired(job, deps.config, now)) return error("queue_expired", agentTexts.queue_expired, { retryAfterSeconds: BUSY_RETRY_S });
    // falls through: a live queued job answers like a crawling one.
    case "crawling":
      return runningResponse();
    case "failed":
      return failureResponse(job, now);
    default:
      return unavailable();
  }
}

function homeUnavailable(at: number | null, now: number): Response {
  if (at === null || !Number.isFinite(now)) return unavailable();
  const retryAt = new Date(at);
  return error("unavailable", agentTexts.homeUnavailable(retryAt), { retryAfterSeconds: Math.max(1, secondsUntil(at, now)), retryAt });
}

function failureResponse(job: CrawlJob, now: number): Response {
  if (job.failure?.code === "home_unavailable") return homeUnavailable(homeRetryAt(job.failure), now);
  if (job.failure?.code === "home_address") return fixed("crawl_error");
  const code = job.failure?.code;
  switch (code) {
    case "robots_blocked":
    case "not_public":
    case "crawl_error":
      return fixed(code);
    case "stale":
      return error("stale", agentTexts.stale, { retryAfterSeconds: 0 });
    case "counting":
      // This call joined a job whose daily count came back undecided.
      return countingSite();
    case "daily_limit": {
      // A job that another request failed at the daily cap.
      const midnight = nextUtcMidnight(now);
      return error("daily_limit", agentTexts.daily_limit, { retryAfterSeconds: secondsUntil(midnight, now), retryAt: new Date(midnight) });
    }
    case "robots_unavailable": {
      const at = job.failure?.retryAt ? Date.parse(job.failure.retryAt) : Number.NaN;
      if (Number.isNaN(at)) return unavailable();
      const retryAfterSeconds = secondsUntil(at, now);
      const retryAt = new Date(at);
      return error("robots_unavailable", agentTexts.robots_unavailable(retryAfterSeconds, retryAt), { retryAfterSeconds, retryAt });
    }
    default:
      return unavailable();
  }
}

/** Rule 10: the report is at most 16 KB and names no analysis, preview path or cookie. */
function readyReport(job: CrawlJob, deps: ServerDeps): Response {
  if (typeof job.score !== "object" || job.score === null) return unavailable();
  const text = JSON.stringify(reportBody(job.score, job.updatedAt, deps.config));
  const origin = deps.config.publicOrigin;
  const leaks = [`${origin}/r/`, `${origin}/p/`, `"analysisId"`, VISITOR_COOKIE];
  if (Buffer.byteLength(text) > MAX_REPORT_BYTES || leaks.some((s) => text.includes(s))) {
    console.error("GET /api/score refused a report that failed the size or leak check.");
    return unavailable();
  }
  return new Response(text, { status: 200, headers: headers() });
}
