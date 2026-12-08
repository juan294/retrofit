import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Locator, Page, TestInfo } from "@playwright/test";
import { PEER_FIXTURE_ORIGIN as HARBOR_ORIGIN } from "@/lib/peer/host";
import { expect } from "../fixtures/csp";
import { BAKERY_ORIGIN, analyzeBakery, bookingArgs, downloadBakeryBundle, serveDemoBakery } from "./demo-bakery";
import { enableFixtureActionIds } from "./fixture-crypto";
import { lastToolResult, toolNames, type ChatBody, type Script } from "./mock-router";

export { HARBOR_ORIGIN };
const BAKERY_LINK = "site_127_0_0_1_3012";
const READ_PROMPT = "Ask the bakery what time it opens on Sunday.";
const BOOK_PROMPT = "Ask the bakery to book a table for two on ";
const PEER_READ = "Find the bakery's weekend hours.";
const PEER_BOOK = "Arrange a table at the bakery on ";
export const HARBOR_READ_ANSWER = "The bakery opens on Sunday from 09:00 to 16:00.";
export const HARBOR_BOOK_ANSWER = "The bakery received your booking request.";
export const HARBOR_CANCEL_ANSWER = "The visitor cancelled. Nothing was booked.";

export async function allowHarborPartner(installed: string) {
  await writeFile(path.join(installed, "bridge/partners.json"), JSON.stringify({ bookingPartners: [HARBOR_ORIGIN] }) + "\n");
}

export async function installPartnerBakery(page: Page, testInfo: TestInfo) {
  const original = await serveDemoBakery();
  const bundle = await (async () => {
    try {
      await analyzeBakery(page);
      return await downloadBakeryBundle(page, testInfo);
    } finally {
      await original.close();
    }
  })();

  try {
    await allowHarborPartner(bundle.installed);
    const bakery = await serveDemoBakery({ installed: bundle.installed });
    return { posts: bakery.posts, async close() {
      try { await bakery.close(); } finally { await bundle.clean(); }
    } };
  } catch (error) {
    await bundle.clean();
    throw error;
  }
}

export async function openHarbor(page: Page) {
  await enableFixtureActionIds(page, HARBOR_ORIGIN);
  await page.goto(HARBOR_ORIGIN + "/");
  await expect(page.locator("#harbor-status")).toHaveText("Using Retrofit's free AI.");
  await expect(page.locator("#ns-input")).toBeEnabled();
}

export async function askHarbor(page: Page, task: "read" | "book", date = bookingArgs().date) {
  const input = page.locator("#ns-input");
  await input.fill(task === "read" ? READ_PROMPT : BOOK_PROMPT + date);
  await input.press("Enter");
  return page.locator(".ns-consent:not(.ns-action-window)").last();
}

export async function openBakeryWindow(page: Page, prompt: Locator) {
  const opening = page.waitForEvent("popup");
  await prompt.getByRole("button", { name: /^Open / }).click();
  const popup = await opening;
  await expect(popup).toHaveURL(`${BAKERY_ORIGIN}/bridge/action-bridge.html`);
  const dialog = popup.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toHaveText("Review your booking request");
  await expect(dialog).toContainText(new URL(HARBOR_ORIGIN).host);
  for (const name of ["Cancel", "Request a table"]) {
    const button = dialog.getByRole("button", { name, exact: true });
    await expect.poll(() => button.evaluate(element => {
      const { x, width, bottom } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(x + width / 2, bottom - 2));
    }), { message: `${name} is reachable when the bakery popup opens` }).toBe(true);
  }
  return { popup, dialog };
}

const userText = (body: ChatBody) => body.messages.findLast(message => message.role === "user")?.content;
const dated = (prompt: string, prefix: string) => prompt.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}$/.test(prompt.slice(prefix.length));
export const isPartnerBakeryTurn = (body: ChatBody) => {
  const prompt = userText(body) ?? "";
  return prompt === READ_PROMPT || prompt === PEER_READ || dated(prompt, BOOK_PROMPT) || dated(prompt, PEER_BOOK);
};

/** Mock model at every hop. An answer is possible only after the indicated tool result arrives. */
export const partnerBakeryScript: Script = body => {
  const prompt = userText(body) ?? "";
  const result = lastToolResult(body);
  const tools = toolNames(body);
  if (prompt === READ_PROMPT || dated(prompt, BOOK_PROMPT)) {
    if (result === null && tools.includes(BAKERY_LINK)) {
      return { call: [{ name: BAKERY_LINK, args: { request: prompt === READ_PROMPT ? PEER_READ : PEER_BOOK + prompt.slice(BOOK_PROMPT.length) } }] };
    }
    for (const answer of [HARBOR_READ_ANSWER, HARBOR_BOOK_ANSWER, HARBOR_CANCEL_ANSWER]) {
      if (result?.includes(answer)) return { text: answer };
    }
    return { text: `Harbor could not complete the request. ${result?.slice(0, 350) ?? "Bakery link unavailable."}` };
  }
  if (prompt === PEER_READ) {
    if (result?.includes("09:00 to 16:00")) return { text: HARBOR_READ_ANSWER };
    if (result === null && tools.includes("website_search_site_content")) {
      return { call: [{ name: "website_search_site_content", args: { query: "Sunday Saturday 09:00" } }] };
    }
  }
  if (dated(prompt, PEER_BOOK)) {
    if (result?.includes(HARBOR_CANCEL_ANSWER)) return { text: HARBOR_CANCEL_ANSWER };
    if (result?.includes('"ok":true')) return { text: HARBOR_BOOK_ANSWER };
    if (result === null && tools.includes("website_request_booking")) {
      return { call: [{ name: "website_request_booking", args: bookingArgs(prompt.slice(PEER_BOOK.length)) }] };
    }
  }
  return { text: `The bakery tool was unavailable. ${result?.slice(0, 200) ?? ""}` };
};
