import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import type { IncomingMessage, Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Locator, Page, TestInfo } from "@playwright/test";
import { createBakeryServer } from "../../tools/demo/bakery-server.mjs";
import { expect } from "../fixtures/csp";
import { lastToolResult, toolNames, type ChatBody, type Script } from "./mock-router";

export const BAKERY_ORIGIN = "http://127.0.0.1:3012";
export const BAKERY_POST = BAKERY_ORIGIN + "/api/book";
export const visitor = { name: "Rosa Demo", email: "rosa-demo@example.test", phone: "+1 555 010 3012" };
export function bookingArgs(date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)) {
  return { date, time: "12:30", party: 2, seating: "inside" };
}

export const bookingScript: Script = (body) => {
  const result = lastToolResult(body);
  if (result !== null) {
    if (result.includes('"dryRun":true')) return { text: "Preview only. Nothing was sent." };
    if (result.includes('"status":"cancelled"')) return { text: "You declined. Nothing was sent." };
    if (result.includes('"status":"unknown"')) return { text: "The request may have gone through. Check the site before repeating it." };
    if (result.includes("may have gone through")) return { text: "Check your email or the site before you try again." };
    if (result.includes("form changed")) return { text: "This form changed. Use the bakery page." };
    if (result.includes('"status":422')) return { text: "The site answered 422. Nothing is confirmed." };
    if (result.includes('"ok":true')) return { text: "The bakery received your request." };
    return { text: "The request was refused." };
  }
  const date = body.messages.findLast(message => message.role === "user")?.content?.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if (date && toolNames(body).includes("website_request_booking")) {
    return { call: [{ name: "website_request_booking", args: bookingArgs(date) }] };
  }
  return { text: "The bakery booking action was unavailable." };
};

export async function serveDemoBakery(options: Parameters<typeof createBakeryServer>[0] = {}): Promise<{
  server: Server;
  posts: URLSearchParams[];
  close(): Promise<void>;
}> {
  const posts: URLSearchParams[] = [];
  const server = await createBakeryServer(options);
  server.on("request", (request: IncomingMessage) => {
    if (request.method !== "POST" || request.url !== "/api/book") return;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => posts.push(new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
  });
  const ready = once(server, "listening");
  server.listen(3012, "127.0.0.1");
  await ready;
  return { server, posts, async close() {
    await new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
  } };
}

export async function analyzeBakery(page: Page) {
  await page.goto("/");
  await page.getByLabel("Your website address").fill(BAKERY_ORIGIN);
  await page.getByRole("button", { name: "Score my site" }).click();
  await expect(page).toHaveURL(/\/r\/[0-9a-f]{32}$/);
  await expect(page.getByTestId("score-total")).toBeVisible({ timeout: 30_000 });
}

export async function downloadBakeryBundle(page: Page, testInfo: TestInfo) {
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download the files" }).click();
  const file = await download;
  const name = file.suggestedFilename();
  const zip = testInfo.outputPath(name);
  await file.saveAs(zip);
  const root = await mkdtemp(path.join(tmpdir(), "retrofit-demo-bakery-"));
  const clean = () => rm(root, { force: true, recursive: true });
  try {
    execFileSync("python3", ["-I", "-m", "zipfile", "-e", zip, root]);
    return { installed: path.join(root, name.slice(0, -4), "site"), clean };
  } catch (error) {
    await clean();
    throw error;
  }
}

export async function askForBooking(page: Page, date = bookingArgs().date) {
  const input = page.locator("#ns-input");
  await expect(input).toBeEnabled();
  await input.fill(`Request a table for two inside on ${date} at 12:30.`);
  await input.press("Enter");
}

export async function enterBookingDetails(dialog: Locator) {
  await dialog.getByLabel(/^Name/i).fill(visitor.name);
  await dialog.getByLabel(/^Email/i).fill(visitor.email);
  await dialog.getByLabel(/^Phone/i).fill(visitor.phone);
}

export function expectPrivateDetails(bodies: ChatBody[]) {
  expect(bodies.some(body => lastToolResult(body) !== null)).toBe(true);
  const modelPayloads = JSON.stringify(bodies);
  for (const value of Object.values(visitor)) {
    const formEncoded = new URLSearchParams({ value }).toString().slice("value=".length);
    for (const privateValue of new Set([value, encodeURIComponent(value), formEncoded])) {
      expect(modelPayloads).not.toContain(privateValue);
    }
  }
  const phoneDigits = visitor.phone.replace(/\D/g, "");
  expect(modelPayloads).not.toMatch(new RegExp([...phoneDigits].join("[ .()+-]*")));
}
