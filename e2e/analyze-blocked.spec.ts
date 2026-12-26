import { test, expect } from "./fixtures/csp";
import { analyzeFixture } from "./support/agent";
import { fixtureOrigin } from "./support/global-setup";

test("a site that blocks RetrofitBot shows the robots message and no score", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Your website address").fill(fixtureOrigin("blocked.fixture.test"));
  await page.getByRole("button", { name: "Score my site" }).click();
  await expect(page).toHaveURL(/\/r\/[0-9a-f]{32}$/);
  await expect(page.getByText("This site asks automated tools not to read it. Retrofit stopped and read nothing else.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("score-total")).toHaveCount(0);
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
