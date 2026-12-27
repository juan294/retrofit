import { test, expect } from "./fixtures/csp";
import { recordAnalysisRequests } from "./support/agent";
import { RETROFIT_ORIGIN, type Page } from "./support/extra-requests";
import { fixtureOrigin } from "./support/global-setup";

const SESSION = "/api/inference/session";
const MODELS = "/api/inference/v1/models";
const CHAT = "/api/inference/v1/chat/completions";
const retry = (page: Page) => page.getByRole("button", { name: "Retry chat", exact: true });
const reload = (page: Page) => page.getByRole("button", { name: "Reload this page", exact: true });
const input = (page: Page) => page.getByTestId("preview-mount").locator("#ns-input");
const score = (page: Page) => page.getByTestId("score-total");
const signalVisible = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

// Open a copied report directly so a home widget cannot consume the injected fault.
async function openReport(page: Page) {
  const start = await page.request.post("/api/analyze", {
    headers: { origin: RETROFIT_ORIGIN }, data: { url: fixtureOrigin("bakery.fixture.test") },
  });
  expect(start.status()).toBe(200);
  const { id } = await start.json();
  await expect.poll(async () => {
    const response = await page.request.get(`/api/analyze/${id}?include=result`);
    return (await response.json()).report?.score;
  }, { timeout: 20_000 }).toBe(62);
  const path = `/r/${id}`;
  await page.goto(path);
  await expect(score(page)).toHaveText("62");
  return path;
}

function trackSetup(page: Page) {
  const counts = { documents: 0, sessions: 0, models: 0, completions: 0, manifests: 0 };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.resourceType() === "document") counts.documents++;
    if (path === SESSION) counts.sessions++;
    if (path === MODELS) counts.models++;
    if (path === CHAT) counts.completions++;
    if (path.startsWith("/p/") && path.endsWith("/agent-manifest.json")) counts.manifests++;
  });
  return counts;
}

async function ready(page: Page) {
  await expect(input(page)).toBeVisible();
  await expect(input(page)).toBeEditable();
  await expect(retry(page)).toHaveCount(0);
  await expect(reload(page)).toHaveCount(0);
  await expect(score(page)).toHaveText("62");
}

async function askHours(page: Page) {
  await input(page).fill("What are your opening hours?");
  await input(page).press("Enter");
  const answer = page.locator(".ns-msg.bot").filter({ hasText: /Our opening hours are Monday to Friday/ });
  await expect(answer).toBeVisible({ timeout: 20_000 });
  return answer;
}

test("one model list 503 leaves the report open until the visitor retries chat", async ({ page }) => {
  const counts = trackSetup(page);
  const analysis = recordAnalysisRequests(page);
  await page.route(MODELS, (route) => route.fulfill({ status: 503 }), { times: 1 });
  const path = await openReport(page);
  await expect(retry(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await signalVisible(page);
  await expect(input(page)).toHaveCount(0);
  expect(counts).toMatchObject({ sessions: 1, models: 1, completions: 0 });
  await retry(page).click();
  await ready(page);
  await expect(page).toHaveURL(path);
  expect(analysis).toEqual({ starts: [], reads: [] });
  expect(counts).toEqual({ documents: 1, sessions: 1, models: 2, completions: 0, manifests: 2 });
  await askHours(page);
});

for (const minutes of [115, 121]) {
  test(`a retry after ${minutes} minutes needs a session valid through renewal`, async ({ page }) => {
    await page.clock.install();
    const counts = trackSetup(page);
    await page.route(MODELS, (route) => route.fulfill({ status: 503 }), { times: 1 });
    await openReport(page);
    await expect(retry(page)).toBeVisible();
    await page.clock.fastForward(minutes * 60_000);
    await page.route(SESSION, (route) => route.fulfill({ status: 503 }), { times: 1 });
    await retry(page).click();
    await expect.poll(() => counts.sessions).toBe(2);
    await expect(retry(page)).toBeEnabled();
    await expect(input(page)).toHaveCount(0);
    expect(counts).toMatchObject({ manifests: 0, completions: 0 });
  });
}

for (const { path, body } of [
  { path: SESSION, body: { pool: "unknown" } },
  { path: SESSION, body: { pool: "public", expiresAt: "1999-01-01T00:00:00Z" } },
  { path: MODELS, body: { data: [{ id: "   " }] } },
]) {
  test(`an invalid success body at ${path} (${Object.keys(body).join(", ")}) requires an explicit retry`, async ({ page }) => {
    await page.route(path, (route) => route.fulfill({ json: body }), { times: 1 });
    const counts = trackSetup(page);
    await openReport(page);
    await expect(retry(page)).toBeVisible();
    expect(counts).toMatchObject({ manifests: 0, completions: 0 });
    await retry(page).click();
    await ready(page);
    expect(counts).toMatchObject({ sessions: path === SESSION ? 2 : 1, models: path === MODELS ? 2 : 1, completions: 0 });
  });
}

for (const path of [SESSION, MODELS]) {
  test(`the ten-second deadline covers a stalled ${path} body`, async ({ page }) => {
    await page.clock.install();
    // route.fulfill delivers headers and body together. Stall only the first body after real headers arrive.
    await page.addInitScript((path) => {
      const fetch = window.fetch.bind(window);
      let once = true;
      window.fetch = async (input, init) => {
        const response = await fetch(input, init);
        if (!once || response.url !== location.origin + path) return response;
        once = false;
        await response.body?.cancel();
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("{"));
            const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
            signal?.addEventListener("abort", () => {
              controller.error(signal.reason);
              Reflect.set(window, "chatBody", "aborted");
            }, { once: true });
            Reflect.set(window, "chatBody", "reading");
          },
        }), { headers: response.headers });
      };
    }, path);
    await openReport(page);
    await page.waitForFunction(() => Reflect.get(window, "chatBody") === "reading");
    await page.clock.fastForward(9_000);
    await expect(retry(page)).toHaveCount(0);
    await page.clock.fastForward(1_100);
    await expect(retry(page)).toBeVisible();
    expect(await page.evaluate(() => Reflect.get(window, "chatBody"))).toBe("aborted");
    await retry(page).click();
    await ready(page);
  });
}

