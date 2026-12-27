import { HOME_TEXT } from "@/lib/site/home-texts";
import { PUBLISHED_PAGE_TEXT } from "@/lib/site/publish-texts";
import { askForLink, CONFIRM_PATH, newEmail } from "./support/account";
import { claimHostOf, claimPanel, claimStates, CLAIM_HOST, FLAKY_HOST, FRESH_HOST } from "./support/claims";
import { badgeUrl, pageUrl, publishedOwner, publishOn } from "./support/publish";
import { test, expect } from "./fixtures/csp";
import { analyzeFixture, connectKey, mockOtari } from "./support/agent";
import { callerScript } from "./support/caller";
import { contrastOf } from "./support/contrast";
import { fits } from "./support/layout";

// The Field Inspection design (docs/plans/2026-11-26-field-inspection-ui.md).

type Page = import("@playwright/test").Page;

const INK = "rgb(14, 14, 14)";
const PAPER = "rgb(240, 241, 240)";

/** The first family of the element's computed font: the name next/font generated. */
const firstFamily = (page: Page, selector: string) =>
  page.evaluate((s) => getComputedStyle(document.querySelector(s)!).fontFamily.split(",")[0]!.trim(), selector);

// Fails if a font comes from another host (the page policy has font-src 'self'), or if a face never loads.
test("both font families load from Retrofit's own origin", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const fonts: { url: string; status: number }[] = [];
  page.on("response", (r) => {
    if (r.request().resourceType() === "font") fonts.push({ url: r.url(), status: r.status() });
  });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  expect(fonts.length).toBeGreaterThanOrEqual(2);
  for (const f of fonts) {
    expect(new URL(f.url).origin, f.url).toBe(origin);
    expect(f.status, f.url).toBe(200);
  }
  // The address field uses the mono family; the body uses the text family.
  const body = await firstFamily(page, "body");
  const mono = await firstFamily(page, "#site-url");
  expect(mono).not.toBe(body);
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
  const bare = (family: string) => family.replace(/^["']|["']$/g, "");
  expect(loaded.map(bare)).toEqual(expect.arrayContaining([bare(body), bare(mono)]));
});

// Fails if the display face is not the variable font with a width axis: a fallback or a fixed-width file
// renders the same width at 62% and at 100%, and every display heading then overflows its design.
test("the display face is really condensed at 62% width", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const [narrow, normal] = await page.evaluate(() => {
    const family = getComputedStyle(document.body).fontFamily;
    const width = (stretch: string) => {
      const el = document.createElement("span");
      el.textContent = "AGENT READINESS INSPECTION";
      el.style.cssText = `position:absolute;white-space:nowrap;font-family:${family};font-weight:900;font-size:40px;font-stretch:${stretch}`;
      document.body.append(el);
      const w = el.getBoundingClientRect().width;
      el.remove();
      return w;
    };
    return [width("62%"), width("100%")];
  });
  expect(normal).toBeGreaterThan(100);
  expect(narrow).toBeLessThan(normal! * 0.75);
});

