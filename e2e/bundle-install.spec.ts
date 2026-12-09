import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect } from "./fixtures/csp";
import { analyzeFixture, mockOtari, OTARI } from "./support/agent";
import { expectIconsWithoutEmoji } from "./support/emoji";
import { BAKERY_ORIGIN, analyzeBakery, askForBooking, downloadBakeryBundle, enterBookingDetails, expectPrivateDetails, serveDemoBakery } from "./support/demo-bakery";
import { callerScript } from "./support/caller";
import { HARBOR_ORIGIN } from "./support/partner-bakery";
import { contrastOf } from "./support/contrast";
import { fits } from "./support/layout";
import { resetUpstreamLog, upstreamLog } from "./support/mock-upstream";

// Browser traces can retain in-memory tokens from the inference requests.
test.use({ trace: "off" });

const installed = "http://127.0.0.1:3015";

test("an owner downloads, installs and runs the assistant on its own origin", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await analyzeFixture(page, "bakery.fixture.test");
  const score = await page.getByTestId("score-total").innerText();
  const subject = encodeURIComponent(`Retrofit install for bakery.fixture.test:3011 (score ${score})`);
  await expect(page.getByRole("link", { name: "Email retrofit@thecreativetoken.com" })).toHaveAttribute("href", "mailto:retrofit@thecreativetoken.com?subject=" + subject);
  const downloadLink = page.getByRole("link", { name: "Download the files" });
  await expect(downloadLink).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await downloadLink.click();
  const download = await downloadEvent;
  const name = download.suggestedFilename();
  expect(name).toMatch(/^retrofit-bakery\.fixture\.test-3011-\d{4}-\d{2}-\d{2}\.zip$/);
  const zip = testInfo.outputPath(name);
  await download.saveAs(zip);
  const dir = await mkdtemp(path.join(tmpdir(), "retrofit-installed-site-"));
  try {
    execFileSync("python3", ["-I", "-m", "zipfile", "-e", zip, dir]);
    const site = path.join(dir, name.slice(0, -4), "site");
    // Supply the existing website's home page. The bundle only adds the assistant.
    await writeFile(path.join(site, "index.html"), '<html lang="en"><title>Installed fixture</title><main>Opening hours <a href="/assistant/">Ask us</a></main></html>', { flag: "wx" });
    const listeners = spawnSync("lsof", ["-nP", "-iTCP:3015", "-sTCP:LISTEN"], { encoding: "utf8" });
    expect(listeners.status, listeners.stdout || listeners.stderr).toBe(1);
    const server = spawn(process.execPath, ["tools/agentic-web/scripts/serve_site.mjs", site, "--port", "3015"], { stdio: ["ignore", "pipe", "inherit"] });
    const exited = once(server, "exit");
    try {
      await Promise.race([
        once(server.stdout, "data").then(([line]) => expect(String(line)).toContain("Open " + installed)),
        exited.then(([code]) => { throw new Error("Bundle server exited at startup: " + code); }),
      ]);
      const { networks } = JSON.parse(await readFile(path.join(site, "agent-manifest.json"), "utf8"));
      execFileSync(process.execPath, ["tools/agentic-web/scripts/check_partner.mjs", installed + "/" + networks[0].name], { timeout: 10_000 });
      // The normal analyze route permits this loopback origin in fixtures mode.
      await page.goto("/");
      await page.getByLabel("Your website address").fill(installed);
      await page.getByRole("button", { name: "Score my site" }).click();
      for (const check of ["aw.manifest", "aw.network-valid", "aw.cors"]) {
        await expect(page.getByTestId("check-" + check).locator("strong")).toHaveText("pass", { timeout: 20_000 });
      }

      const router = await mockOtari(page);
      const startup: string[] = [];
      const collect = (request: import("@playwright/test").Request) => {
        if (request.url().startsWith("http")) startup.push(request.url());
      };
      page.on("request", collect);
      await page.goto(installed + "/assistant/");
      await expect(page.getByRole("status")).toContainText("needs your AI provider key");
      const badge = page.locator(".ns-llmbadge");
      await expect(badge).toHaveText("API key required");
      await expect(badge).toBeVisible();
      await page.setViewportSize({ width: 320, height: 640 });
      const settings = page.locator("details.ns-settings[open]");
      await expect(settings.getByPlaceholder("Paste your API key")).toBeVisible();
      await fits(page);
      const bounds = await settings.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
      expect(await settings.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
      await page.evaluate(() => document.fonts.ready);
      page.off("request", collect);
      expect(startup.some(url => url.endsWith(".woff2"))).toBe(true);
      expect(new Set(startup.map(url => new URL(url).origin))).toEqual(new Set([installed]));
      expect(router.modelRequests + router.probes.length + router.bodies.length).toBe(0);
      await page.getByPlaceholder("Paste your API key").fill(OTARI.key);
      await page.getByRole("button", { name: "Save and start" }).click();
      await expect(page.getByRole("status")).toHaveText("Assistant connected to this page.");
      await page.locator("#ns-input").fill("What are your opening hours?");
      await page.locator("#ns-input").press("Enter");
      const answer = page.locator("#ns-msgs").getByText(/Our opening hours are Monday to Friday 7:00 to 18:00/).first();
      await expect(answer).toBeVisible();
      await expect(badge).toHaveClass(/real/);
      await expect(badge).toBeHidden();
      expect(await page.locator("body").innerText()).not.toContain(OTARI.model);
      await expect(page.locator('#ns-msgs a[href^="http://bakery.fixture.test:3011/"]').first()).toBeVisible();
      // The installed assistant runs the icon swapper it ships: the concierge and settings icons, no emoji.
      await expectIconsWithoutEmoji(page.locator("#agent-app"), ["concierge", "tool"]);
      expect(router.bodies.some(body => body.messages.some(m => m.role === "tool" && m.name === "website_search_site_content"))).toBe(true);
    } finally {
      if (server.exitCode === null && server.signalCode === null) server.kill("SIGTERM");
      await exited;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an expired result removes the download and offers a new analysis", async ({ page, request }) => {
  await analyzeFixture(page, "bakery.fixture.test");
  await expect(page.getByRole("link", { name: "Download the files" })).toBeVisible();
  try {
    const clock = await request.post("/test-fixtures/clock", { data: { offsetMs: 8 * 24 * 3600 * 1000 } });
    expect(clock.ok()).toBe(true);
    await page.reload();
    await expect(page.getByRole("button", { name: "Analyze again" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download the files" })).toHaveCount(0);
  } finally {
    const reset = await request.post("/test-fixtures/clock", { data: { offsetMs: 0 } });
    expect(reset.ok()).toBe(true);
  }
});

const bakeryTest = test.extend<{ bakery: Awaited<ReturnType<typeof serveDemoBakery>> }>({
  bakery: async ({ page }, run, testInfo) => {
    const before = await serveDemoBakery();
    const bundle = await (async () => {
      try {
        await analyzeBakery(page);
        return await downloadBakeryBundle(page, testInfo);
      } finally {
        await before.close();
      }
    })();
    try {
      const bakery = await serveDemoBakery({ installed: bundle.installed });
      try {
        await run(bakery);
      } finally {
        await bakery.close();
      }
    } finally {
      await bundle.clean();
    }
  },
});

bakeryTest("the allow-listed bakery assistant uses Retrofit free AI without a visitor key", async ({ page, bakery }) => {
  test.setTimeout(60_000);
  await resetUpstreamLog();
  let sessionStarts = 0;
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/inference/session" && request.method() === "POST") sessionStarts++;
  });
  await page.goto(BAKERY_ORIGIN + "/assistant/");
  await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
  for (let reload = 0; reload < 7; reload++) {
    await page.reload();
    await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
  }
  expect(sessionStarts).toBe(1);
  await expect(page.getByPlaceholder("Paste your API key")).toBeHidden();
  await askForBooking(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Don't send" }).click();
  await expect(page.locator("#ns-msgs")).toContainText("You declined. Nothing was sent.");
  expect(bakery.posts).toEqual([]);
  const chats = (await upstreamLog()).filter(row => row.path === "chat");
  expect(chats).toHaveLength(2);
  expect(chats.every(row => row.authorization === "Bearer otk_server_e2e_only" && row.cookie === "")).toBe(true);
  expectPrivateDetails(chats.flatMap(({ body }) => body ? [body] : []));
});

const assistant = BAKERY_ORIGIN + "/assistant/";
const views = [[320, 640], [390, 844], [768, 1024], [1440, 900], [3008, 1692]] as const;
type Page = import("@playwright/test").Page;

async function assistantViews(page: Page, state: "initial" | "answer" | "dialog") {
  for (const [width, height] of views) {
    await page.setViewportSize({ width, height });
    await fits(page);
    if (width === 3008) {
      const chat = await page.locator(".ns-chat").boundingBox();
      expect(chat!.width).toBeGreaterThanOrEqual(width * 0.6);
      expect(chat!.height).toBeGreaterThanOrEqual(height * 0.5);
      const mount = await page.locator("#agent-app").boundingBox();
      expect(mount!.width).toBeGreaterThanOrEqual(width * 0.8);
      if (state === "initial") {
        await test.info().attach("Recording-size assistant (CSS pixels)", {
          body: JSON.stringify({ mountWidth: mount!.width, chatWidth: chat!.width, chatHeight: chat!.height }),
          contentType: "application/json",
        });
      }
    }
    if ([390, 1440, 3008].includes(width)) {
      if (state !== "dialog") await page.evaluate(() => window.scrollTo(0, 0));
      if (state === "answer") await page.locator("#ns-msgs .ns-msg.bot").last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `.local/design/demo-ui-polish/shots/assistant-${state}-${width}.png`, animations: "disabled" });
    }
  }
}

bakeryTest("the installed assistant uses local fonts, a full-width chat and a reversible Developer trace", async ({ page, bakery }) => {
  test.setTimeout(60_000);
  const fonts = new Map<string, string>();
  page.on("response", response => {
    if (response.url().endsWith(".woff2")) fonts.set(response.url(), response.headers()["content-type"] ?? "");
  });
  await page.goto(assistant);
  await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
  const root = page.locator("#agent-app");
  await expect(root).toHaveCSS("--ns-primary", "#0e0e0e");
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([400, 500, 600].map(weight => document.fonts.load(weight + ' 16px "IBM Plex Mono"')));
    return [...document.fonts].filter(font => font.status === "loaded").map(font => font.family.replaceAll('"', ""));
  });
  expect(loaded.filter(family => family === "Archivo")).toHaveLength(1);
  expect(await page.evaluate(() => document.fonts.check("900 condensed 16px Archivo"))).toBe(true);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("font-stretch", "62%");
  expect(loaded.filter(family => family === "IBM Plex Mono")).toHaveLength(3);
  expect(fonts.size).toBe(4);
  for (const [url, type] of fonts) {
    expect(new URL(url).origin).toBe(BAKERY_ORIGIN);
    expect(type).toBe("font/woff2");
  }
  await assistantViews(page, "initial");

  const developer = root.getByRole("button", { name: "Developer" });
  expect((await developer.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await developer.click();
  await expect(developer).toHaveClass(/\bon\b/);
  await expect(root).toHaveAttribute("data-dev", "true");
  await expect(root.locator(".ns-dev")).toBeVisible();
  await developer.click();
  await expect(developer).not.toHaveClass(/\bon\b/);
  await expect(root).toHaveAttribute("data-dev", "false");
  await expect(root.locator(".ns-agents")).toBeVisible();

  await askForBooking(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toHaveText("Review your booking request");
  await assistantViews(page, "dialog");
  await enterBookingDetails(dialog);
  await dialog.getByRole("button", { name: "Request a table" }).click();
  await expect(root.locator("#ns-msgs")).toContainText("The bakery received your request.");
  const verifiedBadge = root.locator(".ns-llmbadge");
  await expect(verifiedBadge).toHaveClass(/\breal\b/);
  await expect(verifiedBadge).toBeHidden();
  await assistantViews(page, "answer");
  for (const text of await page.locator("#assistant h1, .assistant-notice p, #assistant-status, .ns-title, .ns-msg.user, .ns-msg.bot, .ns-devtoggle").all()) {
    expect((await contrastOf(text)).ratio, await text.innerText()).toBeGreaterThanOrEqual(4.5);
  }
  expect(bakery.posts).toHaveLength(1);
});

bakeryTest("the installed assistant keeps its input at phone and recording widths without fonts", async ({ page, bakery }) => {
  let blocked = 0;
  await page.route("**/*.woff2", route => {
    blocked++;
    return route.abort();
  });
  await page.goto(assistant);
  await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
  await page.evaluate(() => document.fonts.ready);
  expect(blocked).toBeGreaterThan(0);
  for (const [width, height] of [[320, 640], [3008, 1692]] as const) {
    await page.setViewportSize({ width, height });
    await fits(page);
    await expect(page.locator("#ns-input")).toBeVisible();
  }
  expect(bakery.posts).toHaveLength(0);
});

bakeryTest("the installed assistant still sends a message without its Retrofit stylesheets", async ({ page, bakery }) => {
  const blocked = new Set<string>();
  await page.route("**/retrofit-*.css", route => {
    blocked.add(new URL(route.request().url()).pathname);
    return route.abort();
  });
  await page.goto(assistant);
  await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
  expect([...blocked].sort()).toEqual(["/assistant/retrofit-assistant.css", "/assistant/retrofit-widget.css"]);
  await askForBooking(page);
  await page.getByRole("dialog").getByRole("button", { name: "Don't send" }).click();
  await expect(page.locator("#ns-msgs")).toContainText("You declined. Nothing was sent.");
  expect(bakery.posts).toHaveLength(0);
});

test("an installed assistant waits for consent before contacting its configured partner", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await analyzeFixture(page, "bakery.fixture.test");
  const bundle = await downloadBakeryBundle(page, testInfo);
  try {
    // Configure a partner in the owner's extracted network. Normal downloads have no partners.
    const manifestFile = path.join(bundle.installed, "agent-manifest.json");
    const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
    const declaration = manifest.networks[0];
    const networkFile = path.join(bundle.installed, declaration.hocon);
    const network = JSON.parse(await readFile(networkFile, "utf8"));
    network.tools.find((agent: { name: string }) => agent.name === declaration.front_man).tools.push(HARBOR_ORIGIN + "/harbor_tours");
    manifest.allowed_peers.push(HARBOR_ORIGIN);
    await writeFile(networkFile, JSON.stringify(network));
    await writeFile(manifestFile, JSON.stringify(manifest));

    const site = await serveDemoBakery({ installed: bundle.installed });
    try {
      await mockOtari(page, callerScript);
      const contacts: string[] = [];
      page.on("request", r => { if (new URL(r.url()).origin === HARBOR_ORIGIN) contacts.push(r.url()); });
      await page.goto(assistant);
      await page.getByPlaceholder("Paste your API key").fill(OTARI.key);
      await page.getByRole("button", { name: "Save and start" }).click();
      for (const widgetAvailable of [true, false]) {
        if (!widgetAvailable) {
          const failed = page.waitForEvent("requestfailed", r => r.url().endsWith("/retrofit-widget.css"));
          await page.route("**/retrofit-widget.css", r => r.abort());
          await page.reload();
          await failed;
        }
        await expect(page.locator("#assistant-status")).toHaveText("Assistant connected to this page.");
        const input = page.locator("#ns-input");
        await input.fill("call harbor_tours");
        await input.press("Enter");
        const card = page.locator(".ns-consent");
        await expect(card).toContainText(new URL(HARBOR_ORIGIN).host);
        const status = page.locator("#ns-msgs > .ns-turn-status");
        await expect(card).toBeVisible();
        await expect.soft(status).toBeHidden();
        const cardColor = widgetAvailable ? "rgb(38, 239, 233)" : "rgb(255, 251, 235)";
        await expect.soft(card).toHaveCSS("background-color", cardColor);
        expect((await contrastOf(card.getByRole("button", { name: "Decline" }))).ratio).toBeGreaterThanOrEqual(4.5);
        expect(contacts).toEqual([]);
        await card.getByRole("button", { name: "Decline" }).click();
        await expect(page.locator("#ns-msgs")).toContainText("Results:");
        expect(contacts).toEqual([]);
      }
    } finally {
      await site.close();
    }
  } finally {
    await bundle.clean();
  }
});

bakeryTest("the installed assistant can review a booking when only the widget stylesheet fails", async ({ page, bakery }) => {
  const blocked: string[] = [];
  await page.route("**/retrofit-widget.css", route => {
    blocked.push(new URL(route.request().url()).pathname);
    return route.abort();
  });
  const styles = new Map<string, number>();
  page.on("response", response => {
    if (response.url().endsWith(".css")) styles.set(new URL(response.url()).pathname, response.status());
  });
  await page.goto(assistant);
  await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
  expect(blocked).toEqual(["/assistant/retrofit-widget.css"]);
  expect(styles.get("/assistant/retrofit-assistant.css")).toBe(200);
  expect(styles.get("/assistant/assistant.css")).toBe(200);
  await askForBooking(page);
  await page.getByRole("dialog").getByRole("button", { name: "Don't send" }).click();
  await expect(page.locator("#ns-msgs")).toContainText("You declined. Nothing was sent.");
  expect(bakery.posts).toHaveLength(0);
});
