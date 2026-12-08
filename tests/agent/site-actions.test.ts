import { afterEach, describe, expect, it, vi } from "vitest";
import { load } from "cheerio";
import { ActionRegistry } from "../../tools/agentic-web/runtime/actions.js";
import { websiteToolRefusal } from "../../tools/agentic-web/runtime/runner.js";
import { registerFormActions } from "../../public/site-assets/site-actions.js";
import { reviewFormAction } from "../../public/site-assets/form-dialog.js";

const origin = "https://bakery.example";
const pageUrl = `${origin}/book`;
const actionUrl = `${origin}/api/book`;
const form = {
  name: "request_booking",
  description: "Request a table.",
  kind: "booking",
  pageUrl,
  actionUrl,
  method: "post",
  enctype: "application/x-www-form-urlencoded",
  inputSchema: { type: "object", properties: { party: { type: "number", minimum: 1 } }, required: ["party"], additionalProperties: false },
  agentFields: [{ name: "party", label: "Party size", type: "number", required: true, min: "1" }],
  personalFields: [{ name: "email", label: "Email", type: "email", required: true, autocomplete: "email" }],
  hiddenFields: ["csrf"],
  signature: ["email", "party"],
};
const live = `<form action="/api/book" method="POST">
  <label>Party size <input name="party" type="number" min="1" required></label>
  <label>Email <input name="email" type="email" autocomplete="email" required></label>
  <input name="csrf" type="hidden" value="fresh-token">
  <button type="submit">Request a table</button>
</form>`;
const args = { party: 2 };
const email = "never-forward@example.test";
const answers = () => Promise.resolve({ email });
const html = (body: string, status = 200) => new Response(body, {
  status, headers: { "content-type": "text/html; charset=utf-8" },
});

// Cheerio supplies the inert DOM query boundary in Node. Browser specs use native
// template parsing, labels, constraint validation and the dialog.
function mockDocument() {
  vi.stubGlobal("document", {
    createElement(tag: string) {
      expect(tag).toBe("template");
      return {
        innerHTML: "",
        get content() {
          const $ = load(this.innerHTML);
          type Node = ReturnType<ReturnType<typeof $.root>["contents"]>["0"];
          interface InertNode {
            nodeType: number;
            nodeValue?: string;
            localName?: string;
            textContent?: string;
            value?: string;
            checked?: boolean;
            checkValidity?: () => boolean;
            childNodes?: InertNode[];
            getAttribute?: (name: string) => string | null;
            hasAttribute?: (name: string) => boolean;
            querySelectorAll?: (selector: string) => InertNode[];
            matches?: (selector: string) => boolean;
            closest?: (selector: string) => InertNode | null;
          }
          const wrap = (node: Node): InertNode => {
            if (node.type === "text") return { nodeType: 3, nodeValue: node.data };
            if (node.type === "comment") return { nodeType: 8, childNodes: [] };
            const handle = $(node);
            const selector = (q: string) => q.replaceAll(":disabled", "[disabled]");
            let value = handle.attr("value") ?? (handle.attr("type") === "radio" ? "on" : "");
            let checked = false;
            return {
              nodeType: 1,
              localName: "name" in node ? String(node.name) : "",
              textContent: handle.text(),
              get value() { return value; },
              set value(input: string) { value = input; },
              get checked() { return checked; },
              set checked(input: boolean) { checked = input; },
              checkValidity: () => handle.attr("type") === "number" && value !== "" ? Number.isInteger(Number(value)) : true,
              getAttribute: (name: string) => handle.attr(name) ?? null,
              hasAttribute: (name: string) => handle.attr(name) !== undefined,
              querySelectorAll: (q: string) => handle.find(selector(q)).toArray().map(wrap),
              matches: (q: string) => handle.is(selector(q)),
              closest: (q: string) => {
                const found = handle.closest(selector(q)).get(0);
                return found ? wrap(found) : null;
              },
              get childNodes() {
                return handle.contents().toArray().map(wrap);
              },
            };
          };
          return {
            querySelectorAll: (q: string) => $(q).toArray().map(wrap),
          };
        },
      };
    },
  });
}

