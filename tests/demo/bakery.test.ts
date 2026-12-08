import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { book } from "../../demo-sites/bakery/lib/book.mjs";
import { contact } from "../../demo-sites/bakery/lib/contact.mjs";
import { createBakeryServer } from "../../tools/demo/bakery-server.mjs";
import { loadConfig } from "@/lib/config";
import { createFetchContext } from "@/lib/fetch/context";
import { classifyForm } from "@/lib/forms/classify";
import { crawlSite } from "@/lib/fetch/crawl";
import { scoreSnapshot } from "@/lib/score/score";
import { createMemoryStore } from "@/lib/store/memory";
import { FAST_TOLERANCE_MS } from "../helpers/server-deps";
import { demoBakery as expected } from "../fixtures/expected-scores.json";

const today = new Date("2026-12-08T12:00:00Z");
const booking = {
  date: "2026-12-08", time: "12:30", party: "2", seating: "inside",
  name: "Synthetic Visitor", email: "visitor@example.test",
};

function submit(fields: Record<string, string>, endpoint = "book") {
  return new Request("http://bakery.example/api/" + endpoint, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
}

describe("bakery forms", () => {
  it("accepts independent requests for the same table and leaves visitor details out of the receipt", async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await book(submit(booking), today);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const html = await response.text();
      expect(html).toMatch(/Request received, reference LL-[A-F0-9]{6}/);
      expect(html).toContain("Demo site: no booking is made and nothing is stored.");
      expect(html).not.toContain(booking.name);
      expect(html).not.toContain(booking.email);
    }
  });

  it.each([
    [{ date: "2026-12-07" }, "Choose today or a later date."],
    [{ date: "2027-02-31" }, "Enter a valid date."],
    [{ party: "0" }, "Enter a party size from 1 to 12."],
    [{ party: "13" }, "Enter a party size from 1 to 12."],
    [{ party: "1.5" }, "Enter a party size from 1 to 12."],
    [{ time: "02:00" }, "Choose a time from the booking form."],
    [{ seating: "roof" }, "Choose inside or outside seating."],
    [{ name: "" }, "Enter your name."],
    [{ email: "invalid" }, "Enter a valid email address."],
  ] as const)("refuses %j with a readable error", async (fields, message) => {
    const response = await book(submit({ ...booking, ...fields }), today);
    expect(response.status).toBe(422);
    expect(await response.text()).toContain(message);
  });

  it("accepts contact and newsletter requests and checks their required fields", async () => {
    const submissions: { endpoint: string; fields: Record<string, string> }[] = [
      { endpoint: "contact", fields: { name: "Synthetic Visitor", email: "visitor@example.test", message: "We are running late." } },
      { endpoint: "contact?form=newsletter", fields: { email: "newsletter@example.test" } },
    ];
    for (const { endpoint, fields } of submissions) {
      const response = await contact(submit(fields, endpoint));
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toMatch(/Request received, reference LL-[A-F0-9]{6}/);
      expect(html).not.toContain(fields.email);
    }
    const empty = await contact(submit({ name: "Synthetic Visitor", email: "visitor@example.test", message: "" }, "contact"));
    expect(empty.status).toBe(422);
    expect(await empty.text()).toContain("Enter a message.");
    expect((await contact(submit({ email: "invalid" }, "contact"))).status).toBe(422);
  });
});

// Each test owns its ephemeral loopback listener. It closes the exact Server it opened.
async function withBakery<T>(run: (origin: string) => Promise<T>, installed?: string): Promise<T> {
  const server = await createBakeryServer({ installed });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing bakery fixture address");
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
}

it("scores the bakery before installation and classifies its real forms", async () => {
  await withBakery(async (origin) => {
    const config = loadConfig({ SESSION_SECRET: "x".repeat(32), RETROFIT_TEST_FIXTURES: "1" });
    const fetch = createFetchContext({ config, store: createMemoryStore(), minIntervalMs: 1, lateStartToleranceMs: FAST_TOLERANCE_MS });
    const snapshot = await crawlSite(origin, { config, fetch, clock: Date.now });
    if (!snapshot) throw new Error("Bakery was not crawled");
    expect(snapshot.pages.map((page) => new URL(page.url).pathname).sort()).toEqual(["/", "/menu"]);
    const actions = snapshot.pages.flatMap(({ forms }) => forms.map((form) => classifyForm(form, origin)));
    expect(actions.map(({ eligible, kind, agentFields, personalFields }) => ({
      eligible, kind,
      agentFields: agentFields.map(({ name }) => name),
      personalFields: personalFields.map(({ name }) => name),
    }))).toEqual([
      { eligible: true, kind: "booking", agentFields: ["date", "time", "party", "seating", "note"], personalFields: ["name", "email", "phone"] },
      { eligible: true, kind: "contact", agentFields: ["message"], personalFields: ["name", "email"] },
      { eligible: true, kind: "signup", agentFields: [], personalFields: ["email"] },
    ]);
    const report = scoreSnapshot(snapshot);
    expect(report).toMatchObject({ score: expected.http, checked: expected.checked, passed: expected.passed });
    expect(Object.fromEntries(report.checks.map(({ id, result }) => [id, result]))).toEqual(expected.checks);
    const overHttps = (url: string) => url.replace(origin, "https://bakery.example");
    const https = scoreSnapshot({
      ...snapshot,
      finalUrl: overHttps(snapshot.finalUrl),
      pages: snapshot.pages.map((page) => ({ ...page, url: overHttps(page.url) })),
    });
    expect(https).toMatchObject({ score: expected.https, checked: expected.checked, passed: expected.passed + 1 });
  });
});

it("serves the installed bundle above the bakery files and applies its exact header rules", async () => {
  const dir = await mkdtemp(join(tmpdir(), "retrofit-bakery-install-"));
  const installed = join(dir, "site");
  try {
    await mkdir(join(installed, "assistant"), { recursive: true });
    await mkdir(join(dir, "hosting"));
    await writeFile(join(installed, "agent-manifest.json"), "{}");
    await writeFile(join(installed, "assistant/index.html"), "<h1>Assistant</h1>");
    await writeFile(join(dir, "hosting/vercel-headers.json"), JSON.stringify({
      headers: [{ source: "/agent-manifest.json", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] }],
    }));
    await withBakery(async (origin) => {
      const home = await fetch(origin);
      expect(await home.text()).toContain("Larch &amp; Loaf");
      expect(home.headers.get("access-control-allow-origin")).toBeNull();
      const manifest = await fetch(origin + "/agent-manifest.json");
      expect(manifest.headers.get("access-control-allow-origin")).toBe("*");
      expect(await manifest.json()).toEqual({});
      expect(await (await fetch(origin + "/assistant/")).text()).toContain("Assistant");
      const form = await fetch(origin + "/api/newsletter", { method: "POST", body: new URLSearchParams({ email: "visitor@example.test" }) });
      expect(form.status).toBe(200);
      expect(await form.text()).toContain("Request received");
    }, installed);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
