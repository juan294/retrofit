import { test, expect } from "./fixtures/csp";
import { connectKey, mockOtari, OTARI } from "./support/agent";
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
    await askForBooking(page);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading")).toHaveText("Preview only: nothing will be sent");
    await expect(dialog).toContainText("12:30");
    await expect(dialog).toContainText(bookingArgs().date);
    await enterBookingDetails(dialog);
    await dialog.getByRole("button", { name: "Preview only: nothing will be sent" }).click();
    await expect(page.locator("#ns-msgs")).toContainText("Preview only. Nothing was sent.");
    expect(bakeryRequests).toEqual([]);
    expect(bakery.posts).toEqual([]);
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
      const router = await mockOtari(page, bookingScript);
      await page.goto(BAKERY_ORIGIN + "/assistant/");
      await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
      await page.locator(".ns-settings > summary").click();
      await page.getByPlaceholder("Paste your API key").fill(OTARI.key);
      await page.getByRole("button", { name: "Save and start" }).click();
      await expect(page.locator("#assistant-status")).toHaveText("Assistant connected to this page.");
      const dialog = page.getByRole("dialog");
      const chat = page.locator("#ns-msgs");

      await askForBooking(page);
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Don't send" }).click();
      await expect(chat).toContainText("You declined. Nothing was sent.");
      expect(bakery.posts).toEqual([]);

      await askForBooking(page);
      await enterBookingDetails(dialog);
      await dialog.getByRole("button", { name: "Request a table" }).click();
      await expect(chat).toContainText("The bakery received your request.");
      await expect(page.locator("[data-retrofit-form-receipt]")).toContainText(/LL-[A-F0-9]{6}/);
      expect(bakery.posts.map(fields => Object.fromEntries(fields))).toEqual([
        { ...bookingArgs(), party: "2", ...visitor },
      ]);

      await page.route(BAKERY_ORIGIN + "/", async route => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace('name="party"', 'name="party_changed"') });
      });
      await askForBooking(page);
      await expect(chat).toContainText("This form changed. Use the bakery page.");
      await expect(dialog).toHaveCount(0);
      expect(bakery.posts).toHaveLength(1);
      await page.unroute(BAKERY_ORIGIN + "/");

      let failures = 0;
      await page.route(BAKERY_POST, route => {
        failures++;
        return route.fulfill({ status: 422, contentType: "text/html", body: `<h1>Refused</h1><p>${visitor.name} ${visitor.email}</p>` });
      });
      await askForBooking(page);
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
        await askForBooking(page);
        await enterBookingDetails(dialog);
        await dialog.getByRole("button", { name: "Request a table" }).click();
        await expect(chat).toContainText("The request may have gone through. Check the site before repeating it.", { timeout: 15_000 });
        await askForBooking(page);
        await expect(chat).toContainText("Check your email or the site before you try again.");
        await expect(dialog).toHaveCount(0);
        expect(interrupted).toBe(1);
        expect(bakery.posts).toHaveLength(1);
        expectPrivateDetails(router.bodies);
      } finally {
        release();
      }
    } finally {
      await bakery.close();
    }
  } finally {
    await bundle.clean();
  }
});
