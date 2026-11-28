import { test, expect } from "./fixtures/csp";
import { fixtureOrigin } from "./support/global-setup";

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
