import { test, expect } from "./fixtures/csp";
import { analyzeFixture, connectKey, mockOtari, OTARI } from "./support/agent";
import { lastToolResult } from "./support/mock-router";
import {
  BAKERY_ORIGIN, BAKERY_POST, analyzeBakery, askForBooking, bookingArgs, bookingScript, downloadBakeryBundle,
  enterBookingDetails, expectPrivateDetails, serveDemoBakery, visitor,
} from "./support/demo-bakery";

// The installed assistant deliberately starts a demo inference session before the BYOK test.
test.use({ trace: "off" });

test("the bakery preview reviews the request without contacting the bakery", async ({ page }) => {
  const bakery = await serveDemoBakery();
  try {
    const router = await mockOtari(page, bookingScript);
    const bakeryRequests: string[] = [];
    page.on("request", request => {
      if (request.url().startsWith(BAKERY_ORIGIN)) bakeryRequests.push(request.url());
    });
    await analyzeBakery(page);
    await connectKey(page);
    const date = bookingArgs().date;
    await askForBooking(page, date);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading")).toHaveText("Preview only: nothing will be sent");
    await expect(dialog).toContainText("12:30");
    await expect(dialog).toContainText(date);
    await enterBookingDetails(dialog);
    await dialog.getByRole("button", { name: "Preview only: nothing will be sent" }).click();
    await expect(page.locator("#ns-msgs")).toContainText("Preview only. Nothing was sent.");
    expect(bakeryRequests).toEqual([]);
    expect(bakery.posts).toEqual([]);
    expect(JSON.stringify(router.bodies)).toContain("Install the assistant on the site to send requests.");
    expectPrivateDetails(router.bodies);
  } finally {
    await bakery.close();
  }
});

test("the installed bakery confirms, declines and recovers without sending personal details to the model", async ({ page }, testInfo) => {
  test.setTimeout(100_000);
  const before = await serveDemoBakery();
  const bundle = await (async () => {
    try {
      await analyzeBakery(page);
      return await downloadBakeryBundle(page, testInfo);
    } finally {
      await before.close();
    }
  })();
  try {
    const bakery = await serveDemoBakery({ installed: bundle.installed });
    try {
      const router = await mockOtari(page, body => {
        const result = lastToolResult(body);
        if (result?.includes("could not check")) return { text: "The bakery form is unavailable. Nothing was sent." };
        return bookingScript(body);
      });
      await page.goto(BAKERY_ORIGIN + "/assistant/");
      await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
      await page.locator(".ns-settings > summary").click();
      await page.getByPlaceholder("Paste your API key").fill(OTARI.key);
      await page.getByRole("button", { name: "Save and start" }).click();
      await expect(page.locator("#assistant-status")).toHaveText("Assistant connected to this page.");
      const dialog = page.getByRole("dialog");
      const chat = page.locator("#ns-msgs");

      const date = bookingArgs().date;
      await askForBooking(page, date);
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(chat).toContainText("You declined. Nothing was sent.");
      expect(bakery.posts).toEqual([]);

      for (const check of [1, 2]) {
        let reads = 0;
        await page.route(BAKERY_ORIGIN + "/", route => ++reads === check ? route.abort("failed") : route.continue());
        await askForBooking(page, date);
        if (check === 2) {
          await enterBookingDetails(dialog);
          await dialog.getByRole("button", { name: "Request a table" }).click();
        }
        await expect(chat.getByText("The bakery form is unavailable. Nothing was sent.")).toHaveCount(check);
        expect(reads).toBe(check);
        await expect(dialog).toHaveCount(0);
        expect(bakery.posts).toEqual([]);
        await page.unroute(BAKERY_ORIGIN + "/");
      }

      await askForBooking(page, date);
      await enterBookingDetails(dialog);
      await dialog.getByRole("button", { name: "Request a table" }).click();
      await expect(chat).toContainText("The bakery received your request.");
      await expect(page.locator("[data-retrofit-form-receipt]")).toContainText(/LL-[A-F0-9]{6}/);
      expect(bakery.posts.map(fields => Object.fromEntries(fields))).toEqual([
        { ...bookingArgs(date), party: "2", ...visitor },
      ]);

      await page.route(BAKERY_ORIGIN + "/", async route => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace('name="party"', 'name="party_changed"') });
      });
      await askForBooking(page, date);
      await expect(chat).toContainText("This form changed. Use the bakery page.");
      await expect(dialog).toHaveCount(0);
      expect(bakery.posts).toHaveLength(1);
      await page.unroute(BAKERY_ORIGIN + "/");

      let failures = 0;
      await page.route(BAKERY_POST, route => {
        failures++;
        return route.fulfill({ status: 422, contentType: "text/html", body: `<h1>Refused</h1><p>${visitor.name} ${visitor.email}</p>` });
      });
      await askForBooking(page, date);
      await enterBookingDetails(dialog);
      await dialog.getByRole("button", { name: "Request a table" }).click();
      await expect(chat).toContainText("The site answered 422. Nothing is confirmed.");
      expect(failures).toBe(1);
      await page.unroute(BAKERY_POST);

      let interrupted = 0;
      let release = () => {};
      const hanging = new Promise<void>(resolve => { release = resolve; });
      await page.route(BAKERY_POST, async route => {
        interrupted++;
        await hanging;
        await route.abort().catch(() => undefined);
      });
      try {
        await askForBooking(page, date);
        await enterBookingDetails(dialog);
        await dialog.getByRole("button", { name: "Request a table" }).click();
        await expect(chat).toContainText("The request may have gone through. Check the site before repeating it.", { timeout: 15_000 });
        await askForBooking(page, date);
        await expect(chat).toContainText("Check your email or the site before you try again.");
        await expect(dialog).toHaveCount(0);
        expect(interrupted).toBe(1);
        expect(bakery.posts).toHaveLength(1);
        expectPrivateDetails(router.bodies);
      } finally {
        release();
      }
      await page.unroute(BAKERY_POST);
      await page.reload();
      await expect(page.locator("#assistant-status")).toHaveText("Assistant connected to this page.");
      await askForBooking(page, date);
      await expect(dialog).toBeVisible();
      await enterBookingDetails(dialog);
      await dialog.getByRole("button", { name: "Request a table" }).click();
      await expect(chat).toContainText("The bakery received your request.");
      expect(bakery.posts).toHaveLength(2);
      await page.route(BAKERY_POST, async route => {
        expect((await route.fetch()).ok()).toBe(true);
        await route.abort();
      });
      await askForBooking(page, date);
      await enterBookingDetails(dialog);
      await dialog.getByRole("button", { name: "Request a table" }).click();
      await expect(chat).toContainText("The request may have gone through. Check the site before repeating it.");
      await askForBooking(page, date);
      await expect(chat).toContainText("Check your email or the site before you try again.");
      await expect(dialog).toHaveCount(0);
      expect(bakery.posts).toHaveLength(3);
      expectPrivateDetails(router.bodies);
    } finally {
      await bakery.close();
    }
  } finally {
    await bundle.clean();
  }
});


test("the preview links to a skipped search form on its source page", async ({ page }) => {
  await analyzeFixture(page, "agentified.fixture.test");
  const skipped = page.getByText("Forms the preview could not use", { exact: true });
  await skipped.click();
  const disclosure = page.locator("details").filter({ has: skipped });
  await expect(disclosure).toContainText("This is a search or look-up form.");
  await expect(disclosure.getByRole("link", { name: "Open the source page" }).first()).toHaveAttribute("href", "http://agentified.fixture.test:3011/book");
});