function setup(mode: "installed" | "dryRun" = "installed", onReceipt = vi.fn(), localOrigin = mode === "installed" ? origin : "https://retrofit.example", payload = args) {
  vi.stubGlobal("location", new URL(localOrigin));
  const catalog = { actions: [{ ...form }], mode, skipped: [] };
  const registry = new ActionRegistry();
  registerFormActions({ register: (definition: unknown) => registry.register({ base: localOrigin, network: "test" }, definition) }, catalog);
  const entry = [...registry.entries.values()][0]!;
  const plan = registry.prepare({ kind: "action", action: entry.ref, arguments: payload });
  const confirm = (items: unknown[]) => reviewFormAction(items, catalog, { ask: answers, onReceipt });
  const run = async () => {
    const receipts = await registry.execute(plan, confirm, "test-1");
    return receipts?.[0];
  };
  return { catalog, registry, entry, plan, run, confirm, onReceipt };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("confirmed form actions", () => {
  it("registers an irreversible local tool only when the runtime can confirm", () => {
    const { entry } = setup();
    expect(entry).toMatchObject({ name: form.name, effect: "irreversible", availability: "local-only" });
    const ctx = { manifest: { actions: { agentTools: [form.name] } }, isTop: true };
    expect(websiteToolRefusal(ctx, entry)).toContain("no confirmation dialog");
    expect(websiteToolRefusal({ ...ctx, confirmWebsiteActions: () => true }, entry)).toBe("");
  });

  it("shows a dry-run receipt and makes no merchant fetch", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { run } = setup("dryRun");
    const receipt = await run();
    expect(receipt).toMatchObject({ status: "succeeded", result: { ok: true, dryRun: true, wouldSend: ["Party size", "Email"] } });
    expect(receipt?.result).not.toHaveProperty("email");
    expect(JSON.stringify(receipt)).not.toContain(email);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a published dry run read-only even when the owner site has the same origin", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { run } = setup("dryRun", vi.fn(), origin);
    expect(await run()).toMatchObject({ status: "succeeded", result: { ok: true, dryRun: true } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("consumes approval only for the exact call and only once", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { confirm, entry } = setup("dryRun");
    const item = { action: form.name, origin: "https://retrofit.example", effect: "irreversible", arguments: args };
    expect(await confirm([item])).toBe(true);
    expect(await entry.execute({ party: 9 }, {})).toMatchObject({ ok: false });
    expect(await entry.execute(args, {})).toMatchObject({ ok: true, dryRun: true });
    expect(await entry.execute(args, {})).toMatchObject({ ok: false });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never authorizes a form whose review was closed before submission", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { catalog, entry } = setup("dryRun");
    const item = { action: form.name, origin: "https://retrofit.example", effect: "irreversible", arguments: args };
    const controller = new AbortController();
    const ask = () => {
      controller.abort();
      return answers();
    };
    expect(await reviewFormAction([item], catalog, { signal: controller.signal, ask })).toBe(false);
    expect(await entry.execute(args, {})).toMatchObject({ ok: false });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses direct execution and sends nothing after a decline", async () => {
    mockDocument();
    const fetch = vi.fn(async (_url: URL, _init: RequestInit) => html(live));
    vi.stubGlobal("fetch", fetch);
    const { entry, registry, plan, catalog } = setup();
    const result = await entry.execute(args, {});
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/confirm/i) });
    expect(fetch).not.toHaveBeenCalled();
    const receipt = await registry.execute(plan, (items: unknown[]) => reviewFormAction(items, catalog, { ask: () => Promise.resolve(null) }), "decline");
    expect(receipt).toBeNull();
    expect(fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("posts once with fresh hidden values and keeps echoed details and the reference out of the model receipt", async () => {
    mockDocument();
    const fetch = vi.fn(async (_url: URL, init: RequestInit) => init.method === "POST"
      ? html(`<main><h1>Echo: ${email}</h1><p>Request received, reference LL-A1B2C3.</p></main>`)
      : html(live));
    vi.stubGlobal("fetch", fetch);
    const { run, onReceipt } = setup();
    const receipt = await run();
    const posts = fetch.mock.calls.filter(([, init]) => init.method === "POST");
    expect(posts).toHaveLength(1);
    expect(String(posts[0]![0])).toBe(actionUrl);
    expect(posts[0]![1]).toMatchObject({ mode: "same-origin", credentials: "same-origin", redirect: "error" });
    expect(String(posts[0]![1].body)).toBe("party=2&email=never-forward%40example.test&csrf=fresh-token");
    expect(receipt).toMatchObject({ status: "succeeded", result: { ok: true, status: 200, pageUrl, businessOutcome: "unverified" } });
    expect(JSON.stringify(receipt)).not.toMatch(/never-forward|fresh-token|LL-A1B2C3/);
    expect(onReceipt).toHaveBeenCalledWith(expect.objectContaining({ reference: "LL-A1B2C3" }));
  });

  it.each([
    live.replace('name="party"', 'name="guests"'),
    live.replace('method="POST"', 'method="get"'),
    live.replace('action="/api/book"', 'action="https://another.example/collect"'),
    live.replace('type="number"', 'type="password"'),
    live.replace('type="number"', 'type="number" readonly'),
    live.replace('<button type="submit">', '<button type="submit" name="operation">'),
  ])("closes a changed form before showing the visitor inputs", async (changed) => {
    mockDocument();
    const fetch = vi.fn(async (_url: URL, _init: RequestInit) => html(changed));
    vi.stubGlobal("fetch", fetch);
    const { registry, plan, catalog } = setup();
    const ask = vi.fn(answers);
    await expect(registry.execute(plan, (items: unknown[]) => reviewFormAction(items, catalog, { ask }), "changed"))
      .rejects.toThrow("This form changed since Retrofit read the site.");
    expect(ask).not.toHaveBeenCalled();
    expect(fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
  });

  it("checks native number constraints before showing the dialog", async () => {
    mockDocument();
    const fetch = vi.fn(async (_url: URL, _init: RequestInit) => html(live));
    vi.stubGlobal("fetch", fetch);
    const { registry, plan, catalog } = setup("installed", vi.fn(), origin, { party: 1.5 });
    const ask = vi.fn(answers);
    await expect(registry.execute(plan, (items: unknown[]) => reviewFormAction(items, catalog, { ask }), "native-constraint"))
      .rejects.toThrow("The site cannot accept one of these form values.");
    expect(ask).not.toHaveBeenCalled();
    expect(fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
  });

  it.each(["", "short@example.test"])("refuses a required or too-short personal value before POST", async value => {
    mockDocument();
    const constrained = live.replace('autocomplete="email"', 'autocomplete="email" minlength="25"');
    const fetch = vi.fn(async (_url: URL, _init: RequestInit) => html(constrained));
    vi.stubGlobal("fetch", fetch);
    const { registry, plan, catalog } = setup();
    const ask = () => Promise.resolve({ email: value });
    const receipts = await registry.execute(plan, (items: unknown[]) => reviewFormAction(items, catalog, { ask }), "personal-constraint");
    expect(receipts?.[0]).toMatchObject({ status: "succeeded", result: { ok: false, reason: expect.stringContaining("The site cannot accept one of these form values.") } });
    expect(fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
  });

  it("keeps bounded merchant response text in the visitor display only", async () => {
    mockDocument();
    const fetch = vi.fn(async (_url: URL, init: RequestInit) => init.method === "POST"
      ? html(`<title>Response from the bakery</title><main><h1>Thank you</h1><p>We will answer ${email}.</p></main>`)
      : html(live));
    vi.stubGlobal("fetch", fetch);
    const { run, onReceipt } = setup();
    const result = await run();
    expect(onReceipt).toHaveBeenCalledWith(expect.objectContaining({ details: ["Response from the bakery", "Thank you", "We will answer [email removed]."] }));
    expect(JSON.stringify(result)).not.toMatch(/Response from the bakery|Thank you|never-forward/);
  });

  it("checks the live form again before posting and reports an HTTP 422 without merchant text", async () => {
    mockDocument();
    let reads = 0;
    const fetch = vi.fn(async (_url: URL, init: RequestInit) => init.method === "POST"
      ? html(`<h1>Failure mentioning ${email}</h1>`, 422)
      : html(++reads === 1 ? live.replace("fresh-token", "old-token") : live));
    vi.stubGlobal("fetch", fetch);
    const { run } = setup();
    const receipt = await run();
    expect(reads).toBe(2);
    expect(String(fetch.mock.calls.at(-1)?.[1].body)).toContain("csrf=fresh-token");
    expect(receipt).toMatchObject({ status: "succeeded", result: { ok: false, status: 422, reason: expect.stringContaining("Nothing is confirmed") } });
    expect(JSON.stringify(receipt)).not.toContain(email);
  });

  it("blocks an identical repeat after the POST aborts", async () => {
    mockDocument();
    vi.useFakeTimers();
    const fetch = vi.fn((_url: URL, init: RequestInit) => {
      if (init.method !== "POST") return Promise.resolve(html(live));
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error(email)), { once: true });
      });
    });
    vi.stubGlobal("fetch", fetch);
    const { run } = setup();
    const pending = run();
    await vi.runAllTimersAsync();
    const receipt = await pending;
    expect(receipt).toMatchObject({ status: "unknown", error: expect.stringMatching(/unknown/i) });
    expect(JSON.stringify(receipt)).not.toContain(email);
    await expect(run()).rejects.toThrow("Your last request may have gone through.");
    expect(fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
  });

  it("refuses to review a combined call containing a form action", async () => {
    const { confirm } = setup("dryRun");
    const item = { action: form.name, origin: "https://retrofit.example", effect: "irreversible", arguments: args };
    await expect(confirm([item, { ...item, action: "search_site_content" }])).rejects.toThrow(/one form/i);
  });
});
