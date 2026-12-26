import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test, expect } from "./fixtures/csp";
import {
  BAKERY_ORIGIN, BAKERY_POST, bookingArgs, enterBookingDetails, expectPrivateDetails, visitor,
} from "./support/demo-bakery";
import { resetUpstreamLog, upstreamLog } from "./support/mock-upstream";
import { lastToolResult, toolNames, type ChatBody } from "./support/mock-router";
import {
  askHarbor, HARBOR_BOOK_ANSWER, HARBOR_CANCEL_ANSWER, HARBOR_READ_ANSWER, installPartnerBakery, openBakeryWindow, openHarbor,
} from "./support/partner-bakery";

// Request traces can include signed demo headers. Assert through the mock upstream instead.
test.use({ trace: "off" });
const exec = promisify(execFile);

async function modelBodies(): Promise<ChatBody[]> {
  return (await upstreamLog()).flatMap(({ body }) => body ? [body] : []);
}

test("Harbor asks permission, reads from the bakery bridge, and confirms a private booking in the bakery window", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await resetUpstreamLog();
  const bakery = await installPartnerBakery(page, testInfo);
  try {
    const { stdout: out } = await exec(process.execPath, ["tools/agentic-web/scripts/check_partner.mjs", `${BAKERY_ORIGIN}/site_127_0_0_1_3012`], { timeout: 15_000, encoding: "utf8" });
    expect(out).toContain(`Its bridge loads ${BAKERY_ORIGIN}/bridge/bridge-actions.js.`);
    await testInfo.attach("installed partner check", { body: out, contentType: "text/plain" });

    const bakeryContacts: string[] = [];
    page.on("request", request => {
      if (new URL(request.url()).origin === BAKERY_ORIGIN) bakeryContacts.push(request.url());
    });
    await openHarbor(page);
    const read = await askHarbor(page, "read");
    await expect(read).toContainText("127.0.0.1:3012");
    expect(bakeryContacts).toEqual([]);
    await read.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(page.locator("#ns-msgs")).toContainText(HARBOR_READ_ANSWER);
    expect(bakeryContacts).toContain(`${BAKERY_ORIGIN}/bridge/action-bridge.html`);

    const date = bookingArgs().date;
    const book = await askHarbor(page, "book", date);
    await book.getByRole("button", { name: "Allow", exact: true }).click();
    const prompt = page.locator(".ns-action-window").last();
    await expect(prompt).toContainText("127.0.0.1:3012");
    const { popup, dialog } = await openBakeryWindow(page, prompt);
    await enterBookingDetails(dialog);
    const closed = popup.waitForEvent("close");
    await dialog.getByRole("button", { name: "Request a table" }).click();
    await closed;
    await expect(page.locator("#ns-msgs")).toContainText(HARBOR_BOOK_ANSWER);
    expect(bakery.posts.map(fields => Object.fromEntries(fields))).toEqual([{ ...bookingArgs(date), party: "2", ...visitor }]);
    const bodies = await modelBodies();
    expect(bodies.some(body => toolNames(body).includes("website_request_booking"))).toBe(true);
    expectPrivateDetails(bodies);
  } finally {
    await bakery.close();
  }
});

test("Harbor can reopen a blocked bakery window and the visitor can cancel without a POST", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await resetUpstreamLog();
  const bakery = await installPartnerBakery(page, testInfo);
  try {
    let sessionStarts = 0;
    page.on("request", outgoing => {
      if (new URL(outgoing.url()).pathname === "/api/inference/session" && outgoing.method() === "POST") sessionStarts++;
    });
    await openHarbor(page);
    for (let reload = 0; reload < 7; reload++) {
      await page.reload();
      await expect(page.locator("#harbor-status")).toHaveText("Using Retrofit's free AI.");
    }
    expect(sessionStarts).toBe(1);
    const book = await askHarbor(page, "book");
    await book.getByRole("button", { name: "Allow", exact: true }).click();
    const prompt = page.locator(".ns-action-window").last();
    await expect(prompt).toContainText("127.0.0.1:3012");
    // Simulate one blocked popup, then hand the second click back to the real browser.
    await page.evaluate(() => {
      const open = window.open;
      window.open = () => { window.open = open; return null; };
    });
    await prompt.getByRole("button", { name: /^Open / }).click();
    await expect(prompt).toContainText("Your browser blocked the window.");
    expect(bakery.posts).toEqual([]);
    const { dialog } = await openBakeryWindow(page, prompt);
    await enterBookingDetails(dialog);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.locator("#ns-msgs")).toContainText(HARBOR_CANCEL_ANSWER);
    expect(bakery.posts).toEqual([]);
    expectPrivateDetails(await modelBodies());
  } finally {
    await bakery.close();
  }
});

for (const interruption of ["closed popup", "lost reply"] as const) {
  test(`Harbor never replays a booking after a ${interruption}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await resetUpstreamLog();
    const bakery = await installPartnerBakery(page, testInfo);
    try {
      await openHarbor(page);
      const book = await askHarbor(page, "book");
      await book.getByRole("button", { name: "Allow", exact: true }).click();
      const { popup, dialog } = await openBakeryWindow(page, page.locator(".ns-action-window").last());
      await expect(dialog).toContainText(/No reply\? Check with 127\.0\.0\.1:3012 before retrying\./);
      await enterBookingDetails(dialog);
      if (interruption === "closed popup") {
        await popup.close();
      } else {
        await popup.route(BAKERY_POST, async route => {
          expect((await route.fetch()).ok()).toBe(true);
          await route.abort();
        });
        await dialog.getByRole("button", { name: "Request a table" }).click();
      }
      await expect(page.locator("#ns-msgs")).toContainText("Harbor could not complete the request.");
      const bodies = await modelBodies();
      const outcome = bodies.map(lastToolResult).find(result => result?.includes("#request_booking"));
      // The window can report cancellation before the bridge detects that it closed.
      if (interruption === "closed popup") {
        expect(outcome).toMatch(/"ok":false,"reason":"The confirmation window closed before sending|"status":"unknown".*bridge closed/);
      } else {
        expect(outcome).toMatch(/"status":"unknown".*Check the site/);
      }
      expect(bakery.posts).toHaveLength(interruption === "closed popup" ? 0 : 1);
      await expect(page.locator(".ns-action-window")).toHaveCount(1);
      expectPrivateDetails(bodies);
    } finally {
      await bakery.close();
    }
  });
}
