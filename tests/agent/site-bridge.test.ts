import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionRegistry } from "../../tools/agentic-web/runtime/actions.js";
import { websiteToolRefusal } from "../../tools/agentic-web/runtime/runner.js";
import { withBridgeAssets } from "./form-fixtures";

const owner = "https://bakery.example";
const harbor = "https://harbor.example";
const outsider = "https://outsider.example";

const inputSchema = { type: "object", properties: { party: { type: "number" } }, required: ["party"], additionalProperties: false };
const booking = { name: "request_booking", kind: "booking", description: "Request a table.", inputSchema };
const order = { ...booking, name: "place_order", kind: "order" };
const contact = { ...booking, name: "send_message", kind: "contact" };
const signup = { ...booking, name: "sign_up", kind: "signup" };
const snapshot = {
  source: owner,
  fetchedAt: "2026-12-08T00:00:00Z",
  pages: [{ url: owner + "/menu", title: "Menu", text: "Our rosemary focaccia is available at lunch." }],
  records: { menu_items: [{ id: "focaccia", name: "Focaccia", type: "MenuItem", url: owner + "/menu" }] },
};

async function registerBridge(
  mode: "installed" | "dryRun",
  partners: unknown,
  assertEntries: (registry: InstanceType<typeof ActionRegistry>, fetch: ReturnType<typeof mockBridgeFetch>) => Promise<void>,
  abortInventory = false,
  ownerOrigin = owner,
) {
  await withBridgeAssets(mode === "installed" ? "write" : "read", async assetUrl => {
    const fetch = mockBridgeFetch(mode, partners, abortInventory);
    vi.stubGlobal("location", new URL(ownerOrigin));
    vi.stubGlobal("fetch", fetch);
    const module = await import(/* @vite-ignore */ assetUrl("bridge-actions.js")) as {
      registerActions: (actions: { register: (definition: object) => string }) => Promise<void>;
    };
    const registry = new ActionRegistry();
    const scope = { base: owner + "/bridge", network: "site_bakery" };
    await module.registerActions({ register: definition => registry.register(scope, definition) });
    await assertEntries(registry, fetch);
  });
}

function mockBridgeFetch(mode: "installed" | "dryRun", partners: unknown, abortInventory: boolean) {
  return vi.fn(async (url: URL, init?: RequestInit) => {
    if (url.pathname.endsWith("/site-content.json")) return Response.json(snapshot);
    if (url.pathname.endsWith("/site-forms.json")) {
      if (abortInventory && init?.signal) throw new DOMException("The read timed out.", "TimeoutError");
      return Response.json({ mode, actions: [booking, order, contact, signup], skipped: [] });
    }
    if (url.pathname.endsWith("/partners.json")) return partners === undefined ? new Response("", { status: 404 }) : Response.json(partners);
    throw new Error("Unplanned fixture request");
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("generated site bridges", () => {
  it("serves both public reads from the publication without requesting the install-only config", async () => {
    await registerBridge("dryRun", { bookingPartners: [harbor] }, async (registry, fetch) => {
      const entries = [...registry.entries.values()];
      expect(entries.map(entry => [entry.name, entry.effect, entry.availability, entry.callerOrigins])).toEqual([
        ["search_site_content", "read", "bridge", ["*"]],
        ["get_site_records", "read", "bridge", ["*"]],
      ]);
      expect(fetch.mock.calls.map(([url]) => url.pathname.split("/").pop())).not.toContain("partners.json");
      expect(await entries[0]!.execute({ query: "focaccia" }, {})).toMatchObject({
        source: owner, results: [{ url: owner + "/menu", excerpt: expect.stringContaining("rosemary focaccia") }],
      });
      expect(await entries[1]!.execute({ collection: "menu_items" }, {})).toMatchObject({
        collection: "menu_items", records: [{ id: "focaccia", name: "Focaccia" }],
      });
    });
  });

  it("keeps the public reads when the bounded form inventory request aborts", async () => {
    await registerBridge("installed", { bookingPartners: [harbor] }, async (registry, fetch) => {
      const inventory = fetch.mock.calls.find(([url]) => url.pathname.endsWith("/site-forms.json"));
      expect(inventory?.[1]?.signal).toBeInstanceOf(AbortSignal);
      expect([...registry.entries.values()].map(entry => entry.name)).toEqual(["search_site_content", "get_site_records"]);
      expect(fetch.mock.calls.map(([url]) => url.pathname.split("/").pop())).not.toContain("partners.json");
    }, true);
  });

  it.each([
    { bookingPartners: [] },
    undefined,
    { bookingPartners: [harbor, "*"] },
    { bookingPartners: ["https://*.harbor.example"] },
    { bookingPartners: [harbor + "/path"] },
    { bookingPartners: [harbor + "/"] },
    { bookingPartners: ["https://secrets@harbor.example"] },
    { bookingPartners: ["data:text/plain,wrong"] },
    { bookingPartners: ["http://harbor.example"] },
    { bookingPartners: ["http://127.0.0.1:3010"] },
    { bookingPartners: ["http://demo-harbor.fixture.test:3010"] },
  ])("retains reads without writes when the owner list is empty, missing or malformed (%j)", async partners => {
    await registerBridge("installed", partners, async registry => {
      expect([...registry.entries.values()].map(entry => entry.name)).toEqual(["search_site_content", "get_site_records"]);
    });
  });

  it("accepts the exact named Harbor fixture only from the loopback bakery fixture", async () => {
    const fixture = "http://demo-harbor.fixture.test:3010";
    await registerBridge("installed", { bookingPartners: [fixture] }, async registry => {
      expect([...registry.entries.values()].find(entry => entry.name === "request_booking")?.callerOrigins).toEqual([fixture]);
    }, false, "http://127.0.0.1:3012");
  });

  it("offers only booking, order and contact to an exact allow-listed origin", async () => {
    await registerBridge("installed", { bookingPartners: [harbor, harbor] }, async registry => {
      const entries = [...registry.entries.values()];
      const writes = entries.filter(entry => entry.effect === "irreversible");
      expect(writes.map(entry => entry.name)).toEqual(["request_booking", "place_order", "send_message"]);
      for (const write of writes) {
        expect(write).toMatchObject({ availability: "bridge", callerOrigins: [harbor], confirmsInWindow: true, inputSchema });
      }
      const manifest = { actions: { agentTools: ["request_booking"] } };
      const bookingEntry = writes.find(entry => entry.name === "request_booking")!;
      expect(websiteToolRefusal({ isTop: false, manifest }, bookingEntry)).toBe("");
      expect(await bookingEntry.execute({ party: 2 }, { callerOrigin: outsider })).toEqual({
        ok: false, reason: "This site did not allow the requesting origin to submit forms.",
      });
    });
  });
});