test("a delayed judge refusal takes precedence when models fail first", async ({ page }) => {
  const release = Promise.withResolvers<void>();
  const message = "Judge access is not available right now. Try again in a minute.";
  await page.route(SESSION, async (route) => {
    await release.promise;
    await route.fulfill({ status: 503, json: { error: "unavailable", message } });
  });
  let modelsFailed = false;
  await page.route(MODELS, async (route) => {
    await route.fulfill({ status: 503 });
    modelsFailed = true;
  });
  try {
    await openReport(page);
    await expect.poll(() => modelsFailed).toBe(true);
    await expect(page.getByTestId("free-banner")).toHaveCount(0);
  } finally {
    release.resolve();
  }
  await expect(page.getByTestId("free-banner")).toContainText(message);
  await expect(page.getByTestId("free-banner")).not.toContainText(/own.*key/i);
  await expect(retry(page)).toBeVisible();
});

test("a failed renewal and then judge activation in another tab preserve the conversation and draft", async ({ page, context }, info) => {
  await page.clock.install();
  const counts = trackSetup(page);
  await openReport(page);
  await ready(page);
  const answer = await askHours(page);
  await input(page).fill("Keep this draft");
  const before = { ...counts };
  const release = Promise.withResolvers<void>();
  await page.route(SESSION, async (route) => {
    await release.promise;
    await route.fulfill({ status: 503 });
  }, { times: 1 });
  const failure = page.waitForResponse(SESSION);
  try {
    await page.clock.fastForward(30 * 60_000);
    await expect.poll(() => counts.sessions).toBe(2);
    await signalVisible(page);
    await signalVisible(page);
  } finally {
    release.resolve();
  }
  expect((await failure).status()).toBe(503);
  await expect(input(page)).toHaveValue("Keep this draft");
  await expect(answer).toBeVisible();
  expect(counts.sessions).toBe(2);

  const other = await context.newPage();
  await other.goto("/judges");
  await other.getByLabel("Judge code").fill(info.config.webServer!.env!.JUDGE_CODE!);
  await other.getByRole("button", { name: "Turn on judge access" }).click();
  await expect(other.locator("#judge-code-status")).toHaveText("Judge access is on for this browser.");
  await other.close();
  await signalVisible(page);
  await expect(page.getByText(/Judge access is on. Using Retrofit's free AI/)).toBeVisible();
  await expect(input(page)).toHaveValue("Keep this draft");
  await expect(answer).toBeVisible();
  await expect(score(page)).toHaveText("62");
  expect(counts).toEqual({ ...before, sessions: 3 });
});

test("a failed runtime import warns about unsent text and offers a full reload of the same report", async ({ page }) => {
  const counts = trackSetup(page);
  await page.route("/runtime/index.js", (route) => route.fulfill({ status: 503 }), { times: 1 });
  const path = await openReport(page);
  await expect(reload(page)).toBeVisible();
  await expect(page.getByText(/unsent text/i)).toBeVisible();
  await expect(retry(page)).toHaveCount(0);
  await expect(input(page)).toHaveCount(0);
  expect(counts.documents).toBe(1);
  await reload(page).click();
  await ready(page);
  await expect(page).toHaveURL(path);
  expect(counts).toMatchObject({ documents: 2, completions: 0 });
});

test("a snapshot arriving after the 30-second startup deadline cannot install a live widget", async ({ page }) => {
  await page.clock.install();
  const counts = trackSetup(page);
  const release = Promise.withResolvers<void>();
  const snapshot = "**/p/*/site-content.json";
  let loading = false;
  await page.route(snapshot, async (route) => {
    loading = true;
    await release.promise;
    await route.continue();
  });
  try {
    await openReport(page);
    await expect.poll(() => loading).toBe(true);
    await page.clock.fastForward(31_000);
    await expect(reload(page)).toBeVisible();
    await expect(score(page)).toHaveText("62");
    const late = page.waitForResponse(snapshot);
    release.resolve();
    expect(await (await late).finished()).toBeNull();
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await expect(reload(page)).toBeVisible();
    await expect(input(page)).toHaveCount(0);
    expect(await page.evaluate(() => "__nsweb" in window)).toBe(false);
    expect(counts).toMatchObject({ documents: 1, completions: 0 });
  } finally {
    release.resolve();
  }
});

test("an inventory retry after session expiry waits for a new session before boot", async ({ page }) => {
  await page.clock.install();
  const counts = trackSetup(page);
  await page.route("**/p/*/site-forms.json", route => route.fulfill({ status: 503 }), { times: 1 });
  await openReport(page);
  await expect(retry(page)).toBeVisible();
  expect(counts.manifests).toBe(1);
  await page.route(SESSION, route => route.fulfill({ status: 503 }));
  await page.clock.fastForward(2 * 60 * 60_000 + 1_000);
  await expect.poll(() => counts.sessions).toBe(2);
  await retry(page).click();
  await expect.poll(() => counts.sessions).toBe(3);
  await expect(page.getByTestId("free-banner")).toBeVisible();
  expect(counts.manifests).toBe(1);
  await expect(input(page)).toHaveCount(0);
  await expect(score(page)).toHaveText("62");
});
