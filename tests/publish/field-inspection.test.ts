import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { expect, it } from "vitest";
import { ScoreReport, storedReportView } from "@/components/analysis/ScoreReport";
import legacy from "../fixtures/reports/shop-score-v1.json";

it("places the public heading beside the stored score and keeps its checks", () => {
  const $ = load(renderToStaticMarkup(createElement(ScoreReport, {
    report: storedReportView(legacy),
    readOn: legacy.fetchedAt,
    overviewHeader: createElement("h1", null, legacy.host),
  })));

  expect($("#report-score h1").text()).toBe(legacy.host);
  expect($("#report-score [data-testid=score-total]").text()).toBe("15");
  expect($('[data-testid^="check-"]')).toHaveLength(16);
});
