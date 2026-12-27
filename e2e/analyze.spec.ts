import { test, expect } from "./fixtures/csp";
import { newEmail, signIn } from "./support/account";
import { analyzeFixture, RESULT_POLL, recordAnalysisRequests } from "./support/agent";
import { RETROFIT_ORIGIN } from "./support/extra-requests";
import { setClockOffset } from "./support/claims";
import { BAKERY_REQUEST_COUNT, fixtureOrigin } from "./support/global-setup";
import { setOutage } from "./support/publish";

test("a visitor pastes the bakery URL, sees progress, then the score and evidence", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Your website address").fill(fixtureOrigin("progress.fixture.test"));
  await page.getByRole("button", { name: "Score my site" }).click();
  await expect(page).toHaveURL(/\/r\/[0-9a-f]{32}$/);
  await expect(page.getByTestId("analysis-progress")).toBeVisible();
  await expect(page.getByTestId("score-total")).toBeVisible({ timeout: 30_000 });
  // UX-M2. Fails if the region that announced the progress does not announce the report.
  await expect(page.getByRole("status").filter({ hasText: "The report is ready." })).toHaveCount(1);
  await expect(page.getByTestId("score-total")).toHaveText(/^\d+$/);
  await expect(page.getByRole("heading", { name: "Agentic web" })).toBeVisible();
  await expect(page.getByText("WebMCP tools: not checked")).toBeVisible();
  const row = page.getByTestId("check-read.server-text");
  await expect(row).toContainText("pass");
  await expect(row).toContainText(/\d+ points/);
});

test("a copied report shows the bakery score and private label without scripts or another status read", async ({ page, browser, request }) => {
  const id = await analyzeFixture(page, "bakery.fixture.test");
  const before = await (await request.get(BAKERY_REQUEST_COUNT)).json();
  expect(before).toBeGreaterThan(0);
  const reader = await browser.newPage({ javaScriptEnabled: false, storageState: await page.context().storageState() });
  const requests = recordAnalysisRequests(reader);
  const response = await reader.goto(`/r/${id}`);
  expect(response?.status()).toBe(200);
  expect(response?.headers()["cache-control"]).toBe("private, no-store");
  await expect(reader.getByTestId("score-total")).toHaveText("62");
  await expect(reader.getByTestId("score-total")).toBeVisible();
  await expect(reader.getByTestId("preview-label")).toContainText("Private preview. Unofficial. Built by Retrofit from public pages of bakery.fixture.test:3011");
  await expect(reader.getByTestId("preview-label")).toBeVisible();
  await expect(reader.locator(".fi-report-date")).toHaveText(/^Read on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\.$/);
  await expect(reader.getByTestId("analysis-progress")).toHaveCount(0);
  await expect(reader.getByRole("link", { name: "Download the files" })).toHaveAttribute("href", `/p/${id}/bundle.zip`);
  await expect(reader.getByRole("link", { name: "Sign in to save this report" })).toBeVisible();
  expect(requests).toEqual({ starts: [], reads: [] });
  expect(await (await request.get(BAKERY_REQUEST_COUNT)).json()).toBe(before);
  await reader.close();
});

test("a parsed 503 on the first poll recovers a pending report on the same ID", async ({ page }) => {
  const { starts, reads } = recordAnalysisRequests(page);
  // Match both forms to exercise a parsed HTTP error even with the old compact poll.
  const release = Promise.withResolvers<void>();
  await page.route((url) => url.pathname.startsWith("/api/analyze/"), async (route) => {
    await release.promise;
    await route.fulfill({ status: 503, json: { error: "unavailable", message: "Retrofit is having trouble. Try again in a few minutes." } });
  }, { times: 1 });
  const id = await analyzeFixture(page, "recover.fixture.test", (p) => p.getByTestId("analysis-progress"));
  release.resolve();
  await expect(page.getByTestId("score-total")).toHaveText("62", { timeout: 15_000 });
  await expect(page).toHaveURL(`/r/${id}`);
  await expect(page.getByRole("status").filter({ hasText: "The report is ready." })).toHaveCount(1);
  expect(starts).toEqual([fixtureOrigin("recover.fixture.test")]);
  expect(reads.length).toBeGreaterThanOrEqual(2);
  expect(new Set(reads)).toEqual(new Set([`/api/analyze/${id}?include=result`]));
});

