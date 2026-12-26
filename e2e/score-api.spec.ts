import { test, expect } from "./fixtures/csp";
import { fixtureOrigin } from "./support/global-setup";
import { resetUpstreamLog, upstreamLog } from "./support/mock-upstream";

// Through the real server, so headers added by the request hook are visible (a handler test cannot see them).
test("GET /api/score sends the contract headers through the real server", async ({ request }) => {
  const res = await request.get(`/api/score?url=${encodeURIComponent(fixtureOrigin("blocked.fixture.test"))}`);
  expect(res.status()).toBe(422);
  const h = res.headers();
  expect(h["cache-control"]).toBe("no-store");
  expect(h["access-control-allow-origin"]).toBe("*");
  expect(h["set-cookie"]).toBeUndefined();
  expect(h["content-type"]).toContain("application/json");
  const body = await res.json();
  expect(body.error).toBe("robots_blocked");
  expect(JSON.stringify(body)).not.toMatch(/\/r\/|\/p\/|[0-9a-f]{32}/);
});

test("the public score API distinguishes a timed home outage from an address error", async ({ request }) => {
  for (const [host, status, error] of [["unavailable.fixture.test", 503, "unavailable"], ["wrong-home.fixture.test", 502, "crawl_error"]] as const) {
    const response = await request.get(`/api/score?url=${encodeURIComponent(fixtureOrigin(host))}`);
    expect(response.status()).toBe(status);
    const headers = response.headers();
    expect(headers["access-control-allow-origin"]).toBe("*");
    expect(headers["cache-control"]).toBe("no-store");
    expect(headers["set-cookie"]).toBeUndefined();
    const body = await response.json();
    expect(body).toMatchObject({ status: "error", error });
    expect(JSON.stringify(body)).not.toMatch(/document|score|\/r\/|\/p\/|[0-9a-f]{32}/);
    if (status === 503) {
      expect(Date.parse(body.retryAt)).toBeGreaterThan(Date.now());
      expect(body.retryAfterSeconds).toBeGreaterThan(0);
      expect(body.retryAfterSeconds).toBeLessThanOrEqual(120);
      expect(headers["retry-after"]).toBe(String(body.retryAfterSeconds));
      expect(body.message).toBe(`The home page is temporarily unavailable. Try again after ${body.retryAt}.`);
    } else {
      expect(body.message).toBe("Retrofit could not read this site. Check that the address opens in a browser. Ask the user for a corrected address before trying once more.");
      expect(headers["retry-after"]).toBeUndefined();
      expect(body.retryAt).toBeUndefined();
      expect(body.retryAfterSeconds).toBeUndefined();
    }
  }
});

test("the home guide returns a timed refusal to the scripted local model without starting a private analysis", async ({ page }) => {
  await resetUpstreamLog();
  const site = fixtureOrigin("unavailable.fixture.test") + "/menu";
  const urls: string[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (["/api/score", "/api/analyze"].includes(url.pathname)) urls.push(url.pathname + url.search);
  });
  await page.goto("/");
  await expect(page.getByText("Using Retrofit's free AI")).toBeVisible();
  const chat = page.getByTestId("preview-mount");
  const input = chat.getByRole("textbox").last();
  const answer = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/score");
  await input.fill(`score ${site}`);
  await input.press("Enter");
  const { retryAt, retryAfterSeconds } = await (await answer).json();
  await expect(chat.getByText(/Score result:/).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  const calls = (await upstreamLog()).flatMap(({ body }) => body?.messages.filter((m) => m.name === "website_score_site" && m.role === "tool") ?? []);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.content).toContain(`The home page is temporarily unavailable. Tell the user to try again after ${retryAt} (in ${retryAfterSeconds} second`);
  expect(calls[0]!.content).not.toContain('"report"');
  expect(urls).toEqual([`/api/score?url=${encodeURIComponent(site)}`]);
});

test("an unknown /api/ path answers with the page CSP", async ({ request }) => {
  const res = await request.get("/api/no-such-route");
  expect(res.status()).toBe(404);
  expect(res.headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-/);
});

test("an unread HTML home page has a v2 report with all checks and no score in the API and result page", async ({ page, request }) => {
  const site = fixtureOrigin("document.fixture.test");
  const summary = "Retrofit could not read the home page, so there is no score.";
  await page.goto("/");
  await page.getByLabel("Your website address").fill(site);
  await page.getByRole("button", { name: "Score my site" }).click();
  await expect(page.getByText("No score", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(summary, { exact: false })).toBeVisible();
  await expect(page.locator('[data-testid^="check-"]')).toHaveCount(16);

  const response = await request.get(`/api/score?url=${encodeURIComponent(site)}`);
  expect(response.status()).toBe(200);
  const report = await response.json();
  expect(report).toMatchObject({ status: "ready", scoreVersion: "score/v2", score: null, summary });
  expect(report.checks).toHaveLength(16);
});