// Decision D2. Fails if a dark system changes any page colour.
for (const colorScheme of ["light", "dark"] as const) {
  test(`the page is ink on paper when the system is in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/pricing");
    const body = await page.evaluate(() => {
      const s = getComputedStyle(document.body);
      return { color: s.color, background: s.backgroundColor };
    });
    expect(body).toEqual({ color: INK, background: PAPER });
  });
}

// Stuck state: forced colours remove fills. Fails if a control is then left without an edge, or a link without a mark.
test("with forced colours the address form and the navigation stay usable", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/");
  const field = page.getByLabel("Your website address");
  const button = page.getByRole("button", { name: "Score my site" });
  for (const el of [field, button]) {
    await expect(el).toBeVisible();
    expect(await el.evaluate((n) => parseFloat(getComputedStyle(n).borderTopWidth))).toBeGreaterThanOrEqual(1);
  }
  for (const name of ["Pricing", "Account"]) {
    const link = page.getByRole("navigation", { name: "Retrofit" }).getByRole("link", { name });
    await expect(link).toBeVisible();
    expect(await link.evaluate((n) => getComputedStyle(n).textDecorationLine)).toContain("underline");
  }
});

// Stuck state: a font file does not load. Fails if the fallback fonts push a page wider than a 320 px screen.
test.describe("without the font files", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test("the home page and a report still fit a 320 px screen", async ({ page }) => {
    let aborted = 0;
    await page.route("**/*.woff2", (route) => {
      aborted += 1;
      return route.abort();
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Using Retrofit's free AI")).toBeVisible();
    expect(aborted).toBeGreaterThanOrEqual(1);
    await fits(page);
    // The address field falls back to a system mono, never to a proportional face made to look like the mono one.
    const families = await page.evaluate(() => getComputedStyle(document.querySelector("#site-url")!).fontFamily.split(",").map((f) => f.trim()));
    expect(families[1]).toBe("ui-monospace");
    await analyzeFixture(page, "bakery.fixture.test");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download the files" })).toBeVisible();
    await fits(page);
  });
});

// Stuck state: before the page's scripts run, the button is disabled. Fails if it then looks like an active
// button, or if its label is too faint to read.
test.describe("before hydration", () => {
  test.use({ javaScriptEnabled: false });

  test("the disabled address button is marked by its border and its label stays readable", async ({ page }) => {
    await page.goto("/");
    const button = page.getByRole("button", { name: "Score my site" });
    await expect(button).toBeDisabled();
    const style = await button.evaluate((n) => {
      const s = getComputedStyle(n);
      return { border: s.borderTopStyle, cursor: s.cursor, color: s.color, background: s.backgroundColor, opacity: s.opacity };
    });
    expect(style).toEqual({ border: "dashed", cursor: "not-allowed", color: INK, background: PAPER, opacity: "1" });
  });
});

test("the homepage puts the address form in the teal Field Inspection hero", async ({ page }) => {
  await page.goto("/");
  const hero = page.locator("section").filter({ has: page.getByRole("heading", { level: 1 }) });
  await expect(hero).toHaveCSS("background-color", "rgb(38, 239, 233)");
  await expect(hero.getByRole("heading", { level: 1, name: "Can AI agents read your website?" })).toBeVisible();
  await expect(hero.getByText("Add an assistant that answers questions from your site and helps visitors find the right page.", { exact: true })).toBeVisible();
  await expect(hero.getByRole("textbox", { name: "Your website address" })).toBeVisible();
  await expect(hero.getByRole("button", { name: "Score my site" })).toBeEnabled();
  await expect(page.getByRole("heading", { name: /one address in.*three things out/i })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    await fits(page);
  }
  await page.setViewportSize({ width: 390, height: 840 });
  for (const control of await hero.locator("input, button").all()) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test("the homepage developer button has the full phone touch target", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const chat = page.getByTestId("preview-mount");
  const developer = chat.getByRole("button", { name: "Developer", exact: true });
  await expect(developer).toBeVisible();
  expect((await developer.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectPhoneControl(chat.getByRole("button", { name: "Send", exact: true }));
});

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

for (const useFallbackFont of [false, true]) {
  test(`the report stamp label clears the inner ring${useFallbackFont ? " with fallback fonts" : ""}`, async ({ page }) => {
    if (useFallbackFont) await page.route("**/*.woff2", (route) => route.abort());
    await page.emulateMedia({ reducedMotion: "reduce" });
    await analyzeFixture(page, "bakery.fixture.test");
    await page.evaluate(() => document.fonts.ready);

    const stamp = page.locator(".fi-report-stamp");
    const label = stamp.getByText("Inspected", { exact: true });
    await expect(label).toBeVisible();
    for (const width of [320, 390, 1040, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const { clearance, lines } = await label.evaluate((element) => {
        const circle = element.parentElement!;
        const { outlineOffset, outlineWidth } = getComputedStyle(circle);

        // Measure in the stamp's coordinate space. Its rotation preserves distances to the ring.
        circle.style.transform = "none";
        const stampRect = circle.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const labelRect = range.getBoundingClientRect();
        const lines = range.getClientRects().length;
        circle.style.removeProperty("transform");

        const centerX = (stampRect.left + stampRect.right) / 2;
        const centerY = (stampRect.top + stampRect.bottom) / 2;
        const farthestX = Math.max(Math.abs(labelRect.left - centerX), Math.abs(labelRect.right - centerX));
        const farthestY = Math.max(Math.abs(labelRect.top - centerY), Math.abs(labelRect.bottom - centerY));
        const radius = stampRect.width / 2 + parseFloat(outlineOffset) - parseFloat(outlineWidth);
        return { clearance: radius - Math.hypot(farthestX, farthestY), lines };
      });
      expect(lines, `${width}px viewport`).toBe(1);
      expect(clearance, `${width}px viewport`).toBeGreaterThanOrEqual(5);
    }
  });
}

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
  const controls = page.locator(".fi-report summary:visible, .fi-phone-actions a, #report-install [download]");
  expect(await controls.count()).toBeGreaterThan(0);
  for (const control of await controls.all()) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

type Locator = import("@playwright/test").Locator;

test("the agent boot failure is a readable Field Inspection notice", async ({ page }) => {
  const message = "The agent manifest is temporarily unavailable.";
  await page.route("**/agent-manifest.json", (route) => route.fulfill({ status: 503, json: { message } }));
  await page.goto("/");
  const agent = page.getByRole("region", { name: "Agent", exact: true });
  const alert = agent.getByRole("alert");
  await expect(alert).toHaveText(`${message} Retry chat`);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectPhoneControl(alert.getByRole("button", { name: "Retry chat" }));
  await expect(agent.getByText("Action needed", { exact: true })).toBeVisible();
  const { ratio, color, background } = await contrastOf(alert);
  expect(ratio, `${color} on ${background}`).toBeGreaterThanOrEqual(4.5);
});

async function expectPhoneControl(control: Locator) {
  await expect(control).toBeVisible();
  expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const { ratio, color, background } = await contrastOf(control);
  expect(ratio, `${color} on ${background}`).toBeGreaterThanOrEqual(4.5);
}

test("chat and consent controls stay readable and reachable at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockOtari(page, callerScript);
  await page.goto("/conformance");
  await connectKey(page);
  const mount = page.getByTestId("preview-mount");
  await expectPhoneControl(mount.getByRole("button", { name: "Send", exact: true }));
  const input = mount.getByRole("textbox").last();
  await input.fill("call harbor_tours");
  await input.press("Enter");
  const consent = mount.locator(".ns-consent").last();
  for (const name of ["Allow", "Always allow", "Decline"]) {
    await expectPhoneControl(consent.getByRole("button", { name, exact: true }));
  }
  await consent.getByRole("button", { name: "Decline", exact: true }).click();
});

for (const path of ["/", "/pricing"]) {
  test(`the footer on ${path} keeps the copyright at the right edge`, async ({ page }) => {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const footer = page.getByRole("contentinfo");
    const links = footer.getByRole("navigation", { name: "Footer" });
    const copyright = footer.getByText("© 2026. All rights reserved.", { exact: true });
    await expect(copyright).toBeVisible();
    await expect(footer.getByText(/^Retrofit$/i)).toHaveCount(0);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 840 });
      const footerBox = (await footer.boundingBox())!;
      const linksBox = (await links.boundingBox())!;
      const copyrightBox = (await copyright.boundingBox())!;
      const rightPadding = await footer.evaluate((node) => parseFloat(getComputedStyle(node).paddingRight));
      expect(copyrightBox.x + copyrightBox.width).toBeCloseTo(footerBox.x + footerBox.width - rightPadding, 0);
      if (width === 1440) {
        expect(copyrightBox.x).toBeGreaterThan(linksBox.x + linksBox.width);
        expect(copyrightBox.y).toBeLessThan(linksBox.y + linksBox.height);
      } else {
        expect(copyrightBox.y).toBeGreaterThanOrEqual(linksBox.y + linksBox.height);
      }
      await fits(page);
    }
  });
}

test("the homepage footer stays in place while the agent starts", async ({ page }) => {
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 840 });
    const resume = Promise.withResolvers<void>();
    await page.route("**/api/inference/session", async (route) => {
      await resume.promise;
      await route.continue();
    }, { times: 1 });
    await page.goto("/");
    const pricing = page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "Pricing" });
    const pageTop = () => pricing.evaluate((link) => link.getBoundingClientRect().top + window.scrollY);
    let before = 0;
    try {
      await expect(page.getByText("Starting Retrofit's free AI")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      before = await pageTop();
    } finally {
      resume.resolve();
    }
    await expect(page.getByTestId("preview-mount").getByRole("button", { name: "Send", exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const after = await pageTop();
    expect.soft(Math.abs(after - before), `Shift at ${width}px`).toBeLessThan(1);
  }
});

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
    const group = page.locator(".fi-report-groups").getByText("Discoverability", { exact: true });
    expect(await group.evaluate((label) => {
      const text = document.createRange();
      text.selectNodeContents(label);
      return text.getClientRects().length;
    }), `Discoverability label at ${width}px`).toBe(1);
    for (const control of controls) {
      await expect(control).toBeVisible();
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }
});

test("pricing presents three numbered plan sheets and the judges page names the challenge", async ({ page }) => {
  await page.goto("/pricing");
  for (const number of ["01", "02", "03"]) {
    await expect(page.getByText(`Plan ${number}`, { exact: true })).toBeVisible();
  }
  await page.goto("/judges");
  await expect(page.getByText("Open Agentic Web Challenge", { exact: true })).toBeVisible();
});

test("the remaining Field Inspection pages fit phone, tablet and desktop widths", async ({ page }) => {
  for (const path of [
    "/pricing",
    "/judges",
    "/bot",
    "/privacy",
    "/terms",
    `/unsubscribe?t=${"a".repeat(32)}`,
    "/unsubscribe?result=done",
    "/conformance",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (path === "/conformance") {
      await expect(page.getByTestId("preview-mount").getByRole("button", { name: "Developer", exact: true })).toBeVisible();
    }
    await page.evaluate(() => document.fonts.ready);
    for (const width of [390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      await fits(page);
    }
    await page.setViewportSize({ width: 390, height: 840 });
    const controls = page.locator("main :is(button, select, summary, input:not([type='checkbox'], [type='radio'])):visible");
    for (const control of await controls.all()) {
      expect((await control.boundingBox())!.height, path).toBeGreaterThanOrEqual(44);
    }
  }
});
