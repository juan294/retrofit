import { afterEach, describe, expect, it, vi } from "vitest";
import { mockDocument, withBridgeAssets } from "./form-fixtures";
import type { FormAction } from "@/lib/generate/forms";

const owner = "https://bakery.example";
const harbor = "https://harbor.example";
const outsider = "https://outsider.example";
const privateEmail = "visitor-private@example.test";
const privateName = "Visitor Private";

const action = {
  name: "request_booking",
  description: "Request a table.",
  kind: "booking",
  pageUrl: owner + "/book",
  actionUrl: owner + "/api/book",
  method: "post",
  enctype: "application/x-www-form-urlencoded",
  inputSchema: {
    type: "object",
    properties: { party: { type: "number", description: "Party size." } },
    required: ["party"],
    additionalProperties: false,
  },
  agentFields: [{ name: "party", label: "Party size", type: "number", required: true }],
  personalFields: [
    { name: "name", label: "Name", type: "text", required: true, autocomplete: "name" },
    { name: "email", label: "Email", type: "email", required: true, autocomplete: "email" },
  ],
  hiddenFields: ["csrf"],
  signature: ["email", "name", "party"],
} satisfies FormAction;

const form = `<form action="/api/book" method="POST">
  <label>Party size <input name="party" type="number" required></label>
  <label>Name <input name="name" autocomplete="name" required></label>
  <label>Email <input name="email" type="email" autocomplete="email" required></label>
  <input name="csrf" type="hidden" value="fresh-token">
  <button type="submit">Request a table</button>
</form>`;

interface WindowContext { callerOrigin?: string; signal?: AbortSignal }
interface WindowModule {
  executeWriteWindow(
    form: FormAction,
    callerOrigins: readonly string[],
    args: unknown,
    context: WindowContext,
    options?: { ask?: (form: FormAction, args: unknown, options: { callerOrigin: string; cancelLabel: string }) => Promise<Record<string, string> | null> },
  ): Promise<unknown>;
}

const html = (body: string, status = 200) => new Response(body, {
  status, headers: { "content-type": "text/html; charset=utf-8" },
});
const answers = () => Promise.resolve({ email: privateEmail, name: privateName });

