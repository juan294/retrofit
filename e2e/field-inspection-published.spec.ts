import { test, expect } from "./fixtures/csp";
import { HOME_TEXT } from "@/lib/site/home-texts";
import { PUBLISHED_PAGE_TEXT } from "@/lib/site/publish-texts";
import { claimHostOf, CLAIM_HOST } from "./support/claims";
import { fits } from "./support/layout";
import { pageUrl, publishedOwner } from "./support/publish";

test("the published report and connect controls fit phone, tablet and desktop widths", async ({ page }) => {
  test.setTimeout(120_000);
  await publishedOwner(page, CLAIM_HOST, "field-inspection-public");
  await page.goto(pageUrl(CLAIM_HOST));

  const host = claimHostOf(CLAIM_HOST);
  const heading = page.getByRole("heading", { level: 1, name: PUBLISHED_PAGE_TEXT.title(host) });
  await expect(heading).toHaveText(host);
  await expect(heading.locator("wbr")).toHaveCount(host.split(".").length - 1);
  await expect(page.getByTestId("published-by")).toBeVisible();
  await expect(page.getByTestId("score-total")).toBeVisible();
  await expect(page.getByText("The agent starts here", { exact: true })).toBeVisible();
  await expect(page.getByTestId("preview-mount")).toHaveCount(0);

  const cta = page.getByRole("link", { name: HOME_TEXT.publicReportAction, exact: true });
  await expect(cta).toHaveAttribute("href", "/");
  const controls = [
    page.getByLabel("Paste your key", { exact: true }),
    page.getByRole("button", { name: "Connect", exact: true }),
    cta,
  ];
  await page.evaluate(() => document.fonts.ready);
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await fits(page);
    for (const control of controls) {
      await expect(control).toBeVisible();
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }
});
