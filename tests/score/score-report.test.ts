import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ScoreReport, storedReportView } from "@/components/analysis/ScoreReport";
import legacy from "../fixtures/reports/shop-score-v1.json";

it("shows fix advice that matches the stored report's rules", () => {
  const render = (report: Record<string, unknown>) => load(renderToStaticMarkup(createElement(ScoreReport, {
    report: storedReportView(report),
    readOn: legacy.fetchedAt,
  })));
  const check = '[data-testid="check-data.business"] .fi-report-evidence';
  expect(render(legacy)(check).text()).toContain("Describe your business in JSON-LD: an Organization or LocalBusiness");
  expect(render({ ...legacy, scoreVersion: "score/v2" })(check).text()).toContain("Organization, LocalBusiness or Person");
});