test("after 30 seconds offline Resume reads the pending ID once without starting another crawl", async ({ page, context, request }) => {
  test.setTimeout(60_000);
  const site = fixtureOrigin("offline.fixture.test");
  const { starts, reads } = recordAnalysisRequests(page);
  await page.clock.install();
  const firstFailure = page.waitForEvent("requestfailed", (r) => RESULT_POLL.test(r.url()));
  await page.route(RESULT_POLL, async (route) => {
    await context.setOffline(true);
    await route.abort("internetdisconnected");
  }, { times: 1 });
  const resume = page.getByRole("button", { name: "Resume", exact: true });
  const id = await analyzeFixture(page, "offline.fixture.test", (p) => p.getByTestId("analysis-progress"));
  await firstFailure;
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await page.clock.fastForward(30_000);
  await expect(resume).toBeVisible();
  await expect(page.getByTestId("score-total")).toHaveCount(0);
  // Wait for this crawl to finish without touching the visitor's private record.
  const score = await request.get(`/api/score?url=${encodeURIComponent(site)}`);
  expect(await score.json()).toMatchObject({ status: "ready", score: 62 });
  const count = BAKERY_REQUEST_COUNT + "?host=offline.fixture.test";
  const before = await (await request.get(count)).json();
  expect(before).toBeGreaterThan(0);
  const pausedAt = reads.length;
  await context.setOffline(false);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(resume).toBeEnabled();
  expect(reads).toHaveLength(pausedAt);
  await resume.click();
  await expect(page.getByTestId("score-total")).toHaveText("62");
  await expect(page).toHaveURL(`/r/${id}`);
  expect(reads).toEqual(Array(pausedAt + 1).fill(`/api/analyze/${id}?include=result`));
  expect(starts).toEqual([site]);
  expect(await (await request.get(count)).json()).toBe(before);
});

test("going back during a poll cancels the outstanding request", async ({ page }) => {
  const { starts, reads } = recordAnalysisRequests(page);
  const release = Promise.withResolvers<void>();
  const pending = page.waitForRequest(RESULT_POLL);
  await page.route(RESULT_POLL, async (route) => {
    await release.promise;
    await route.continue();
  }, { times: 1 });
  const id = await analyzeFixture(page, "cancel.fixture.test", (p) => p.getByTestId("analysis-progress"));
  const poll = await pending;
  const aborted = page.waitForEvent("requestfailed", (r) => r === poll);
  try {
    await page.goBack();
    await expect(page.getByLabel("Your website address")).toBeVisible();
  } finally {
    release.resolve();
  }
  expect((await aborted).failure()?.errorText).toContain("ABORTED");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page).toHaveURL("/");
  expect(reads).toEqual([`/api/analyze/${id}?include=result`]);
  expect(starts).toEqual([fixtureOrigin("cancel.fixture.test")]);
});

test("an expired copy gives the owner an explicit new start and no private actions", async ({ page }) => {
  const id = await analyzeFixture(page, "bakery.fixture.test");
  const requests = recordAnalysisRequests(page);
  try {
    await setClockOffset(page.request, 8 * 24 * 3600_000);
    const response = await page.goto(`/r/${id}`);
    expect(await response?.text()).not.toContain("Private preview. Unofficial.");
    await expect(page.getByText(/^This preview expired on /)).toBeVisible();
    await expect(page.getByRole("button", { name: "Analyze again" })).toBeVisible();
    await expect(page.getByTestId("score-total")).toHaveCount(0);
    await expect(page.getByTestId("preview-label")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Download the files" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Resume" })).toHaveCount(0);
    expect(requests).toEqual({ starts: [], reads: [] });
  } finally {
    await setClockOffset(page.request, 0);
  }
});

