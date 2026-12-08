const API_PREFIX = "/api/inference/";
const CREDENTIAL = "retrofit-demo-free";
const FALLBACK = "Retrofit's free AI is not available right now. Use your own AI key to continue.";
const FREE = "Using Retrofit's free AI.";
const PROVIDER_REQUIRED = "Choose your AI provider before sending your personal key.";

async function readMessage(response) {
  const payload = await response.json().catch(() => null);
  const message = payload?.message ?? payload?.error?.message;
  return typeof message === "string" ? message.slice(0, 300) : FALLBACK;
}

async function startSession(fetch, router, status) {
  const options = { cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(8_000) };
  try {
    const response = await fetch(router.origin + API_PREFIX + "session", { ...options, method: "POST" });
    if (!response.ok) {
      status.textContent = await readMessage(response);
      return null;
    }
    const { pool, token } = await response.json();
    if (pool !== "public" || typeof token !== "string" || !/^[\w-]+\.[\w-]+$/.test(token) || token.length > 1024) {
      throw new Error("Invalid demo session.");
    }
    const authorization = "Bearer rf." + token;
    const models = await fetch(router.href + "/models", { ...options, headers: { authorization } });
    if (!models.ok) {
      status.textContent = await readMessage(models);
      return null;
    }
    const model = (await models.json())?.data?.[0]?.id;
    if (typeof model !== "string" || !model.trim() || model.length > 200) throw new Error("Missing free model.");
    status.textContent = FREE;
    return { authorization, model };
  } catch {
    status.textContent = FALLBACK;
    return null;
  }
}

/** Keep the real bearer in memory. The runtime sees only a fixed credential marker. */
export async function prepareDemoAi(router, status, hasProviderKey) {
  const base = new URL(router);
  if (!["https:", "http:"].includes(base.protocol) ||
    base.pathname !== API_PREFIX + "v1" || base.search || base.hash || base.username || base.password) {
    throw new Error("Invalid demo inference router.");
  }
  const browserFetch = window.fetch.bind(window);
  const session = hasProviderKey ? null : await startSession(browserFetch, base, status);
  const modelsEndpoint = base.href + "/models";
  const endpoints = new Set([modelsEndpoint, base.href + "/chat/completions"]);

  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : input, location.href);
    const headers = new globalThis.Headers(init?.headers ?? request?.headers);
    const auth = headers.get("authorization");
    const credential = /^bearer\s+(.+)$/i.exec(auth ?? "")?.[1];
    const isDemo = credential === CREDENTIAL;
    if (isDemo && !endpoints.has(url.href)) throw new TypeError("Refusing to send the demo session to another destination.");
    if (!isDemo && auth && url.origin === base.origin) {
      return Response.json({ error: { message: PROVIDER_REQUIRED } }, { status: 401 });
    }
    // The settings form can probe a draft provider even while the chat uses its free session.
    const method = init?.method ?? request?.method ?? "GET";
    if (session && !auth && method.toUpperCase() === "GET" && url.pathname.endsWith("/models")) {
      return Response.json({ data: url.href === modelsEndpoint ? [{ id: session.model }] : [] });
    }
    if (!isDemo) return browserFetch(input, init);
    if (!session) return Response.json({ error: { message: FALLBACK } }, { status: 401 });

    headers.set("authorization", session.authorization);
    try {
      const response = await browserFetch(input, { ...init, headers, credentials: "omit", redirect: "error" });
      if (!response.ok) status.textContent = await readMessage(response.clone());
      return response;
    } catch (error) {
      status.textContent = FALLBACK;
      throw error;
    }
  };

  return session ? { byokKey: CREDENTIAL, router, model: session.model } : {};
}

export async function demoBootOptions(router, provider, status, saved, returningFromSignIn) {
  const hasProviderKey = Boolean(saved.key && saved.key !== "demo");
  const free = await prepareDemoAi(router, status, hasProviderKey || returningFromSignIn);
  if (hasProviderKey && URL.parse(saved.router, location.href)?.origin === new URL(router).origin) {
    status.textContent = PROVIDER_REQUIRED;
    return { byokKey: "demo", router: provider };
  }
  return hasProviderKey && !saved.router ? { router: provider } : free;
}

export function demoSignInPending(storageItem) {
  try {
    return Boolean(window.sessionStorage.getItem(storageItem));
  } catch {
    return false;
  }
}

/** Use the direct provider in settings only when the visitor is preparing a personal key. */
export function setDemoProviderFallback(root, router, provider, usingFree) {
  const input = root.querySelector("#ns-router");
  const chooseProvider = () => {
    if (input?.value !== router) return;
    input.value = provider;
    input.dispatchEvent(new globalThis.Event("input"));
  };
  if (!usingFree) return chooseProvider();
  const key = root.querySelector("#ns-key");
  key?.addEventListener("input", () => {
    if (key.value.trim()) chooseProvider();
  }, { capture: true });
  const inUse = root.querySelector("#ns-in-use");
  if (inUse) inUse.textContent = FREE;
}
