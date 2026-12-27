import { afterEach, describe, expect, it, vi } from "vitest";
import { generateNetwork } from "@/lib/generate/network";
import { handleChat } from "@/lib/inference/proxy";
import { handleSession } from "@/lib/inference/session";
import type { ChatRequest } from "@/lib/inference/schema";
import { ActionRegistry } from "../../tools/agentic-web/runtime/actions.js";
import { LlmClient } from "../../tools/agentic-web/runtime/llm.js";
import { dispatchToolCall, runAgentManual } from "../../tools/agentic-web/runtime/runner.js";
import { TraceBus } from "../../tools/agentic-web/runtime/trace.js";
import { snapshotOf } from "../helpers/agent-snapshot";
import { cookieFrom, fakeClock, postRequest, PUBLIC_ORIGIN, testDeps } from "../helpers/server-deps";
import { withBridgeAssets } from "./form-fixtures";

const source = "https://shop.example.com/";
const fetchedAt = "2026-12-26T14:00:00Z";
const collection = "products";
const name = "website_get_site_records";
const products = (count: number, description = "Blue") => Array.from({ length: count }, (_, i) => ({
  id: "shirt-" + (i + 1), type: "Product", url: source + "shirts", name: "Shirt", description, sizes: ["S", "M"],
}));
const result = (records: ReturnType<typeof products>, truncated = false) => ({ source, fetchedAt, collection, records, truncated });
const views = ["preview", "published", "installed", "published bridge", "installed bridge"] as const;
type View = typeof views[number];

// Each fresh module URL gets the generated network and the real action registration path.
async function open(items: ReturnType<typeof products>, view: View = "preview", fault = {}) {
  const bridge = view.endsWith("bridge");
  const installed = view.startsWith("installed");
  const snapshot = { ...snapshotOf("shop.example.com", fetchedAt), records: { products: items, services: [] } };
  const generated = generateNetwork(installed ? { snapshot, target: "bundle" }
    : view === "preview" ? { snapshot, publicOrigin: PUBLIC_ORIGIN } : { snapshot, target: "published" });
  const base = installed ? source : PUBLIC_ORIGIN + (view === "preview" ? "/p/" + "a".repeat(32) : "/s/shop.example.com");
  const fetch = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith("/site-content.json")) return Response.json({ ...generated.siteContent, ...fault });
    if (url.pathname.endsWith("/site-forms.json")) return Response.json(generated.siteForms);
    throw new Error("Unplanned request");
  });
  vi.stubGlobal("fetch", fetch);
  const actions = new ActionRegistry();
  await withBridgeAssets("read", async assetUrl => {
    const url = assetUrl(bridge ? "bridge-actions.js" : "../site-actions.js");
    const module = await import(/* @vite-ignore */ url);
    await module.registerActions({ register: (definition: object) => actions.register({ base, network: generated.networkName }, definition) });
  });
  const entry = [...actions.entries.values()].find(action => action.name === "get_site_records");
  expect(entry).toMatchObject({
    effect: "read", availability: bridge ? "bridge" : "local-only", callerOrigins: bridge ? ["*"] : [],
    inputSchema: { required: ["collection"], additionalProperties: false, properties: {
      collection: { type: "string", enum: ["products", "services"] }, id: { type: "string", maxLength: 200 },
    } },
  });
  const network = { name: generated.networkName, config: generated.network, getAgentSpec: () => generated.network.tools[0] };
  const ctx = { actions, baseOrigin: base, network, manifest: generated.manifest, isTop: !bridge };
  const read = (args: object = { collection }) => dispatchToolCall(ctx, { kind: "website", ref: entry.ref }, args, null, []);
  return { ctx, entry, read, fetch };
}

// Exercise the longest JSON escape at each ID position, including the second encoding of the receipt.
function messageBytes(action: string, value: unknown) {
  const id = "\u0000".repeat(200);
  const content = JSON.stringify({ action, requestId: id, status: "succeeded", result: value });
  return Buffer.byteLength(JSON.stringify({ role: "tool", name: "a".repeat(64), tool_call_id: id, content }));
}