test("Retry reopens the same URL after an account read outage without exposing its contents", async ({ page }) => {
  await signIn(page, newEmail("report-retry"));
  const id = await analyzeFixture(page, "bakery.fixture.test");
  const requests = recordAnalysisRequests(page);
  await setOutage(page, true);
  try {
    const response = await page.goto(`/r/${id}`);
    expect(response?.status()).toBeGreaterThanOrEqual(500);
    expect(await response?.text()).not.toMatch(/bakery\.fixture\.test|score-total|fixture_outage/);
    await expect(page.getByRole("heading", { name: "Temporarily unavailable" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  } finally {
    await setOutage(page, false);
  }
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByTestId("score-total")).toHaveText("62");
  await expect(page.getByRole("button", { name: "Save this report" })).toBeVisible();
  await expect(page).toHaveURL(`/r/${id}`);
  expect(requests).toEqual({ starts: [], reads: [] });
});

test("the scan fills a phone screen, respects reduced motion and gives way to the report", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  // Hold the first status read on an uncached host to exercise the initial view.
  await page.goto("/");
  await page.getByLabel("Your website address").fill(fixtureOrigin("phone.fixture.test"));
  const resume = Promise.withResolvers<void>();
  await page.route(RESULT_POLL, async (route) => {
    await resume.promise;
    await route.continue();
  }, { times: 1 });
  await page.getByRole("button", { name: "Score my site" }).click();
  const scan = page.getByTestId("analysis-progress");
  await expect(scan).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.locator("main").boundingBox()).toEqual({ x: 0, y: 0, width: 320, height: 568 });
  const motionCount = () => scan.evaluate((el) => el.getAnimations({ subtree: true }).length);
  const graphMoves = () => scan.locator("canvas").evaluate(async (canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing inspection canvas");
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await nextFrame();
    const first = canvas.toDataURL();
    await nextFrame();
    await nextFrame();
    return first !== canvas.toDataURL();
  });
  expect(await motionCount()).toBeGreaterThan(0);
  await expect.poll(graphMoves).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await motionCount()).toBe(0);
  expect(await graphMoves()).toBe(false);
  resume.resolve();
  await expect(page.getByTestId("score-total")).toBeVisible({ timeout: 30_000 });
  await expect(scan).toHaveCount(0);
});

test("the knowledge graph labels observed crawler steps and keeps the active node when motion is reduced", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByLabel("Your website address").fill(fixtureOrigin("map.fixture.test"));
  let step = "queued";
  await page.route(RESULT_POLL, (route) =>
    route.fulfill({ json: { status: step === "queued" ? "queued" : "crawling", step, scoreReady: false, report: null, bundleReady: false } }),
  );
  await page.getByRole("button", { name: "Score my site" }).click();
  const status = page.getByRole("status").filter({ has: page.getByTestId("analysis-progress") });
  const map = status.locator('[aria-hidden="true"]').first();
  await expect(status).toContainText("Waiting for a free crawler");
  await expect(map.locator("li")).toHaveCount(0);
  step = "probes";
  await expect(map.locator('[data-active="true"]')).toHaveText("Site files");
  step = "probe /agent-manifest.json";
  await expect(status.getByText("Checking agent-manifest.json", { exact: true })).toBeVisible();
  await expect(map.locator('li[data-active="true"]')).toHaveText("agent-manifest.json");
  step = "page 8";
  await expect(map.locator('li[data-active="true"]')).toHaveText("Page 8");
  await expect(map.locator("li")).toHaveText(["agent-manifest.json", "Page 8"]);
  expect(await map.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

// Fails if the result page stops leading with what to fix, or orders it by anything but points lost.
test("the result page lists the heaviest failed checks first, each with a fix", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Your website address").fill(fixtureOrigin("bakery.fixture.test"));
  await page.getByRole("button", { name: "Score my site" }).click();
  await expect(page.getByTestId("score-total")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("score-passed")).toHaveText(/^\d+ of \d+ checks passed\.$/);
  const fixes = page.getByTestId("fix-first").getByRole("listitem");
  const failed = await page.locator('[data-testid^="check-"]').filter({ has: page.locator("strong", { hasText: /^fail$/ }) }).count();
  await expect(fixes).toHaveCount(Math.min(3, failed));
  const points = (await fixes.allTextContents()).map((t) => Number(/(\d+) points/.exec(t)?.[1]));
  expect(points).toEqual([...points].sort((a, b) => b - a));
  for (const t of await fixes.allTextContents()) expect(t).toMatch(/\.\s*\(\d+ points\)$/);
});

test("two tabs that read the first completed result both show the score", async ({ page, context }) => {
  await page.goto("/");
  await page.getByLabel("Your website address").fill(fixtureOrigin("bakery.fixture.test"));
  await page.getByRole("button", { name: "Score my site" }).click();
  await expect(page).toHaveURL(/\/r\/[0-9a-f]{32}$/);
  // A second tab of the same visitor polls the same analysis while it is still in progress.
  const second = await context.newPage();
  await second.goto(page.url());
  await expect(page.getByTestId("score-total")).toHaveText(/^\d+$/, { timeout: 30_000 });
  await expect(second.getByTestId("score-total")).toHaveText(/^\d+$/, { timeout: 30_000 });
  await expect(second.getByTestId("score-total")).toHaveText((await page.getByTestId("score-total").textContent()) ?? "");
});

test("the landing page links to the RetrofitBot page through client navigation", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "How RetrofitBot reads your site" }).click();
  await expect(page).toHaveURL(/\/bot$/);
  await expect(page.getByRole("heading", { level: 1, name: "RetrofitBot" })).toBeVisible();
});