async function withWindow(assertWindow: (module: WindowModule) => Promise<void>, context = { popup: true, framed: false, origin: owner }) {
  await withBridgeAssets("write", async assetUrl => {
    mockDocument();
    const view = Object.assign(new EventTarget(), {
      opener: context.popup ? { closed: false } : null,
      top: {} as object,
    });
    if (!context.framed) view.top = view;
    vi.stubGlobal("window", view);
    vi.stubGlobal("location", new URL(context.origin));
    const module = await import(/* @vite-ignore */ assetUrl("write-window.js")) as WindowModule;
    await assertWindow(module);
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("partner write confirmation", () => {
  it.each([
    { context: { popup: true, framed: false, origin: owner }, callerOrigin: outsider, reason: /requesting origin/ },
    { context: { popup: false, framed: false, origin: owner }, callerOrigin: harbor, reason: /confirmation window/ },
    { context: { popup: true, framed: true, origin: owner }, callerOrigin: harbor, reason: /confirmation window/ },
    { context: { popup: true, framed: false, origin: outsider }, callerOrigin: harbor, reason: /site's own origin/ },
  ])("rejects an untrusted caller or window before any fetch or modal (%j)", async ({ context, callerOrigin, reason }) => {
    await withWindow(async module => {
      const fetch = vi.fn();
      const ask = vi.fn(answers);
      vi.stubGlobal("fetch", fetch);
      expect(await module.executeWriteWindow(action, [harbor], { party: 2 }, { callerOrigin }, { ask })).toEqual({
        ok: false, reason: expect.stringMatching(reason),
      });
      expect(fetch).not.toHaveBeenCalled();
      expect(ask).not.toHaveBeenCalled();
    }, context);
  });

  it("keeps an invalid argument and a changed live form out of the dialog", async () => {
    await withWindow(async module => {
      const fetch = vi.fn(async () => html(form.replace('name="party"', 'name="guests"')));
      const ask = vi.fn(answers);
      vi.stubGlobal("fetch", fetch);
      const context = { callerOrigin: harbor };
      expect(await module.executeWriteWindow(action, [harbor], { party: "2" }, context, { ask })).toEqual({
        ok: false, reason: expect.stringContaining("Check the form arguments"),
      });
      expect(fetch).not.toHaveBeenCalled();
      expect(await module.executeWriteWindow(action, [harbor], { party: 2 }, context, { ask })).toEqual({
        ok: false, reason: expect.stringContaining("This form changed"),
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(ask).not.toHaveBeenCalled();
    });
  });

  it("returns the cancellation receipt without a POST", async () => {
    await withWindow(async module => {
      const fetch = vi.fn(async (_url: URL, _init: RequestInit) => html(form));
      const ask = vi.fn(() => Promise.resolve(null));
      vi.stubGlobal("fetch", fetch);
      expect(await module.executeWriteWindow(action, [harbor], { party: 2 }, { callerOrigin: harbor }, { ask })).toEqual({
        ok: false, reason: "The visitor cancelled. Nothing was booked.",
      });
      expect(ask).toHaveBeenCalledWith(action, { party: 2 }, expect.objectContaining({ callerOrigin: harbor, cancelLabel: "Cancel" }));
      expect(fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(0);
    });
  });

  it.each([1, 2])("requires a fresh partner review after an unavailable live check %i", async check => {
    await withWindow(async module => {
      let reads = 0, posts = 0;
      vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
        if (init.method === "POST") {
          posts++;
          return html("Received");
        }
        if (++reads === check) throw new Error(privateEmail);
        return html(form);
      });
      const ask = vi.fn(answers);
      const confirm = () => module.executeWriteWindow(action, [harbor], { party: 2 }, { callerOrigin: harbor }, { ask });
      const result = await confirm();
      expect(result).toEqual({ ok: false, reason: expect.stringMatching(/could not check.*nothing was sent/i) });
      expect(JSON.stringify(result)).not.toContain(privateEmail);
      expect(ask).toHaveBeenCalledTimes(check - 1);
      expect(posts).toBe(0);
      expect(await confirm()).toMatchObject({ ok: true });
      expect(ask).toHaveBeenCalledTimes(check);
      expect(posts).toBe(1);
    });
  });

  it("does not submit after the requesting window disappears during the final check", async () => {
    await withWindow(async module => {
      let reads = 0;
      const fetch = vi.fn(async (_url: URL, _init: RequestInit) => {
        if (++reads === 2) window.opener.closed = true;
        return html(form);
      });
      vi.stubGlobal("fetch", fetch);
      expect(await module.executeWriteWindow(action, [harbor], { party: 2 }, { callerOrigin: harbor }, { ask: answers }))
        .toMatchObject({ ok: false, reason: expect.stringMatching(/closed before sending/i) });
      expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual(["GET", "GET"]);
    });
  });

  it("cancels the approval when its window is closed", async () => {
    await withWindow(async module => {
      const fetch = vi.fn(async (_url: URL, _init: RequestInit) => html(form));
      vi.stubGlobal("fetch", fetch);
      const ask = () => {
        window.dispatchEvent(new Event("pagehide"));
        return answers();
      };
      expect(await module.executeWriteWindow(action, [harbor], { party: 2 }, { callerOrigin: harbor }, { ask })).toEqual({
        ok: false, reason: "The confirmation window closed before sending.",
      });
      expect(fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(0);
    });
  });

  it("posts once on the owner origin and returns a fixed receipt without typed data or merchant text", async () => {
    await withWindow(async module => {
      const fetch = vi.fn(async (_url: URL, init: RequestInit) => init.method === "POST"
        ? html(`<main><h1>Echo ${privateName}</h1><p>Request received, reference LL-A1B2C3.</p><p>${privateEmail}</p></main>`)
        : html(form));
      vi.stubGlobal("fetch", fetch);
      const result = await module.executeWriteWindow(action, [harbor], { party: 2 }, { callerOrigin: harbor }, { ask: answers });
      const posts = fetch.mock.calls.filter(([, init]) => init.method === "POST");
      expect(posts).toHaveLength(1);
      expect(posts[0]![0].href).toBe(action.actionUrl);
      expect(posts[0]![1]).toMatchObject({ mode: "same-origin", credentials: "same-origin", redirect: "error" });
      expect(Object.fromEntries(new URLSearchParams(String(posts[0]![1].body)))).toEqual({
        party: "2", name: privateName, email: privateEmail, csrf: "fresh-token",
      });
      expect(result).toEqual({ ok: true, kind: "booking", summary: "The site received the request." });
    });
  });

  it("throws a safe unknown outcome when the POST connection fails", () => lostReceipt("disconnect"));
  it("refuses a repeat after leaving the page during a POST", () => lostReceipt("pagehide"));
  it("refuses a repeat after a failed POST response", () => lostReceipt("server failure"));

  async function lostReceipt(fault: "disconnect" | "pagehide" | "server failure") {
    await withWindow(async module => {
      const fetch = vi.fn(async (_url: URL, init: RequestInit) => {
        if (init.method !== "POST") return html(form);
        if (fault === "disconnect") throw new Error(privateEmail);
        if (fault === "pagehide") window.dispatchEvent(new Event("pagehide"));
        return html(privateEmail, fault === "server failure" ? 503 : 200);
      });
      vi.stubGlobal("fetch", fetch);
      const confirm = () => module.executeWriteWindow(action, [harbor], { party: 2 }, { callerOrigin: harbor }, { ask: answers });
      await expect(confirm()).rejects.toThrow("Submission outcome unknown. Check the site before retrying.");
      expect(await confirm()).toMatchObject({ ok: false, reason: expect.stringContaining("Check your email or the site") });
      expect(fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
    });
  }
});