afterEach(() => vi.unstubAllGlobals());

describe.each(views)("%s catalog", view => {
  it("preserves complete small reads, the count cap, ID lookup beyond it and an empty match", async () => {
    const items = products(51);
    const { read, fetch } = await open(items, view);
    expect(await read()).toMatchObject({ status: "succeeded", result: result(items.slice(0, 50), true) });
    expect((await read({ collection, id: "shirt-51" })).result).toEqual(result([items[50]!]));
    expect((await read({ collection, id: "missing" })).result).toEqual(result([]));
    expect(fetch).toHaveBeenCalledTimes(2);
    const small = await open(items.slice(0, 3), view);
    expect((await small.read()).result).toEqual(result(items.slice(0, 3)));
  });

  it.each(["x".repeat(1400), '👕"\n\\'.repeat(96)])("C4 and C5 return the largest complete prefix and a usable first ID (%#)", async description => {
    const items = products(50, description);
    const { read, fetch } = await open(items, view);
    const receipt = await read();
    expect(receipt.status).toBe("succeeded");
    expect(receipt.result.truncated).toBe(true);
    const count = receipt.result.records.length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(50);
    expect(receipt.result).toEqual(result(items.slice(0, count), true));
    expect(JSON.stringify(receipt).length).toBeLessThanOrEqual(65_536);
    expect(JSON.stringify({ id: Number.MIN_SAFE_INTEGER, ok: true, value: receipt.result }).length).toBeLessThanOrEqual(65_536);
    expect(messageBytes(receipt.action, receipt.result)).toBeLessThanOrEqual(32_768);
    expect(messageBytes(receipt.action, result(items.slice(0, count + 1), true))).toBeGreaterThan(32_768);
    expect((await read({ collection, id: receipt.result.records[0].id })).result).toEqual(result([items[0]!]));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("refuses an oversized first item or a direct lookup without choosing its small neighbor", async () => {
    const items = products(2);
    items[0]!.description = "x".repeat(70_000);
    const { read } = await open(items, view);
    for (const args of [{ collection }, { collection, id: "shirt-1" }]) {
      const receipt = await read(args);
      expect(receipt.status).toBe("succeeded");
      expect(receipt.result).toEqual({ ok: false, reason: expect.stringMatching(/too large.*site/i), pageUrl: source });
    }
    expect((await read({ collection, id: "shirt-2" })).result).toEqual(result([items[1]!]));
  });
});

it("V4 rejects missing choices, unregistered collections, extra fields and invalid IDs before execution", async () => {
  const { ctx, read, fetch } = await open(products(1));
  await expect(read({})).rejects.toThrow("Missing arguments.collection.");
  await expect(read({ collection: "offers" })).rejects.toThrow("Invalid arguments.collection.");
  await expect(read({ collection, cursor: "1" })).rejects.toThrow("Unexpected arguments.cursor.");
  await expect(read({ collection, id: "x".repeat(201) })).rejects.toThrow("Invalid arguments.id.");
  expect((await read()).result).toEqual(result(products(1)));
  ctx.manifest.actions.agentTools.length = 0;
  await expect(read()).rejects.toThrow("Website action is not callable by this agent.");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
  { source: "javascript:alert(1)" }, { source: "https://secret@shop.example.com/" }, { fetchedAt: "2026-02-31T14:00:00Z" },
  { records: { products: [{ ...products(1)[0], id: "" }], services: [] } },
  { records: { products: [{ ...products(1)[0], id: "x".repeat(201) }], services: [] } },
  { records: { products: [{ ...products(1)[0], url: "javascript:alert(1)" }], services: [] } },
  { records: { products: [...products(1), ...products(1)], services: [] } },
  { records: { products: [null], services: [] } },
  { records: { products: null, services: [] } },
])("rejects a malformed snapshot without exposing its contents (%#)", async fault => {
  const { read } = await open(products(1), "installed bridge", fault);
  expect((await read()).result).toEqual({ ok: false, reason: expect.stringMatching(/reopen/i) });
});

it("V5 discards a cancelled read and requires rediscovery after removal", async () => {
  const { ctx, entry, read, fetch } = await open(products(2));
  await expect(entry.execute({ collection }, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "AbortError" });
  const controller = new AbortController();
  const pending = entry.execute({ collection }, { signal: controller.signal });
  controller.abort();
  ctx.actions.entries.clear();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await expect(read()).rejects.toThrow("Website action is not callable by this agent.");
  expect(fetch).toHaveBeenCalledTimes(2);
  const fresh = await open(products(1, "New"));
  expect((await fresh.read({ collection, id: "shirt-1" })).result).toEqual(result(products(1, "New")));
});

// No live model. The real runner, registry, chat client and proxy handle both requests.
it.each(["regular", "long history", "long provider ID"])("two escaped catalog receipts with %s", async variant => {
  const long = variant === "long history";
  const ids = variant === "long provider ID" ? ["a".repeat(5_000), "b"] : ["a", "b"];
  const { ctx } = await open(products(50, '👕"\n\\'.repeat(96)));
  const upstream = "https://provider.test/v1";
  const d = testDeps({ clock: fakeClock().clock, env: { FREE_UPSTREAM_URL: upstream, OTARI_API_KEY_PUBLIC: "test-key" } });
  const cookie = cookieFrom(await handleSession(postRequest("/api/inference/session", undefined), d));
  const bodies: string[] = [];
  let forwarded = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === PUBLIC_ORIGIN + "/api/inference/v1/chat/completions") {
      bodies.push(String(init.body));
      const auth = new Headers(init.headers).get("authorization")!;
      return handleChat(postRequest("/api/inference/v1/chat/completions", init.body, { cookie, auth }), d);
    }
    expect(url).toBe(upstream + "/chat/completions");
    const tool_calls = ids.map(id => ({ id, type: "function", function: { name, arguments: JSON.stringify({ collection }) } }));
    const first = ++forwarded === 1;
    const choice = { delta: first ? { tool_calls } : { content: "Done" }, finish_reason: first ? "tool_calls" : "stop" };
    const event = { choices: [choice], usage: { prompt_tokens: 120, completion_tokens: 20 } };
    return new Response("data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n");
  });
  const trace = new TraceBus();
  const llm = new LlmClient({ baseUrl: PUBLIC_ORIGIN + "/api/inference/v1", apiKey: "retrofit-free", trace, mock: false });
  const history = long ? [{ role: "user", content: "x".repeat(50_000) }] : [];
  const turn = runAgentManual({ ...ctx, frontMan: "site_guide", modelOverride: d.config.free.model, llm, trace, history }, "site_guide", "Show the products", null, []);
  if (long) await expect(turn).rejects.toThrow(/request_too_large/);
  else await expect(turn).resolves.toBe("Done");
  expect(forwarded).toBe(long ? 1 : 2);
  expect(bodies).toHaveLength(2);
  expect(Buffer.byteLength(bodies[1]!) > 98_304).toBe(long);
  const messages = (JSON.parse(bodies[1]!) as ChatRequest).messages.filter(m => m.role === "tool");
  expect(messages.map(m => m.tool_call_id)).toEqual(ids);
  for (const message of messages) {
    // The provider ID is added by the runner after the catalog returns. The 200-character reserve
    // cannot guarantee the size of an unbounded identifier. The proxy still limits the whole request.
    expect(Buffer.byteLength(JSON.stringify(message)) > 32_768).toBe(message.tool_call_id.length > 200);
    expect(JSON.parse(message.content!)).toMatchObject({ status: "succeeded", result: { collection, truncated: true } });
  }
});
