import { test, expect } from "./fixtures/csp";
import { ACCOUNT_TEXT, SAVE_REPORT_TEXT } from "@/lib/site/account-texts";
import { API_KEY_TEXT, BILLING_TEXT } from "@/lib/site/billing-texts";
import { CLAIMS_TEXT } from "@/lib/site/claims-texts";
import { newEmail, signIn } from "./support/account";
import { analyzeFixture } from "./support/agent";
import { buyPlan, startBilling } from "./support/billing";
import { setClockOffset } from "./support/claims";
import type { Page } from "./support/extra-requests";

const stale = "Your session changed. Reopen this page before trying again.";
const binding = (page: Page) => page.locator("form[action='/api/account/delete'] input[name=expectedSession]").inputValue();

async function staleSubmit(page: Page, path: string, label: string, original: string) {
  const reply = page.waitForResponse(path);
  await page.getByRole("button", { name: label }).click();
  const response = await reply;
  expect(response.status()).toBe(409);
  expect(await response.json()).toEqual({ error: "stale_session", message: stale });
  expect(response.request().headers()["x-retrofit-session"]).toBe(original);
  await expect(page.getByRole("alert").filter({ hasText: stale })).toBeVisible();
  return response.request().postDataJSON();
}

test("another tab signs in before key creation, report save and native delete confirmation", async ({ page, context }) => {
  test.setTimeout(60_000);
  await signIn(page, newEmail("original"));
  const original = await binding(page);
  await page.getByRole("checkbox", { name: ACCOUNT_TEXT.deleteConfirm }).check();
  const report = await context.newPage();
  await analyzeFixture(report, "agentified.fixture.test");
  await expect(report.getByRole("button", { name: SAVE_REPORT_TEXT.button })).toBeEnabled();

  const other = await context.newPage();
  const replacement = newEmail("replacement");
  await signIn(other, replacement);
  expect(await binding(other)).not.toBe(original);
  expect(await staleSubmit(page, "/api/account/keys", API_KEY_TEXT.create, original)).toEqual({});
  await expect(page.getByTestId("api-key")).toHaveCount(0);
  await staleSubmit(report, "/api/account/reports", SAVE_REPORT_TEXT.button, original);
  await page.getByRole("button", { name: ACCOUNT_TEXT.deleteButton }).click();
  await expect(page).toHaveURL(/\/account\?delete=stale$/);
  await expect(page.getByText(ACCOUNT_TEXT.deleteStale)).toBeVisible();
  await expect(page.getByTestId("account-email")).toHaveText(replacement);
  await expect(page.getByText(API_KEY_TEXT.none)).toBeVisible();
  await expect(page.getByText(ACCOUNT_TEXT.noReports)).toBeVisible();

  // The new session still owns the visitor cookie. Reopening the report permits a deliberate save.
  await report.reload();
  await report.getByRole("button", { name: SAVE_REPORT_TEXT.button }).click();
  await expect(report.getByTestId("save-report")).toContainText(SAVE_REPORT_TEXT.saved);
  await other.reload();
  await expect(other.getByTestId("saved-reports").getByRole("link")).toHaveCount(1);
});

test("a late key reply cannot reveal the first account's secret after a claim refresh switches accounts", async ({ page, context }) => {
  test.setTimeout(60_000);
  const first = newEmail("late-key");
  const replacement = newEmail("late-replacement");
  await signIn(page, first);
  await analyzeFixture(page, "agentified.fixture.test");
  await page.goto("/account");
  const other = await context.newPage();
  // Hold the parsed acknowledgement in the browser. A real network request may already
  // have been aborted by the time the new account renders.
  await page.evaluate(() => {
    const read = Response.prototype.json;
    Response.prototype.json = async function () {
      const body = await read.call(this);
      if (this.url.endsWith("/api/account/keys")) {
        document.documentElement.dataset.committed = String(this.status);
        await new Promise<void>(resolve => window.addEventListener("deliver-key", () => resolve(), { once: true }));
        document.documentElement.dataset.delivered = "yes";
      }
      return body;
    };
  });
  // Both writes belong to the first account. Deliver the claim first so its refresh reads the new cookie.
  await page.route("/api/claims", async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(201);
    await signIn(other, replacement);
    await route.fulfill({ response });
  }, { times: 1 });
  try {
    await page.getByRole("button", { name: API_KEY_TEXT.create }).click();
    await expect(page.locator("html")).toHaveAttribute("data-committed", "201");
    await page.getByRole("button", { name: CLAIMS_TEXT.claimButton }).click();
    await expect(page.getByTestId("account-email")).toHaveText(replacement);
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event("deliver-key")));
  }
  await expect(page.locator("html")).toHaveAttribute("data-delivered", "yes");
  await expect(page.getByRole("button", { name: API_KEY_TEXT.create })).toBeEnabled();
  await expect(page.getByText(API_KEY_TEXT.none)).toBeVisible();
  await expect(page.getByTestId("api-key")).toHaveCount(0);
  await expect(page.getByTestId("claim-token")).toHaveCount(0);
  await signIn(other, first);
  await expect(other.getByTestId("api-key-item")).toHaveCount(1);
  await expect(other.getByTestId("claim")).toHaveCount(1);
  await expect(other.getByTestId("api-key")).toHaveCount(0);
  await expect(other.getByTestId("claim-token")).toHaveCount(0);
});

test("old pricing and portal forms cannot open billing for the replacement account", async ({ page, context, request }) => {
  test.setTimeout(60_000);
  try {
    await startBilling(request);
    await signIn(page, newEmail("portal"));
    await buyPlan(page, "Pro");
    const original = await binding(page);
    const pricing = await context.newPage();
    await pricing.goto("/pricing");
    await expect(pricing.getByRole("button", { name: BILLING_TEXT.upgrade("Agency") })).toBeEnabled();
    const other = await context.newPage();
    const replacement = newEmail("checkout");
    await signIn(other, replacement);
    expect(await binding(other)).not.toBe(original);
    await staleSubmit(pricing, "/api/billing/checkout", BILLING_TEXT.upgrade("Agency"), original);
    await expect(pricing).toHaveURL(/\/pricing$/);
    await other.reload();
    await expect(other.getByTestId("plan-name")).toHaveText("Free");
    await expect(other.getByRole("button", { name: BILLING_TEXT.manage })).toHaveCount(0);

    // The replacement now has a real fixture customer, so a portal call would otherwise succeed.
    await buyPlan(other, "Agency");
    await staleSubmit(page, "/api/billing/portal", BILLING_TEXT.manage, original);
    await expect(page).toHaveURL(/\/account\?checkout=success$/);
    await page.goto("/account");
    await expect(page.getByTestId("account-email")).toHaveText(replacement);
    await expect(page.getByTestId("plan-name")).toHaveText("Agency");
  } finally {
    await setClockOffset(request, 0);
  }
});
