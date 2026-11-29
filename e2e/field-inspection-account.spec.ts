import { expect, test } from "./fixtures/csp";
import { FLAKY_HOST, FRESH_HOST, CLAIM_HOST, claimPanel, claimStates } from "./support/claims";
import { fits } from "./support/layout";
import { badgeUrl, publishOn } from "./support/publish";

test("the account shows each claim stage and loads the published badge preview", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { other, close } = await claimStates(page, browser, "inspection");
  try {
    await expect(claimPanel(page, FRESH_HOST).getByTestId("claim-stage")).toHaveText("Step 1 · Prove it");
    await expect(claimPanel(page, FLAKY_HOST).getByTestId("claim-stage")).toHaveText("Needs attention");
    await expect(claimPanel(page, CLAIM_HOST).getByTestId("claim-stage")).toHaveText("Needs attention");

    const claim = claimPanel(other, CLAIM_HOST);
    await expect(claim.getByTestId("claim-stage")).toHaveText("Step 2 · Publish it");
    const [previewResponse] = await Promise.all([
      other.waitForResponse((response) => response.url() === badgeUrl(CLAIM_HOST) && response.request().resourceType() === "image"),
      publishOn(other, CLAIM_HOST),
    ]);
    await expect(claim.getByTestId("claim-stage")).toHaveText("Step 3 · Live");
    const image = claim.getByRole("img", { name: "Agent-ready score by Retrofit" });
    await expect(image).toBeVisible();
    expect(previewResponse.status()).toBe(200);
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

    for (const width of [390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      await other.setViewportSize({ width, height: 840 });
      await fits(page);
      await fits(other);
    }
    await page.setViewportSize({ width: 390, height: 840 });
    const controls = page.getByTestId("claims").locator("button, select, label.fi-choice");
    expect(await controls.count()).toBeGreaterThan(0);
    for (const control of await controls.all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  } finally {
    await close();
  }
});
