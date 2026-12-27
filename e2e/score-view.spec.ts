import { test, expect } from "./fixtures/csp";
import { analyzeFixture, recordAnalysisRequests } from "./support/agent";
import { CLAIM_HOST, claimHostOf } from "./support/claims";
import { contrastOf } from "./support/contrast";
import { fixtureOrigin } from "./support/global-setup";
import { pageUrl, publishedOwner, setOutage } from "./support/publish";

const report = pageUrl(CLAIM_HOST);
const score = `${report}/score`;

test("a private report hydrates in two time zones without polling or changing its score", async ({ page, browser, request }) => {
  const id = await analyzeFixture(page, "bakery.fixture.test");
  const compact = await page.request.get(`/api/analyze/${id}`);
  expect(await compact.json()).toEqual({ status: "ready", step: "ready", scoreReady: true });
  expect((await compact.body()).length).toBeLessThanOrEqual(2048);
  const full = await (await page.request.get(`/api/analyze/${id}?include=result`)).json();
  expect(full).toMatchObject({ status: "ready", scoreReady: true, bundleReady: true, report: { score: 62, scoreVersion: "score/v2" } });
  const publicScore = await request.get(`/api/score?url=${encodeURIComponent(fixtureOrigin("bakery.fixture.test"))}`);
  expect(await publicScore.json()).toEqual(full.report);

  const storageState = await page.context().storageState();
  for (const timezoneId of ["America/Los_Angeles", "Asia/Tokyo"]) {
    const reader = await browser.newPage({ timezoneId, storageState });
    const requests = recordAnalysisRequests(reader);
    const errors: string[] = [];
    reader.on("pageerror", (error) => errors.push(error.message));
    reader.on("console", (message) => {
      if (/hydrat|react\.dev\/errors\/418/i.test(message.text())) errors.push(message.text());
    });
    const response = await reader.goto(`/r/${id}`);
    const html = await response!.text();
    expect(html).toContain(`${full.report.fetchedAt.slice(0, 16).replace("T", " ")} UTC`);
    expect(html).not.toMatch(/ownerHash|accountId|jobId|readyAt|cachedUntil|snapshot":/);
    const localDate = await reader.evaluate((time: string) => new Date(time).toLocaleString(), full.report.fetchedAt);
    await expect(reader.locator(".fi-report-date")).toHaveText(`Read on ${localDate}.`);
    await expect(reader.getByTestId("score-total")).toHaveText("62");
    await expect(reader.locator('[data-testid^="check-"]')).toHaveCount(16);
    await expect(reader.getByTestId("preview-label")).toContainText("Private preview. Unofficial.");
    await expect(reader.getByRole("link", { name: "Download the files" })).toHaveAttribute("href", `/p/${id}/bundle.zip`);
    expect(errors, timezoneId).toEqual([]);
    expect(requests, timezoneId).toEqual({ starts: [], reads: [] });
    await reader.close();
  }
});

test("a visitor opens the published score at phone, desktop and recording sizes", async ({ page, browser }) => {
  await publishedOwner(page, CLAIM_HOST, "certificate");
  const visitor = await browser.newPage({ deviceScaleFactor: 1, reducedMotion: "reduce" });
  await visitor.goto(report);
  const total = await visitor.getByTestId("score-total").innerText();
  await visitor.getByRole("link", { name: "Show the score full screen" }).click();
  await expect(visitor).toHaveURL(score);
  await expect(visitor.getByTestId("score-total")).toHaveText(total);
  expect(await visitor.context().cookies()).toEqual([]);
  const host = claimHostOf(CLAIM_HOST);
  const home = visitor.getByRole("link", { name: "Retrofit", exact: true });
  const back = visitor.getByRole("link", { name: "See the full report" });
  const sizes = new Map<number, number>();
  for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1440, 900], [3008, 1692]] as const) {
    await visitor.setViewportSize({ width, height });
    await visitor.evaluate(() => document.fonts.ready);
    await expect(home).toBeVisible();
    await expect(back).toBeVisible();
    await expect(visitor.getByRole("heading", { name: host, exact: true })).toBeVisible();
    const box = await visitor.locator(".fi-panel").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight };
    });
    expect(box.w).toBeLessThanOrEqual(width);
    if (width > 320) {
      expect(box.h).toBeLessThanOrEqual(height);
      expect(Math.abs(box.x - width / 2)).toBeLessThanOrEqual(2);
      expect(Math.abs(box.y - height / 2)).toBeLessThanOrEqual(height * 0.08);
    }
    sizes.set(width, await visitor.getByTestId("score-total").evaluate((el) => parseFloat(getComputedStyle(el).fontSize)));
    if ([390, 1440, 3008].includes(width)) {
      await visitor.screenshot({ fullPage: true, path: `.local/design/demo-ui-polish/shots/score-${width}.png`, animations: "disabled" });
    }
  }
  expect(sizes.get(3008)!).toBeGreaterThanOrEqual(1.8 * sizes.get(1440)!);
  for (const text of await visitor.locator(".fi-panel :is(h1, p, a, .fi-mono, .fi-stamp .fi-display)").all()) {
    expect((await contrastOf(text)).ratio, await text.innerText()).toBeGreaterThanOrEqual(4.5);
  }
  const manifest = await visitor.request.get(`${report}/agent-manifest.json`);
  expect(manifest.status()).toBe(200);
  expect(manifest.headers()["content-type"]).toMatch(/application\/json/);
  expect(await manifest.json()).toBeTruthy();
  let abortedFonts = 0;
  await visitor.route("**/*.woff2", (route) => {
    abortedFonts++;
    return route.abort();
  });
  for (const [width, height] of [[320, 640], [3008, 1692]] as const) {
    await visitor.setViewportSize({ width, height });
    await visitor.reload();
    await visitor.evaluate(() => document.fonts.ready);
    await expect(visitor.getByTestId("score-total")).toBeInViewport();
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  expect(abortedFonts).toBeGreaterThan(0);
  // A DNS label may be 63 characters. Exercise its unbroken width with the fallback face.
  await visitor.setViewportSize({ width: 320, height: 640 });
  await visitor.locator(".fi-published-host > span").first().evaluate((label) => {
    label.textContent = "w".repeat(63);
  });
  await visitor.getByTestId("score-total").evaluate((total) => { total.textContent = "100"; });
  const result = await visitor.locator(".fi-score-result").evaluate((p) => ({ content: p.scrollWidth, width: p.clientWidth }));
  expect(result.content).toBeLessThanOrEqual(result.width);
  const title = await visitor.locator("h1").evaluate((h) => ({ content: h.scrollWidth, width: h.clientWidth }));
  expect(title.content).toBeLessThanOrEqual(title.width);
  await visitor.close();
});

test("unknown and noncanonical score hosts offer the published-page recovery link", async ({ page }) => {
  await publishedOwner(page, CLAIM_HOST, "certificate-host");
  for (const host of ["missing.example.org", claimHostOf(CLAIM_HOST).toUpperCase()]) {
    expect((await page.goto(`/s/${host}/score`))?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "No published agent here" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Analyze a site" })).toHaveAttribute("href", "/");
  }
});

test("the full-screen score recovers from an account data outage", async ({ page }) => {
  await publishedOwner(page, CLAIM_HOST, "certificate-retry");
  await setOutage(page, true);
  try {
    expect((await page.goto(score))?.status()).toBeGreaterThanOrEqual(500);
    await expect(page.getByRole("heading", { name: "Temporarily unavailable" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  } finally {
    await setOutage(page, false);
  }
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("score-total")).toBeVisible();
});
