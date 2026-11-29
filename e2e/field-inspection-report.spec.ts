import { test, expect } from "./fixtures/csp";
import { analyzeFixture } from "./support/agent";
import { fits } from "./support/layout";

test("failed checks show guidance and passed checks reveal evidence from the keyboard", async ({ page }) => {
  await analyzeFixture(page, "bakery.fixture.test");

  const failed = page.getByTestId("check-aw.manifest");
  await expect(failed).toHaveAttribute("open", "");
  await expect(failed.getByText("Fix:", { exact: false })).toBeVisible();
  await expect(failed.locator("summary + div > p").first()).toBeVisible();

  const passed = page.getByTestId("check-read.server-text");
  const evidence = passed.locator("summary + div > p");
  await expect(evidence).toBeHidden();
  await passed.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(evidence).toBeVisible();
});

test("the desktop report links focus their sections", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await analyzeFixture(page, "bakery.fixture.test");
  const nav = page.getByRole("navigation", { name: "Report sections" });
  for (const [link, section] of [
    ["01 Score", "Score"],
    ["02 Fix first", "Fix these first"],
    ["03 The agent", "The agent"],
    ["04 Install", "Put this agent on your site"],
    ["05 All checks", "All checks"],
  ] as const) {
    await nav.getByRole("link", { name: link }).click();
    await expect(page.getByRole("region", { name: section, exact: true })).toBeFocused();
  }
  await expect(page.getByRole("navigation", { name: "Report actions" })).toBeHidden();
});

test("the report phone actions leave the footer and focused controls reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await analyzeFixture(page, "bakery.fixture.test");
  const bar = page.getByRole("navigation", { name: "Report actions" });
  await expect(bar).toBeVisible();
  await bar.getByRole("link", { name: "Get the files" }).click();
  await expect(page.getByRole("region", { name: "Put this agent on your site" })).toBeFocused();

  const contact = page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "Contact" });
  await contact.scrollIntoViewIfNeeded();
  await contact.focus();
  const contactBox = await contact.boundingBox();
  const barBox = await bar.boundingBox();
  expect(contactBox!.y + contactBox!.height).toBeLessThanOrEqual(barBox!.y);
  await contact.click({ trial: true });
});

test("the report fits phone, tablet and desktop widths", async ({ page }) => {
  await analyzeFixture(page, "bakery.fixture.test");
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    await fits(page);
  }
  await page.setViewportSize({ width: 390, height: 840 });
  const controls = page.locator(".fi-report summary, .fi-phone-actions a, #report-install [download]");
  expect(await controls.count()).toBeGreaterThan(0);
  for (const control of await controls.all()) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});
