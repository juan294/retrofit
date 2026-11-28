import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { expect, it } from "vitest";
import { ScoreReport, storedReportView } from "@/components/analysis/ScoreReport";
import { handleSaveReport } from "@/lib/api/saved-reports";
import { handleBadge } from "@/lib/badge/handler";
import { readPublishedPage } from "@/lib/publish/page";
import { publishHost, publishSource } from "@/lib/publish/publish";
import legacy from "../fixtures/reports/shop-score-v1.json";
import { accountCookie, postRequest, testDeps } from "../helpers/server-deps";
import { listedAnalysis, OWNER, snapshotOf, verifiedClaim } from "./setup";

it("keeps a v1 analysis's stored score, summary and checks when saved and published", async () => {
  // Captured from the v1 scorer at 4b44430 using this snapshot.
  const deps = testDeps();
  const { host, fetchedAt } = legacy;
  const snapshot = snapshotOf(host, fetchedAt);
  const analysis = await listedAnalysis(deps, { snapshot, over: { score: legacy } });
  const cookie = await accountCookie(deps);
  const saved = await handleSaveReport(postRequest("/api/account/reports", { analysisId: analysis.id }, { cookie }), deps);
  expect(saved.status).toBe(200);
  const { id } = await saved.json();
  const savedReport = await deps.accounts.getSavedReport(OWNER, id);

  await verifiedClaim(deps, OWNER, host);
  const source = await publishSource(deps, OWNER, host);
  await publishHost(deps, OWNER, host, source.analysis);
  const published = await readPublishedPage(deps, host);
  for (const body of [savedReport?.report, published?.report]) {
    expect(body).toMatchObject(legacy);
    const view = storedReportView(body!);
    const $ = load(renderToStaticMarkup(createElement(ScoreReport, { report: view, readOn: fetchedAt })));
    expect($('[data-testid="score-total"]').text()).toBe("15");
    expect($("section").text()).toContain(legacy.summary);
    expect($('[data-testid^="check-"]')).toHaveLength(16);
  }
  const badge = await handleBadge(deps, host + ".svg");
  expect(badge.status).toBe(200);
  expect(await badge.text()).toContain("<title>Agent-ready 15/100 · verified by Retrofit</title>");
});
