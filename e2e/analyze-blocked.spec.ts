import legacy from "../tests/fixtures/reports/shop-score-v1.json" with { type: "json" };
import { test, expect } from "./fixtures/csp";
import { analyzeFixture, RESULT_POLL, recordAnalysisRequests } from "./support/agent";
import { fixtureOrigin } from "./support/global-setup";

test("a site that blocks RetrofitBot shows the robots message and no score", async ({ page }) => {
  const { starts, reads } = recordAnalysisRequests(page);
  await page.goto("/");
  await page.getByLabel("Your website address").fill(fixtureOrigin("blocked.fixture.test"));
  await page.getByRole("button", { name: "Score my site" }).click();
  await expect(page).toHaveURL(/\/r\/[0-9a-f]{32}$/);
  await expect(page.getByText("This site asks automated tools not to read it. Retrofit stopped and read nothing else.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("score-total")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Retry|Resume|Analyze again/ })).toHaveCount(0);
  const count = reads.length;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(reads).toHaveLength(count);
  expect(starts).toEqual([fixtureOrigin("blocked.fixture.test")]);
});

test("a legacy score stays visible when generation refuses the download and preview", async ({ page }) => {
  const { starts, reads } = recordAnalysisRequests(page);
  const failure = "Retrofit could not build a working agent for this site.";
  await page.route(/\/p\/[0-9a-f]{32}\/agent-manifest\.json$/, (route) =>
    route.fulfill({ status: 404, json: { error: "generation_failed", message: failure } }),
  );
  // Replay the stored v1 fixture in the full status envelope, with a large evidence field.
  const evidence = "Evidence from the old report. ".repeat(4096) + "End of evidence.";
  const checks = legacy.checks.map((check) => check.id === "disc.sitemap" ? { ...check, evidence } : check);
  await page.route(RESULT_POLL, (route) => route.fulfill({
    json: { status: "ready", step: "ready", scoreReady: true, bundleReady: false, report: { status: "ready", ...legacy, checks, cachedUntil: "2026-11-21T08:00:00.000Z" } },
  }));
  const id = await analyzeFixture(page, "agentified.fixture.test");
  await expect(page.getByTestId("score-total")).toHaveText("15");
  await expect(page.getByTestId("score-passed")).toHaveText("3 of 14 checks passed.");
  const sitemap = page.getByTestId("check-disc.sitemap");
  await expect(sitemap).toContainText("End of evidence.");
  await expect(sitemap).toContainText("Add a sitemap.xml and declare it in robots.txt with a Sitemap: line.");
  await expect(page.getByRole("alert").filter({ hasText: failure })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download the files" })).toHaveCount(0);
  await expect(page.locator('a[href="#report-install"]')).toHaveCount(0);
  await expect(page.getByTestId("score-total")).toHaveText("15");
  expect(reads).toEqual([`/api/analyze/${id}?include=result`]);
  expect(starts).toEqual([fixtureOrigin("agentified.fixture.test")]);
});

test("a missing home needs a corrected address, with no same-address retry", async ({ page }) => {
  await analyzeFixture(page, "wrong-home.fixture.test", (p) => p.getByText("Retrofit could not read this home page. Check the address in a browser and correct it before trying again."));
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Analyze another site" })).toBeVisible();
  await expect(page.getByTestId("score-total")).toHaveCount(0);
});

test("a home failure survives reload and unlocks one explicit retry after ten seconds", async ({ page }) => {
  test.setTimeout(60_000);
  const starts: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/analyze") starts.push(r.postDataJSON().url);
  });
  const host = "retry.fixture.test";
  const failed = await analyzeFixture(page, host, (p) => p.getByText(/The home page is temporarily unavailable\. Try again after/));
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeDisabled();
  await page.reload();
  await expect(retry).toBeVisible();
  await expect(retry).toBeDisabled();
  await expect(page.getByTestId("score-total")).toHaveCount(0);
  const result = await page.request.get(`/api/analyze/${failed}?include=result`);
  expect(await result.json()).toMatchObject({ status: "failed", failure: { code: "home_unavailable" }, scoreReady: false, report: null, bundleReady: false });
  for (const file of ["agent-manifest.json", "site-content.json", "bundle.zip"]) {
    expect((await page.request.get(`/p/${failed}/${file}`)).status(), file).toBe(404);
  }
  await expect(retry).toBeEnabled({ timeout: 15_000 });
  await expect(page.getByText("You can try this address again now.", { exact: true })).toBeVisible();
  expect(starts).toEqual([fixtureOrigin(host)]);
  await retry.click();
  await expect(page.getByTestId("score-total")).toHaveText("62", { timeout: 30_000 });
  expect(starts).toEqual([fixtureOrigin(host), fixtureOrigin(host)]);
  const recovered = new URL(page.url()).pathname.split("/").pop();
  expect(recovered).not.toBe(failed);
  for (const file of ["agent-manifest.json", "site-content.json", "bundle.zip"]) {
    expect((await page.request.get(`/p/${recovered}/${file}`)).status(), file).toBe(200);
  }
});

test("the form keeps the wait for the submitted origin and rechecks it when the tab becomes visible", async ({ page, request }) => {
  const site = fixtureOrigin("unavailable.fixture.test");
  const outage = await request.get(`/api/score?url=${encodeURIComponent(site)}`);
  expect(outage.status()).toBe(503);
  const { retryAt } = await outage.json();
  await page.goto("/");
  const field = page.getByLabel("Your website address");
  const submit = page.getByRole("button", { name: "Score my site" });
  const starts: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/analyze") starts.push(r.postDataJSON().url);
  });
  await field.fill(site);
  const post = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/analyze");
  await submit.click();
  expect((await post).status()).toBe(503);
  expect(await (await post).json()).toMatchObject({ error: "home_unavailable", retryAt });
  await expect(page.locator("#site-url-error")).toContainText("The home page is temporarily unavailable. Try again after");
  await expect(submit).toBeDisabled();
  await field.fill(fixtureOrigin("blocked.fixture.test"));
  await expect(submit).toBeEnabled();
  await expect(page.locator("#site-url-error")).toHaveCount(0);
  await field.fill(`${site.toUpperCase()}/menu`);
  await expect(submit).toBeDisabled();
  await field.press("Enter");
  await page.clock.setFixedTime(new Date(retryAt));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(submit).toBeEnabled();
  await expect(page.locator("#site-url-error")).toHaveCount(0);
  expect(starts).toEqual([site]);
  await expect(page).toHaveURL("/");
});

test("an untimed daily limit on a joined job does not invite an immediate retry", async ({ page }) => {
  await page.route(RESULT_POLL, (route) => route.fulfill({ json: {
    status: "failed", step: "failed", scoreReady: false, report: null, bundleReady: false,
    failure: { code: "daily_limit", message: "Try again tomorrow." },
  } }));
  await analyzeFixture(page, "blocked.fixture.test", (p) => p.getByText("Try again tomorrow."));
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
});
