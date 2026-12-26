import { beginInvocation } from "@/lib/analysis/capacity";
import { isSameOrigin, startAnalysis } from "@/lib/analysis/run";
import { visitorTexts } from "@/lib/analysis/texts";
import { resolveVisitor } from "@/lib/analysis/visitor";
import { readAccount } from "@/lib/accounts/session";
import { billingStarted } from "@/lib/billing/entitlements";
import { freeCountOf } from "@/lib/billing/free-limit";
import { clientIdFromRequest } from "@/lib/fetch/limits";
import type { ServerDeps } from "@/lib/server/runtime";
import { readLimitedBody } from "./body";
import { json } from "./json";

export const MAX_BODY_BYTES = 8192;

const tooLarge = () => json(413, { error: "too_large", message: visitorTexts.tooLarge });

function urlFrom(text: string): string | null {
  try {
    const body = JSON.parse(text) as { url?: unknown } | null;
    return typeof body?.url === "string" ? body.url : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/analyze `{url}` -> 200 `{id}`. Same-origin only (403 otherwise).
 * Sets the visitor cookie when absent. A signed-in visitor's analysis is attached to the account. Errors: 400 not_public, 413 too_large,
 * 429 client_limit, account_limit (after BILLING_START, an account past its sites of the day) or daily_limit (`{error, message, retryAt?}`), 403 free_limit (after BILLING_START, a visitor
 * without an account past the free analyses: the page shows the sign-in form), 503 unavailable,
 * and 503 counting (`{error, message, retryAfterSeconds}` with Retry-After) while
 * the site's daily count is undecided: no analysis is created, so the page retries.
 * Every request, including the early returns, dispatches queued work.
 */
export async function handleAnalyze(request: Request, deps: ServerDeps): Promise<Response> {
  const invocation = beginInvocation(deps);
  if (!invocation) return json(503, { error: "unavailable", message: visitorTexts.unavailable });
  if (!isSameOrigin(request, deps.config)) return json(403, { error: "cross_origin", message: visitorTexts.crossOrigin });
  const visitor = resolveVisitor(request, deps.config);
  try {
    const text = await readLimitedBody(request, MAX_BODY_BYTES);
    if (text === "too large") return tooLarge();
    const rawUrl = urlFrom(text);
    if (rawUrl === null) return json(400, { error: "not_public", message: visitorTexts.notPublic }, visitor.setCookie);
    const clientId = clientIdFromRequest(request, deps.config, deps.clock());
    // readAccount reads nothing without an account cookie, so the anonymous path is unchanged.
    const account = await readAccount(request, deps);
    const free = !account && billingStarted(deps) ? freeCountOf(request, visitor.hash, deps) : null;
    const outcome = await startAnalysis(deps, { rawUrl, ownerHash: visitor.hash, clientId, invocation, accountId: account?.accountId, free });
    if (outcome.ok) return json(200, { id: outcome.id }, visitor.setCookie);
    const { status, code, message } = outcome;
    const retryAt = "retryAt" in outcome ? outcome.retryAt : undefined;
    const retryAfterSeconds = "retryAfterSeconds" in outcome ? outcome.retryAfterSeconds : undefined;
    const res = json(status, { error: code, message, retryAt, retryAfterSeconds }, visitor.setCookie);
    if (retryAfterSeconds !== undefined) res.headers.set("retry-after", String(retryAfterSeconds));
    return res;
  } catch (e) {
    console.error("POST /api/analyze failed:", e instanceof Error ? e.message : String(e));
    return json(503, { error: "unavailable", message: visitorTexts.unavailable }, visitor.setCookie);
  }
}
