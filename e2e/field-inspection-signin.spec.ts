import { test, expect } from "./fixtures/csp";
import { askForLink, CONFIRM_PATH, newEmail } from "./support/account";
import { fits } from "./support/layout";

const steps = {
  address: "Step 1 of 3 · Your address",
  link: "Step 2 of 3 · The link",
  confirm: "Step 3 of 3 · Confirm",
};

test("the sign-in screens show the address, email link and confirmation steps", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByText(steps.address, { exact: true })).toBeVisible();
  const link = await askForLink(page, newEmail("field-inspection"));
  await expect(page.getByText(steps.link, { exact: true })).toBeVisible();
  await page.goto(link);
  await expect(page.getByText(steps.confirm, { exact: true })).toBeVisible();
});

test("the sign-in and confirm controls fit phone, tablet and desktop layouts", async ({ page }) => {
  for (const path of ["/sign-in", CONFIRM_PATH]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      await fits(page);
    }
    await page.setViewportSize({ width: 390, height: 840 });
    for (const control of await page.locator("main input:visible, main button:visible").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }
});
