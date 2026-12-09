import { expect, test } from "./fixtures/csp";
import { analyzeFixture, connectKey, mockOtari } from "./support/agent";
import { callerScript } from "./support/caller";
import { contrastOf } from "./support/contrast";
import { fits } from "./support/layout";
import { askHarbor, HARBOR_READ_ANSWER, installPartnerBakery, openHarbor } from "./support/partner-bakery";

type Locator = import("@playwright/test").Locator;
type Page = import("@playwright/test").Page;

// Demo requests use signed headers. The layout evidence is the screenshot.
test.use({ deviceScaleFactor: 1, trace: "off" });

const sizes = [[320, 640], [390, 844], [768, 1024], [1440, 900], [3008, 1692]] as const;
const shots = ".local/design/demo-ui-polish/shots";

async function cardContains(card: Locator) {
  await expect(card).toBeVisible();
  const problems = await card.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const errors: string[] = [];
    for (const child of element.querySelectorAll("button, .ns-consent-sub")) {
      const r = child.getBoundingClientRect();
      if (r.left < bounds.left || r.right > bounds.right || r.top < bounds.top || r.bottom > bounds.bottom) {
        errors.push(`Outside the card: ${child.textContent}`);
      }
      if (child.scrollWidth > child.clientWidth) errors.push(`Overflow: ${child.textContent}`);
      if (child instanceof HTMLButtonElement) {
        // Count actual text lines independently of button padding and the minimum touch target.
        const range = document.createRange();
        range.selectNodeContents(child);
        if (range.getClientRects().length !== 1) errors.push(`Wrapped button: ${child.textContent}`);
      }
    }
    return errors;
  });
  expect(problems).toEqual([]);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${shots}/${name}.png`, animations: "disabled" });
}

test("Harbor keeps the partner consent and window controls inside the chat from phone to recording size", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const bakery = await installPartnerBakery(page, testInfo);
  try {
    await openHarbor(page);
    const card = await askHarbor(page, "read");
    await expect(card.locator(".ns-consent-sub")).toContainText("127.0.0.1:3012");
    await expect(card.getByRole("button")).toHaveCount(3);
    const status = page.locator("#ns-msgs > .ns-turn-status");
    await expect(card).toBeVisible();
    await expect(status).toBeHidden();
    await expect(card).toHaveCSS("background-color", "rgb(247, 251, 239)");
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await cardContains(card);
      await fits(page);
      if (width === 390 || width === 1440 || width === 3008) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await card.scrollIntoViewIfNeeded();
        await shot(page, `harbor-consent-${width}`);
      }
    }
    await expect(page.locator("#harbor-app")).toHaveAttribute("data-ns-layout", "composed");
    const { main, chat } = await page.evaluate(() => ({
      main: document.querySelector("main")!.getBoundingClientRect().toJSON(),
      chat: document.querySelector(".ns-chat")!.getBoundingClientRect().toJSON(),
    }));
    await testInfo.attach("Recording-size chat and gutters (CSS pixels)", {
      body: JSON.stringify({ width: chat.width, height: chat.height, left: main.left, right: 3008 - main.right }),
      contentType: "application/json",
    });
    expect(chat.width).toBeGreaterThanOrEqual(3008 * 0.55);
    expect(chat.height).toBeGreaterThanOrEqual(1692 * 0.55);
    expect(main.left).toBeLessThanOrEqual(3008 * 0.1);
    expect(3008 - main.right).toBeLessThanOrEqual(3008 * 0.1);
    expect((await contrastOf(card.getByRole("button", { name: "Decline" }))).ratio).toBeGreaterThanOrEqual(4.5);

    // Check an unbroken DNS label as well as the short local origin. Restore the real
    // consent text before the visitor approves the real partner request.
    await page.setViewportSize({ width: 320, height: 640 });
    const domain = card.locator(".ns-consent-sub");
    const original = await domain.innerText();
    await domain.evaluate((node) => { node.textContent = `https://${"w".repeat(63)}.example.test`; });
    await cardContains(card);
    await domain.evaluate((node, text) => { node.textContent = text; }, original);
    await card.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(page.locator("#ns-msgs")).toContainText(HARBOR_READ_ANSWER);
    await expect(page.locator(".ns-llmbadge")).toHaveCount(1);
    await expect(page.locator(".ns-llmbadge")).toBeHidden();

    const booking = await askHarbor(page, "book");
    await booking.getByRole("button", { name: "Allow", exact: true }).click();
    const prompt = page.locator(".ns-action-window").last();
    await expect(prompt.locator(".ns-consent-sub")).toContainText("127.0.0.1:3012");
    await expect(prompt.getByRole("button")).toHaveCount(2);
    for (const [width, height] of [[390, 844], [3008, 1692]] as const) {
      await page.setViewportSize({ width, height });
      await cardContains(prompt);
    }
  } finally {
    await bakery.close();
  }
});

test("Harbor can grant partner consent when the shared stylesheet fails to load", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const bakery = await installPartnerBakery(page, testInfo);
  try {
    let blocked = 0;
    await page.route("**/retrofit-widget.css", route => {
      blocked++;
      return route.abort();
    });
    await openHarbor(page);
    expect(blocked).toBeGreaterThan(0);
    const card = await askHarbor(page, "read");
    await card.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(page.locator("#ns-msgs")).toContainText(HARBOR_READ_ANSWER);
  } finally {
    await bakery.close();
  }
});

test("the hosted conformance agent keeps the consent controls inside the card at phone and recording widths", async ({ page }) => {
  await mockOtari(page, callerScript);
  await page.goto("/conformance");
  await connectKey(page);
  const mount = page.getByTestId("preview-mount");
  const input = mount.getByRole("textbox").last();
  await input.fill("call harbor_tours");
  await input.press("Enter");
  const card = mount.locator(".ns-consent").last();
  await expect(card.getByRole("button")).toHaveCount(3);
  for (const [width, height] of [[390, 844], [3008, 1692]] as const) {
    await page.setViewportSize({ width, height });
    await cardContains(card);
  }
  await expect(mount.locator("[data-ns-layout=composed]")).toHaveClass(/\brf-widget-fi\b/);
});

test("the hosted report shows its agent panel at desktop and recording widths", async ({ page }) => {
  await analyzeFixture(page, "bakery.fixture.test");
  const panel = page.locator("#report-agent");
  await expect(panel.getByRole("button", { name: "Developer" })).toBeVisible();
  const widget = panel.locator("[data-ns-layout=composed]");
  await expect(widget).toHaveClass(/\brf-widget-fi\b/);
  await expect(widget.locator(".ns-llmbadge")).toBeVisible();
  for (const [width, height] of [[1440, 900], [3008, 1692]] as const) {
    await page.setViewportSize({ width, height });
    await fits(page);
    if (width === 1440) expect((await widget.locator(".ns-chat").boundingBox())!.height).toBe(480);
    await panel.screenshot({ path: `${shots}/hosted-report-agent-${width}.png`, animations: "disabled" });
  }
});
