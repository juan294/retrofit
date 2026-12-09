import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import ScoreView, { generateMetadata } from "@/app/s/[host]/score/page";
import { getServerDeps } from "@/lib/server/runtime";
import { setFixtureOutage } from "@/lib/test-fixtures/outage";
import { storedSnapshotOf } from "../helpers/agent-snapshot";
import { testDeps } from "../helpers/server-deps";
import { OWNER, verifiedClaim } from "./setup";

beforeAll(() => { vi.stubEnv("RETROFIT_TEST_FIXTURES", "1"); });
afterAll(() => { vi.unstubAllEnvs(); });

async function publish(host: string, score: number | null) {
  const { accounts } = getServerDeps();
  await verifiedClaim(testDeps({ accounts }), OWNER, host);
  const at = "2026-12-09T08:00:00Z";
  const checks = Array.from({ length: 16 }, (_, n) => ({
    group: "Discovery", weight: 5, result: n < 10 ? "pass" : n < 15 ? "fail" : "not-checked",
  }));
  await accounts.publishSite(OWNER, {
    host, report: { score, scoreVersion: "score/v2", checks },
    snapshot: storedSnapshotOf(host, at), fetchedAt: at, now: at,
  });
  return { params: Promise.resolve({ host }) };
}

it("renders the stored score, checked results and both certificate links", async () => {
  const host = "certificate.example.com";
  const props = await publish(host, 71);
  const $ = load(renderToStaticMarkup(await ScoreView(props)));
  expect($("h1").text()).toContain(host);
  expect($("[data-testid=score-total]").text()).toBe("71");
  expect($("main").text()).toContain("/ 100");
  expect($("[data-testid=score-passed]").text()).toBe("10 of 15 checks passed.");
  expect($('a[href="/"]').text()).toBe("Retrofit");
  expect($(`a[href="/s/${host}"]`).text()).toBe("See the full report");
  expect(await generateMetadata(props)).toMatchObject({
    title: `${host} score · Retrofit`, robots: { index: false },
    alternates: { canonical: `${getServerDeps().config.publicOrigin}/s/${host}` },
  });
});

it("keeps the full report link when a published report has no score", async () => {
  const host = "unscored.example.com";
  const $ = load(renderToStaticMarkup(await ScoreView(await publish(host, null))));
  expect($("main").text()).toContain("No score");
  expect($("[data-testid=score-total]")).toHaveLength(0);
  expect($(`a[href="/s/${host}"]`).text()).toBe("See the full report");
});

it("keeps an unknown score host out of search indexes", async () => {
  const params = Promise.resolve({ host: "missing-score.example.com" });
  expect(await generateMetadata({ params })).toMatchObject({
    title: "No published agent here · Retrofit", robots: { index: false },
  });
});

it("keeps the score view out of search indexes during an account outage", async () => {
  const props = await publish("offline-score.example.com", 71);
  setFixtureOutage(true);
  try {
    expect(await generateMetadata(props)).toMatchObject({
      title: "Temporarily unavailable · Retrofit", robots: { index: false },
    });
  } finally {
    setFixtureOutage(false);
  }
});
