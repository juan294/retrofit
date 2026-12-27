import { afterEach, describe, expect, it, vi } from "vitest";
import { mockDocument } from "./form-fixtures";
import { ActionRegistry } from "../../tools/agentic-web/runtime/actions.js";
import { websiteToolRefusal } from "../../tools/agentic-web/runtime/runner.js";
import { registerFormActions } from "../../public/site-assets/site-actions.js";
import { reviewFormAction } from "../../public/site-assets/form-dialog.js";
import { submitConfirmedForm } from "../../public/site-assets/form-submit.js";
import { extractPage } from "@/lib/fetch/extract";
import { formActions, type FormAction } from "@/lib/generate/forms";

const origin = "https://bakery.example";
const pageUrl = `${origin}/book`;
const actionUrl = `${origin}/api/book`;
const form: FormAction = {
  name: "request_booking",
  description: "Request a table.",
  kind: "booking",
  pageUrl,
  actionUrl,
  method: "post",
  enctype: "application/x-www-form-urlencoded",
  inputSchema: { type: "object", properties: { party: { type: "number", minimum: 1, description: "Party size." } }, required: ["party"], additionalProperties: false },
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

function setup(mode: "installed" | "dryRun" = "installed", onReceipt = vi.fn(), localOrigin = mode === "installed" ? origin : "https://retrofit.example", payload = args, action = form) {
  vi.stubGlobal("location", new URL(localOrigin));
  const catalog = { actions: [{ ...action }], mode, skipped: [] };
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

  it("sends one POST when same-page forms have identical controls, rules and hidden values", async () => {
    mockDocument();
    const fetch = vi.fn(async (_url: URL, init: RequestInit) => init.method === "POST" ? html("<p>Received.</p>") : html(live + live));
    vi.stubGlobal("fetch", fetch);
    const { run } = setup();
    expect(await run()).toMatchObject({ status: "succeeded", result: { ok: true, status: 200 } });
    expect(fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
  });

  it.each([
    ["hidden value", live.replace("fresh-token", "other-token")],
    ["number step", live.replace('min="1"', 'min="1" step="0.5"')],
    ["email pattern", live.replace('autocomplete="email"', 'autocomplete="email" pattern=".+@example.test"')],
    ["numeric default", live.replace('type="number"', 'type="number" value="0.5"')],
  ])("refuses ambiguous live duplicates when the %s differs", async (_reason, second) => {
    mockDocument();
    const fetch = vi.fn(async (_url: URL, _init: RequestInit) => html(live + second));
    vi.stubGlobal("fetch", fetch);
    const { registry, plan, catalog } = setup();
    const ask = vi.fn(answers);
    await expect(registry.execute(plan, (items: unknown[]) => reviewFormAction(items, catalog, { ask }), "ambiguous"))
      .rejects.toThrow("This form changed since Retrofit read the site.");
    expect(ask).not.toHaveBeenCalled();
    expect(fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
  });

  it("selects the same-page form whose native rules match the captured action", async () => {
    mockDocument();
    const original = live.replace('min="1"', 'min="1" step="1"');
    const alternative = live.replace('min="1"', 'min="1" step="0.5"').replace("fresh-token", "selected-token");
    const document = original + alternative;
    const extracted = extractPage({ url: pageUrl, html: document, headers: {} });
    const { actions } = formActions({
      source: origin, host: "bakery.example", fetchedAt: "2026-12-08T00:00:00Z", pages: [extracted], records: {},
    });
    const selected = actions[1]!;
    const fetch = vi.fn(async (_url: URL, init: RequestInit) => init.method === "POST" ? html("<p>Received.</p>") : html(document));
    vi.stubGlobal("fetch", fetch);
    const { run } = setup("installed", vi.fn(), origin, args, selected);
    expect(await run()).toMatchObject({ status: "succeeded", result: { ok: true, status: 200 } });
    expect(String(fetch.mock.calls.at(-1)?.[1].body)).toBe("party=2&email=never-forward%40example.test&csrf=selected-token");
  });

  it("preserves multipart form data and lets the browser choose the boundary", async () => {
    mockDocument();
    const multipart = live.replace('method="POST"', 'method="POST" enctype="multipart/form-data"');
    const fetch = vi.fn(async (_url: URL, init: RequestInit) => init.method === "POST" ? html("<p>Received.</p>") : html(multipart));
    vi.stubGlobal("fetch", fetch);
    const { run } = setup("installed", vi.fn(), origin, args, { ...form, enctype: "multipart/form-data" });
    expect(await run()).toMatchObject({ status: "succeeded", result: { ok: true, status: 200 } });
    const posts = fetch.mock.calls.filter(([, init]) => init.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0]![1].body).toBeInstanceOf(FormData);
    expect(Object.fromEntries(posts[0]![1].body as FormData)).toEqual({ party: "2", email, csrf: "fresh-token" });
    expect(new Headers(posts[0]![1].headers).has("content-type")).toBe(false);
  });

  it("explains an installed origin mismatch without fetching another origin", async () => {
    vi.stubGlobal("location", new URL("https://www.bakery.example"));
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const reason = `This form can be submitted only on the site's own origin. Use the page: ${pageUrl}`;
    await expect(submitConfirmedForm(form, args, { email })).resolves.toEqual({ ok: false, reason, pageUrl });
    const ask = vi.fn(answers);
    const item = { action: form.name, origin: location.origin, effect: "irreversible", arguments: args };
    await expect(reviewFormAction([item], { mode: "installed", actions: [form] }, { ask })).rejects.toThrow(reason);
    expect(ask).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["field name", live.replace('name="party"', 'name="guests"')],
    ["method", live.replace('method="POST"', 'method="get"')],
    ["action origin", live.replace('action="/api/book"', 'action="https://another.example/collect"')],
    ["input type", live.replace('type="number"', 'type="password"')],
    ["read-only rule", live.replace('type="number"', 'type="number" readonly')],
    ["submit button name", live.replace('<button type="submit">', '<button type="submit" name="operation">')],
  ])("closes a form before showing the visitor inputs when the %s changes", async (_reason, changed) => {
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

  it.each([
    { check: 1, fault: "lost reply", response: () => { throw new Error(email); } },
    { check: 1, fault: "server failure", response: () => html(live, 503) },
    { check: 1, fault: "partial page", response: () => html(live, 206) },
    { check: 2, fault: "wrong content type", response: () => new Response(live) },
    { check: 2, fault: "empty page", response: () => html("") },
    { check: 2, fault: "oversized page", response: () => html(live + " ".repeat(1024 * 1024)) },
  ])("reports an unavailable form at check $check, then requires a fresh review ($fault)", async ({ check, response }) => {
    mockDocument();
    let reads = 0, posts = 0;
    vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
      if (init.method === "POST") {
        posts++;
        return html("Received");
      }
      return ++reads === check ? response() : html(live);
    });
    const { entry, run } = setup();
    if (check === 1) await expect(run()).rejects.toThrow(/could not check.*nothing was sent/i);
    else expect(await run()).toMatchObject({ result: { ok: false, reason: expect.stringMatching(/could not check.*nothing was sent/i) } });
    expect(await entry.execute(args, {})).toMatchObject({ ok: false, reason: expect.stringMatching(/confirm/i) });
    expect(posts).toBe(0);
    expect(await run()).toMatchObject({ result: { ok: true, businessOutcome: "unverified" } });
    expect(reads).toBe(check + 2);
    expect(posts).toBe(1);
  });

  it.each([1, 2])("ends live check %i after its own five seconds, including a stalled body", async check => {
    mockDocument();
    vi.useFakeTimers();
    let reads = 0, posts = 0;
    let stalled: AbortSignal | undefined;
    vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
      if (init.method === "POST") {
        posts++;
        return html("Received");
      }
      if (++reads !== check) {
        await new Promise(resolve => setTimeout(resolve, 4_000));
        return html(live);
      }
      stalled = init.signal!;
      return new Response(new ReadableStream(), { headers: { "content-type": "text/html" } });
    });
    const { run } = setup();
    const results: string[] = [];
    void run().then(receipt => results.push(JSON.stringify(receipt)), (error: Error) => results.push(error.message));
    await vi.advanceTimersByTimeAsync(check === 1 ? 4_999 : 8_999);
    expect(stalled?.aborted).toBe(false);
    expect(results).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(stalled?.aborted).toBe(true);
    expect(results).toEqual([expect.stringMatching(/could not check.*nothing was sent/i)]);
    expect(posts).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports a proven change after review without sending anything", async () => {
    mockDocument();
    const fetch = vi.fn(async (_url: URL, _init: RequestInit) => html(live.replace("party", "guests")));
    fetch.mockResolvedValueOnce(html(live));
    vi.stubGlobal("fetch", fetch);
    expect(await setup().run()).toMatchObject({ result: { ok: false, reason: expect.stringContaining("This form changed") } });
    expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual(["GET", "GET"]);
  });

  it.each([
    ["missing required", ""],
    ["too-short", "short@example.test"],
  ])("refuses a %s personal value before POST", async (_reason, value) => {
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

  it.each(["lost reply", "server failure", "stalled receipt"])("requires a destination check after a POST with a %s", async fault => {
    mockDocument();
    vi.useFakeTimers();
    const fetch = vi.fn(async (_url: URL, init: RequestInit) => {
      if (init.method !== "POST") return html(live);
      if (fault === "lost reply") throw new Error(email);
      if (fault === "server failure") return html(email, 503);
      return new Response(new ReadableStream(), { headers: { "content-type": "text/html" } });
    });
    vi.stubGlobal("fetch", fetch);
    const { run, onReceipt } = setup();
    const results: unknown[] = [];
    void run().then(receipt => results.push(receipt));
    await vi.advanceTimersByTimeAsync(8_000);
    expect(results).toMatchObject([{ status: "unknown", error: expect.stringContaining("Check the site") }]);
    expect(JSON.stringify(results)).not.toContain(email);
    expect(onReceipt).not.toHaveBeenCalled();
    await expect(run()).rejects.toThrow("Check your email or the site");
    expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual(["GET", "GET", "POST"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refuses to review a combined call containing a form action", async () => {
    const { confirm } = setup("dryRun");
    const item = { action: form.name, origin: "https://retrofit.example", effect: "irreversible", arguments: args };
    await expect(confirm([item, { ...item, action: "search_site_content" }])).rejects.toThrow(/one form/i);
  });
});
