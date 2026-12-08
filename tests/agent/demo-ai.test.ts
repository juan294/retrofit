import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareDemoAi, demoBootOptions } from "../../public/site-assets/demo-ai.js";

const page = "http://127.0.0.1:3012";
const router = "https://retrofit.thecreativetoken.com/api/inference/v1";
const secret = "demo_test_payload.demo_test_signature";

function connect(response?: Response) {
  const request = vi.fn<typeof fetch>();
  if (response) request.mockResolvedValueOnce(response);
  const browser = { fetch: request };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("location", new URL(page));
  const status = { textContent: "" };
  return { request, browser, status };
}

afterEach(() => vi.unstubAllGlobals());

describe("demo assistant session", () => {
  it("requests a cookie-free session and restricts where its in-memory bearer goes", async () => {
    const { request, browser, status } = connect(Response.json({ pool: "public", token: secret }));
    request.mockResolvedValueOnce(Response.json({ data: [{ id: "fixture/demo-model" }] }));
    const setup = await prepareDemoAi(router, status, false);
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
    await expect(browser.fetch(router + "/chat/completions", { headers })).resolves.toMatchObject({ status: 401 });
    expect(request).toHaveBeenLastCalledWith(router + "/chat/completions", expect.objectContaining({ headers: expect.any(Headers), credentials: "omit", redirect: "error" }));
    expect(new Headers(request.mock.lastCall?.[1]?.headers).get("authorization")).toBe("Bearer rf." + secret);
    expect(status.textContent).toBe("Your free session expired. Reload the page.");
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
