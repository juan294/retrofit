const API_PREFIX = "/api/inference/";
const CREDENTIAL = "retrofit-demo-free";
const SESSION_LIFETIME_MS = 15 * 60_000;
const FALLBACK = "Retrofit's free AI is not available right now. Use your own AI key to continue.";
const FREE = "Using Retrofit's free AI.";
const EXPIRED = "Your free session expired. Reload the page.";
const PROVIDER_REQUIRED = "Choose your AI provider before sending your personal key.";

async function readMessage(response) {
  const payload = await response.json().catch(() => null);
  const message = payload?.message ?? payload?.error?.message;
  return typeof message === "string" ? message.slice(0, 300) : FALLBACK;
}

const isToken = (token) => typeof token === "string" && token.length <= 1024 && /^[\w-]+\.[\w-]+$/.test(token);
const authFailed = (response) => response.status === 401 || response.status === 403;

function cachedSession(key) {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    if (isToken(value?.token) && Number.isFinite(value.expiresAt)) return value;
  } catch {
    // Storage can be blocked or the saved value can be malformed.
  }
  return null;
}

function cacheSession(key, session) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(session));
  } catch {
    // The active page still has its session in memory.
  }
}

function invalidateSession(key, token) {
  try {
    // A late refusal for an older token must leave its replacement intact.
    if (cachedSession(key)?.token === token) window.sessionStorage.removeItem(key);
  } catch {
    // A blocked or missing entry already cannot be reused.
  }
}

async function issueSession(fetch, base, status, key, options) {
  const localDeadline = Date.now() + SESSION_LIFETIME_MS;
  const response = await fetch(base.origin + API_PREFIX + "session", { ...options, method: "POST" });
  if (!response.ok) {
    status.textContent = await readMessage(response);
    return null;
  }
  const { pool, token, expiresAt } = await response.json();
  const deadline = Math.min(typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN, localDeadline);
  if (pool !== "public" || !isToken(token) || !Number.isFinite(deadline) || deadline <= Date.now()) {
    throw new Error("Invalid demo session.");
  }
  const session = { token, expiresAt: deadline };
  cacheSession(key, session);
  return session;
}

const bearer = ({ token }) => "Bearer rf." + token;

async function startSession(fetch, router, modelsEndpoint, status, key) {
  const options = { cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(8_000) };
  const lookup = (session) => fetch(modelsEndpoint, { ...options, headers: { authorization: bearer(session) } });
  try {
    const cached = cachedSession(key);
    const now = Date.now();
    const reused = cached && cached.expiresAt > now && cached.expiresAt <= now + SESSION_LIFETIME_MS;
    if (cached && !reused) invalidateSession(key, cached.token);
    let session = reused ? cached : await issueSession(fetch, router, status, key, options);
    if (!session) return null;
    let models = await lookup(session);
    if (reused && models.status === 401) {
      // Refresh boot-time credentials only. Never replay a chat call.
      invalidateSession(key, session.token);
      session = await issueSession(fetch, router, status, key, options);
      if (!session) return null;
      models = await lookup(session);
    }
    if (!models.ok) {
      if (authFailed(models)) invalidateSession(key, session.token);
      status.textContent = await readMessage(models);
      return null;
    }
    const model = (await models.json())?.data?.[0]?.id;
    if (typeof model !== "string" || !model.trim() || model.length > 200) throw new Error("Missing free model.");
    status.textContent = FREE;
    return { ...session, model };
  } catch {
    status.textContent = FALLBACK;
    return null;
  }
}

function providerModelsEndpoint(router, base) {
  const value = router?.trim().replace(/\/$/, "");
  return value ? URL.parse(value + "/models", base)?.href : undefined;
}

/** Reuse the demo token in this tab. The runtime sees only a fixed credential marker. */
export async function prepareDemoAi(router, status, hasProviderKey, provider = "") {
  const base = new URL(router);
  if (!["https:", "http:"].includes(base.protocol) ||
    base.pathname !== API_PREFIX + "v1" || base.search || base.hash || base.username || base.password) {
    throw new Error("Invalid demo inference router.");
  }
  const key = `retrofit:demo-session:v1:${location.origin}:${base.href}`;
  const modelsEndpoint = base.href + "/models";
  const chatEndpoint = base.href + "/chat/completions";
  const browserFetch = window.fetch.bind(window);
  let session = hasProviderKey ? null : await startSession(browserFetch, base, modelsEndpoint, status, key);

  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : null;
    const page = status.ownerDocument;
    const documentBase = page?.baseURI ?? location.href;
    const url = new URL(request ? request.url : input, documentBase);
    // Fetch resolves relative strings against the document base. Forward what this check resolved.
    const target = request ?? url.href;
    const headers = new globalThis.Headers(init?.headers ?? request?.headers);
    const auth = headers.get("authorization");
    const credential = /^bearer\s+(.+)$/i.exec(auth ?? "")?.[1];
    const isDemo = credential === CREDENTIAL;
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const isModels = method === "GET" && url.href === modelsEndpoint;
    const isChat = method === "POST" && url.href === chatEndpoint;
    if (isDemo && !isModels && !isChat) throw new TypeError("Refusing to send the demo session to another destination or method.");
    if (!isDemo && auth && url.origin === base.origin) {
      return Response.json({ error: { message: PROVIDER_REQUIRED } }, { status: 401 });
    }
    // An active free chat can check its models even when the settings hold a keyless provider draft.
    if (session && !auth && method === "GET") {
      if (isModels) return Response.json({ data: [{ id: session.model }] });
      const draftRouter = page?.querySelector("#ns-router")?.value;
      if (url.href === providerModelsEndpoint(provider, documentBase) || url.href === providerModelsEndpoint(draftRouter, documentBase)) {
        return Response.json({ data: [] });
      }
    }
    if (!isDemo) return browserFetch(target, init);
    if (session && session.expiresAt <= Date.now()) {
      invalidateSession(key, session.token);
      session = null;
      status.textContent = EXPIRED;
    }
    const active = session;
    if (!active) {
      const message = status.textContent === EXPIRED ? EXPIRED : FALLBACK;
      return Response.json({ error: { message } }, { status: 401 });
    }

    headers.set("authorization", bearer(active));
    try {
      const response = await browserFetch(target, { ...init, headers, credentials: "omit", redirect: "error" });
      if (authFailed(response)) {
        invalidateSession(key, active.token);
        if (session === active) session = null;
      }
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
  const free = await prepareDemoAi(router, status, hasProviderKey || returningFromSignIn, provider);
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
