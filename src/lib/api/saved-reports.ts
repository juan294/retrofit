import { findOwnedAnalysis, requesterOf } from "@/lib/analysis/owner";
import { analysisHost, copiedView, type ReadyAnalysis, isAnalysisId, readAnalysisView, readyAnalysis, reportBody } from "@/lib/analysis/record";
import { isSameOrigin } from "@/lib/analysis/run";
import type { ServerDeps } from "@/lib/server/runtime";
import { SAVE_REPORT_TEXT } from "@/lib/site/account-texts";
import { rejectStaleSession } from "./account-post";
import { readSmallBody } from "./body";
import { refuseFeature } from "./entitled";
import { json } from "./json";

function reportInput(a: ReadyAnalysis, config: ServerDeps["config"]) {
  const report = reportBody(a.score, a.readyAt, config);
  const fetchedAt = typeof report.fetchedAt === "string" ? report.fetchedAt : new Date(a.readyAt).toISOString();
  return { host: analysisHost(a), report, fetchedAt };
}

/** After a lost reply check the account's existing copies. Never start, finish or save an analysis here. */
export async function checkSavedReport(request: Request, deps: Pick<ServerDeps, "config" | "store" | "accounts" | "clock">): Promise<Response> {
  const missing = () => json(404, { error: "not_found", message: SAVE_REPORT_TEXT.notFound });
  try {
    const stale = await rejectStaleSession(request, deps, SAVE_REPORT_TEXT.signedOut);
    if (stale) return stale;
    const id = new URL(request.url).searchParams.get("analysisId") ?? "";
    const { analysis, account } = await findOwnedAnalysis(id, requesterOf(request, deps.config), deps);
    if (!account) return json(401, { error: "signed_out", message: SAVE_REPORT_TEXT.signedOut });
    const copy = analysis && copiedView(analysis, deps.clock());
    const ready = copy && readyAnalysis(copy);
    if (!ready) return missing();
    const { host, fetchedAt } = reportInput(ready, deps.config);
    const saved = (await deps.accounts.listSavedReports(account.accountId))
      .find(r => r.host === host && Date.parse(r.fetchedAt) === Date.parse(fetchedAt));
    return saved ? json(200, { id: saved.id, message: SAVE_REPORT_TEXT.alreadySaved, href: `/account/reports/${saved.id}` }) : missing();
  } catch {
    return json(503, { error: "unavailable", message: SAVE_REPORT_TEXT.unavailable });
  }
}

function analysisIdFrom(text: string): string | null {
  try {
    const body = JSON.parse(text) as { analysisId?: unknown } | null;
    return typeof body?.analysisId === "string" && isAnalysisId(body.analysisId) ? body.analysisId : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/account/reports `{analysisId}` -> 200 `{id, message, href}`: "Save this report" on a
 * results page. Same-origin only (403). The visitor must still be signed in (401 signed_out)
 * with the same session (409 stale_session) and own the analysis through the visitor cookie
 * or attached account (404 not_found). The ready report (the
 * contract's ScoreReport, as `?include=result` returns it) is copied to the account's saved
 * reports, so it outlives the analysis; saving it again answers the first copy with the
 * already-saved text. 403 plan_required or 503 billing_unavailable (entitled.ts), 409 not_ready before the score exists, 409 full past MAX_SAVED_REPORTS;
 * 503 unavailable.
 */
export async function handleSaveReport(request: Request, deps: Pick<ServerDeps, "config" | "store" | "accounts" | "billing" | "clock">): Promise<Response> {
  if (!isSameOrigin(request, deps.config)) return json(403, { error: "cross_origin", message: SAVE_REPORT_TEXT.crossOrigin });
  try {
    const text = await readSmallBody(request);
    const stale = await rejectStaleSession(request, deps, SAVE_REPORT_TEXT.signedOut);
    if (stale) return stale;
    const id = (text === "too large" ? null : analysisIdFrom(text)) ?? "";
    const { analysis, account } = await findOwnedAnalysis(id, requesterOf(request, deps.config), deps);
    if (!account) return json(401, { error: "signed_out", message: SAVE_REPORT_TEXT.signedOut });
    if (!analysis) return json(404, { error: "not_found", message: SAVE_REPORT_TEXT.notFound });
    const refused = await refuseFeature(deps, account.accountId, "saved_reports");
    if (refused) return refused;
    const a = readyAnalysis(await readAnalysisView(deps, analysis));
    if (!a) return json(409, { error: "not_ready", message: SAVE_REPORT_TEXT.notReady });
    const saved = await deps.accounts.saveReport(account.accountId, reportInput(a, deps.config));
    if (saved.outcome === "full") return json(409, { error: "full", message: SAVE_REPORT_TEXT.full });
    const message = saved.outcome === "created" ? SAVE_REPORT_TEXT.saved : SAVE_REPORT_TEXT.alreadySaved;
    return json(200, { id: saved.report.id, message, href: `/account/reports/${saved.report.id}` });
  } catch (e) {
    console.error("POST /api/account/reports failed:", e instanceof Error ? e.name : "unknown error");
    return json(503, { error: "unavailable", message: SAVE_REPORT_TEXT.unavailable });
  }
}