test("a counting refusal cannot renew the three starts on a new report ID", async ({ page }) => {
  const { starts, reads } = recordAnalysisRequests(page);
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  const refusal = { message: "Still counting", retryAfterSeconds: 0.1 };
  await page.route("**/api/analyze", async (route) => {
    if (starts.length === 2 || starts.length === 3) return route.continue();
    if (starts.length === 1) return route.fulfill({ status: 503, json: { error: "counting", ...refusal } });
    return route.fulfill({ status: 429, json: { error: "client_limit", message: "Please wait", retryAt: new Date(Date.now() + 1500).toISOString() } });
  });
  await page.route(RESULT_POLL, (route) => route.fulfill({ json: {
    status: "failed", step: "failed", scoreReady: false, report: null, bundleReady: false, failure: { code: "counting", ...refusal },
  } }));
  await analyzeFixture(page, "blocked.fixture.test", (p) => p.getByText("Analysis stopped", { exact: true }));
  await expect.poll(() => new Set(reads).size).toBe(2);
  await expect(page.getByText(/Still counting|Please wait/)).toBeVisible();
  expect(starts).toHaveLength(3);
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(page.getByText(/Please wait/)).toBeVisible();
  await expect(retry).toBeDisabled();
  await expect(retry).toBeEnabled();
  expect(starts).toHaveLength(4);
});

test("the first private read on day six restores the original result without another crawl", async ({ page, request }) => {
  const url = fixtureOrigin("absence.fixture.test");
  const started = await page.request.post("/api/analyze", { data: { url }, headers: { origin: RETROFIT_ORIGIN } });
  expect(started.status()).toBe(200);
  const { id } = await started.json();
  const response = await request.get(`/api/score?url=${encodeURIComponent(url)}`);
  const original = await response.json();
  expect(original).toMatchObject({ status: "ready", score: 62 });
  const count = BAKERY_REQUEST_COUNT + "?host=absence.fixture.test";
  const before = await (await request.get(count)).json();
  expect(before).toBeGreaterThan(0);
  const { starts, reads } = recordAnalysisRequests(page);
  try {
    // This advances the analysis clock. The retention and database tests also expire the Store rows.
    await setClockOffset(request, 6 * 86_400_000);
    await page.goto(`/r/${id}`);
    await expect(page.getByTestId("score-total")).toHaveText("62");
    await expect(page.getByTestId("preview-label")).toContainText(original.fetchedAt.slice(0, 10));
    expect(reads).toEqual([`/api/analyze/${id}?include=result`]);
    await page.reload();
    await expect(page.getByTestId("score-total")).toHaveText("62");
    await expect(page.getByTestId("own-key")).toBeAttached();
    expect(starts).toHaveLength(0);
    expect(reads).toHaveLength(1);
    expect(await (await request.get(count)).json()).toBe(before);
  } finally {
    await setClockOffset(request, 0);
  }
});
