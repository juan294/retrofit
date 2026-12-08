import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareDemoAi, demoBootOptions } from "../../public/site-assets/demo-ai.js";

const page = "http://127.0.0.1:3012";
const router = "https://retrofit.thecreativetoken.com/api/inference/v1";
const secret = "demo_test_payload.demo_test_signature";
const provider = "https://api.otari.ai/api/v1";
const model = "fixture/demo-model";
const fifteenMinutes = 15 * 60_000;
const expiry = (at = Date.now() + fifteenMinutes) => new Date(at).toISOString();
const issued = (token = secret, expiresAt = expiry()) => Response.json({ pool: "public", token, expiresAt });
const models = () => Response.json({ data: [{ id: model }] });

function newStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

function connect(response?: Response, options: { origin?: string; storage?: ReturnType<typeof newStorage>; brokenStorage?: boolean } = {}) {
  const request = vi.fn<typeof fetch>();
  if (response) request.mockResolvedValueOnce(response);
  const browser = { fetch: request };
  Object.defineProperties(browser, {
    sessionStorage: {
      get: () => {
        if (options.brokenStorage) throw new DOMException("Storage is blocked.", "SecurityError");
        return options.storage ?? storage;
      },
    },
    localStorage: { get: () => { throw new Error("Demo sessions must never access localStorage."); } },
  });
  const storage = newStorage();
  vi.stubGlobal("window", browser);
  vi.stubGlobal("location", new URL(options.origin ?? page));
  const status = { textContent: "" };
  return { request, browser, status };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("demo assistant session", () => {
  it("requests a cookie-free session and restricts where its in-memory bearer goes", async () => {
    const { request, browser, status } = connect(issued());
    request.mockResolvedValueOnce(models());
    const setup = await demoBootOptions(router, provider, status, { key: "", router: "" }, false);
    expect(setup).toEqual({ byokKey: "retrofit-demo-free", router, model: "fixture/demo-model" });
    expect(status.textContent).toBe("Using Retrofit's free AI.");
    expect(request).toHaveBeenCalledWith(
      "https://retrofit.thecreativetoken.com/api/inference/session",
      expect.objectContaining({ method: "POST", credentials: "omit", redirect: "error" }),
    );

    await expect(browser.fetch("https://www.example.test/v1/models", {
      headers: { authorization: `Bearer ${setup.byokKey}` },
    })).rejects.toThrow("demo session");
    expect(await (await browser.fetch(router + "/models")).json()).toEqual({ data: [{ id: "fixture/demo-model" }] });
    expect(await (await browser.fetch("https://api.otari.ai/api/v1/models")).json()).toEqual({ data: [] });
    expect(request).toHaveBeenCalledTimes(2);

    request.mockResolvedValueOnce(Response.json({ error: { message: "Your free session expired. Reload the page." } }, { status: 401 }));
    const headers = { authorization: `Bearer ${setup.byokKey}` };
    await expect(browser.fetch(router + "/chat/completions", { method: "POST", headers })).resolves.toMatchObject({ status: 401 });
    expect(request).toHaveBeenLastCalledWith(router + "/chat/completions", expect.objectContaining({ headers: expect.any(Headers), credentials: "omit", redirect: "error" }));
    expect(new Headers(request.mock.lastCall?.[1]?.headers).get("authorization")).toBe("Bearer rf." + secret);
    expect(status.textContent).toBe("Your free session expired. Reload the page.");
  });

  it("uses one public session across the initial boot and seven same-tab reloads", async () => {
    const storage = newStorage();
    let mints = 0;
    for (let boot = 0; boot < 8; boot++) {
      const { request, status } = connect(undefined, { storage });
      request.mockImplementation(async (url, init) => {
        if (init?.method === "POST") {
          mints++;
          return mints > 6 ? Response.json({ message: "Session limit reached." }, { status: 429 }) : issued();
        }
        expect(url).toBe(router + "/models");
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer rf." + secret);
        expect(init?.credentials).toBe("omit");
        return models();
      });
      expect(await prepareDemoAi(router, status, false)).toEqual({ byokKey: "retrofit-demo-free", router, model });
      expect(status.textContent).toBe("Using Retrofit's free AI.");
    }
    expect(mints).toBe(1);
  });

  it.each([5, 75])("refreshes on reload after the lower of server expiry and 15 minutes (%s-minute server expiry)", async (serverMinutes) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = new Date("2026-12-08T10:00:00Z");
    vi.setSystemTime(now);
    const storage = newStorage();
    const original = connect(issued(secret, expiry(Date.now() + serverMinutes * 60_000)), { storage });
    original.request.mockResolvedValueOnce(models());
    expect(await prepareDemoAi(router, original.status, false)).toMatchObject({ model });
    vi.setSystemTime(new Date(now.getTime() + Math.min(serverMinutes, 15) * 60_000));
    const replacement = connect(issued("replacement_payload.replacement_signature"), { storage });
    replacement.request.mockResolvedValueOnce(models());
    expect(await prepareDemoAi(router, replacement.status, false)).toMatchObject({ model });
    expect(replacement.request).toHaveBeenNthCalledWith(1, new URL("/api/inference/session", router).href, expect.objectContaining({ method: "POST" }));
    expect(new Headers(replacement.request.mock.calls[1]?.[1]?.headers).get("authorization")).toBe("Bearer rf.replacement_payload.replacement_signature");
  });

  it("refuses an expired credential in an already-open tab without sending another request", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = new Date("2026-12-08T10:00:00Z");
    vi.setSystemTime(now);
    const storage = newStorage();
    const original = connect(issued(), { storage });
    original.request.mockResolvedValueOnce(models());
    const setup = await prepareDemoAi(router, original.status, false);
    expect(setup).toMatchObject({ model });
    vi.setSystemTime(new Date(now.getTime() + fifteenMinutes));
    const reply = await original.browser.fetch(router + "/chat/completions", {
      method: "POST", headers: { authorization: `Bearer ${setup.byokKey}` },
    });
    const expired = "Your free session expired. Reload the page.";
    expect(reply.status).toBe(401);
    expect(await reply.json()).toEqual({ error: { message: expired } });
    expect(original.status.textContent).toBe(expired);
    expect(original.request).toHaveBeenCalledTimes(2);

    const reboot = connect(issued("replacement_payload.replacement_signature"), { storage });
    reboot.request.mockResolvedValueOnce(models());
    expect(await prepareDemoAi(router, reboot.status, false)).toMatchObject({ model });
    expect(reboot.request).toHaveBeenNthCalledWith(1, new URL("/api/inference/session", router).href, expect.objectContaining({ method: "POST" }));
  });

  it("refreshes a live cached token once if the server refuses it during boot", async () => {
    const storage = newStorage();
    const original = connect(issued(), { storage });
    original.request.mockResolvedValueOnce(models());
    expect(await prepareDemoAi(router, original.status, false)).toMatchObject({ model });
    const reboot = connect(Response.json({ error: { code: "session_expired" } }, { status: 401 }), { storage });
    reboot.request.mockResolvedValueOnce(issued("replacement_payload.replacement_signature")).mockResolvedValueOnce(models());
    expect(await prepareDemoAi(router, reboot.status, false)).toMatchObject({ model });
    expect(reboot.request.mock.calls.map(([url]) => url)).toEqual([
      router + "/models", new URL("/api/inference/session", router).href, router + "/models",
    ]);
  });

  it.each([401, 403])("invalidates the tab token on chat status %s without retrying the request", async (code) => {
    const storage = newStorage();
    const original = connect(issued(), { storage });
    original.request.mockResolvedValueOnce(models()).mockResolvedValueOnce(Response.json({ error: { message: "Access ended." } }, { status: code }));
    const { byokKey } = await prepareDemoAi(router, original.status, false);
    const chat = { method: "POST", headers: { authorization: `Bearer ${byokKey}` } };
    expect((await original.browser.fetch(router + "/chat/completions", chat)).status).toBe(code);
    expect(original.request).toHaveBeenCalledTimes(3);
    const reboot = connect(issued("replacement_payload.replacement_signature"), { storage });
    reboot.request.mockResolvedValueOnce(models());
    expect(await prepareDemoAi(router, reboot.status, false)).toMatchObject({ model });
    expect(reboot.request).toHaveBeenNthCalledWith(1, new URL("/api/inference/session", router).href, expect.objectContaining({ method: "POST" }));
  });

  it("falls back to memory when the browser blocks storage", async () => {
    const { request, browser, status } = connect(issued(), { brokenStorage: true });
    request.mockResolvedValueOnce(models()).mockResolvedValueOnce(Response.json({ ok: true }));
    const setup = await prepareDemoAi(router, status, false);
    expect(setup).toMatchObject({ model });
    expect(await (await browser.fetch(router + "/chat/completions", {
      method: "POST", headers: { authorization: `Bearer ${setup.byokKey}` },
    })).json()).toEqual({ ok: true });
  });

  it("keys the cached token to both the exact page origin and router", async () => {
    const storage = newStorage();
    for (const [origin, freeRouter] of [
      [page, router], ["http://demo-harbor.fixture.test:3010", router],
      [page, "https://other.example.test/api/inference/v1"],
    ] as const) {
      const fresh = connect(issued(), { storage, origin });
      fresh.request.mockResolvedValueOnce(models());
      expect(await prepareDemoAi(freeRouter, fresh.status, false)).toMatchObject({ model });
      expect(fresh.request).toHaveBeenNthCalledWith(1, new URL("/api/inference/session", freeRouter).href, expect.objectContaining({ method: "POST" }));
    }
    const original = connect(models(), { storage });
    expect(await prepareDemoAi(router, original.status, false)).toMatchObject({ model });
    expect(original.request).toHaveBeenCalledTimes(1);
    expect(original.request.mock.calls[0]?.[0]).toBe(router + "/models");
  });

  it("only intercepts exact free and draft models URLs and never attaches the marker to other methods", async () => {
    const { request, browser, status } = connect(issued());
    request.mockResolvedValueOnce(models());
    const setup = await demoBootOptions(router, provider, status, { key: "", router: "" }, false);
    expect(await (await browser.fetch(router + "/models")).json()).toEqual({ data: [{ id: model }] });
    expect(await (await browser.fetch(provider + "/models")).json()).toEqual({ data: [] });
    expect(request).toHaveBeenCalledTimes(2);
    for (const unrelated of ["https://openrouter.ai/api/v1/models", new URL("/api/unrelated/models", router).href]) {
      request.mockResolvedValueOnce(Response.json({ data: [{ id: "direct-provider" }] }));
      expect(await (await browser.fetch(unrelated)).json()).toEqual({ data: [{ id: "direct-provider" }] });
      expect(request).toHaveBeenLastCalledWith(unrelated, undefined);
    }
    await expect(browser.fetch(router + "/models", { method: "POST", headers: { authorization: `Bearer ${setup.byokKey}` } })).rejects.toThrow("demo session");
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("suppresses only keyless model probes of the current draft provider after a key is cleared", async () => {
    const { request, browser, status } = connect(issued());
    request.mockResolvedValueOnce(models()).mockImplementation(async () => Response.json({ data: [{ id: "forwarded" }] }));
    const draft = { value: "  https://draft.example.test/custom/  " };
    const settings = { ownerDocument: { querySelector: vi.fn((selector: string) => selector === "#ns-router" ? draft : null) } };
    expect(await demoBootOptions(router, provider, Object.assign(status, settings), { key: "", router: "" }, false)).toMatchObject({ model });
    const first = "https://draft.example.test/custom/models";
    expect(await (await browser.fetch(first)).json()).toEqual({ data: [] });
    expect(request).toHaveBeenCalledTimes(2);

    request.mockResolvedValueOnce(Response.json({ data: [{ id: "authenticated" }] }));
    const auth = { headers: { authorization: "Bearer synthetic-personal-key" } };
    expect(await (await browser.fetch(first, auth)).json()).toEqual({ data: [{ id: "authenticated" }] });
    expect(request).toHaveBeenLastCalledWith(first, auth);

    draft.value = "https://another-draft.example.test/v1";
    request.mockResolvedValueOnce(Response.json({ data: [{ id: "unrelated" }] }));
    expect(await (await browser.fetch(first)).json()).toEqual({ data: [{ id: "unrelated" }] });
    expect(await (await browser.fetch("https://another-draft.example.test/v1/models")).json()).toEqual({ data: [] });
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("rejects a relative marker URL when the document base points to another origin", async () => {
    const { request, browser, status } = connect(issued(), { origin: new URL(router).origin + "/assistant/" });
    request.mockResolvedValueOnce(models()).mockImplementation(async () => Response.json({ ok: true }));
    const environment = { ownerDocument: { baseURI: "https://another.example.test/assets/", querySelector: () => null } };
    const setup = await prepareDemoAi(router, Object.assign(status, environment), false);
    await expect(browser.fetch("/api/inference/v1/chat/completions", {
      method: "POST", headers: { authorization: `Bearer ${setup.byokKey}` },
    })).rejects.toThrow("demo session");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("blocks personal authorization against the actual document base and forwards checked absolute URLs", async () => {
    const { request, browser, status } = connect();
    request.mockImplementation(async () => Response.json({ ok: true }));
    const environment = { ownerDocument: { baseURI: new URL(router).origin + "/tools/", querySelector: () => null } };
    await prepareDemoAi(router, Object.assign(status, environment), true);
    const headers = { authorization: "Bearer synthetic-personal-key" };
    expect((await browser.fetch("/api/inference/v1/models", { headers })).status).toBe(401);
    expect(request).not.toHaveBeenCalled();
    await browser.fetch("assets.js");
    expect(request).toHaveBeenLastCalledWith(new URL("assets.js", environment.ownerDocument.baseURI).href, undefined);
    const endpoint = new URL("/v1/models", provider);
    await browser.fetch(endpoint, { headers });
    expect(request).toHaveBeenLastCalledWith(endpoint.href, { headers });
  });

  it("preserves an authorized Request and its body after checking the exact endpoint", async () => {
    const { request, browser, status } = connect(issued());
    request.mockResolvedValueOnce(models()).mockResolvedValueOnce(Response.json({ ok: true }));
    const setup = await prepareDemoAi(router, status, false);
    const original = new Request(router + "/chat/completions", {
      method: "POST",
      body: JSON.stringify({ message: "What is today's menu?" }),
      headers: { authorization: `Bearer ${setup.byokKey}`, "content-type": "application/json" },
    });
    expect(await (await browser.fetch(original)).json()).toEqual({ ok: true });
    expect(request.mock.lastCall?.[0]).toBe(original);
    expect(await original.json()).toEqual({ message: "What is today's menu?" });
    expect(new Headers(request.mock.lastCall?.[1]?.headers).get("authorization")).toBe("Bearer rf." + secret);
  });

  it("keeps a personal key on its own provider and blocks it from the Retrofit router", async () => {
    const { request, browser, status } = connect();
    expect(await prepareDemoAi(router, status, true)).toEqual({});
    expect(request).not.toHaveBeenCalled();
    const headers = { authorization: "Bearer synthetic-personal-key" };
    await expect(browser.fetch(router + "/models", { headers })).resolves.toMatchObject({ status: 401 });
    await expect(browser.fetch(new URL("/other-router/v1/chat/completions", router), { headers })).resolves.toMatchObject({ status: 401 });
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(Response.json({ data: [] }));
    await browser.fetch("https://api.otari.ai/api/v1/models", { headers });
    expect(request).toHaveBeenCalledWith("https://api.otari.ai/api/v1/models", { headers });
  });

  it("shows the free-session refusal and opens the assistant without a credential", async () => {
    const { status } = connect(Response.json({ message: "Use your own AI key to continue." }, { status: 429 }));
    expect(await prepareDemoAi(router, status, false)).toEqual({});
    expect(status.textContent).toBe("Use your own AI key to continue.");
  });
});

it("keeps a saved key's provider and uses the existing direct default for a loose key", async () => {
  const { request, status } = connect();
  const provider = "https://api.otari.ai/api/v1";
  const custom = "https://openrouter.ai/api/v1";
  expect(await demoBootOptions(router, provider, status, { key: "synthetic-personal-key", router: "" }, false)).toEqual({ router: provider });
  expect(await demoBootOptions(router, provider, status, { key: "synthetic-personal-key", router: custom }, false)).toEqual({});
  expect(await demoBootOptions(router, provider, status, { key: "", router: "" }, true)).toEqual({});
  expect(request).not.toHaveBeenCalled();
});

it("opens settings when a saved personal key points to the Retrofit origin", async () => {
  const { request, status } = connect();
  const provider = "https://api.otari.ai/api/v1";
  const saved = { key: "synthetic-personal-key", router: new URL("/other/v1", router).href };
  expect(await demoBootOptions(router, provider, status, saved, false)).toEqual({ byokKey: "demo", router: provider });
  expect(status.textContent).toBe("Choose your AI provider before sending your personal key.");
  expect(request).not.toHaveBeenCalled();
});
