import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "cheerio";
import { loadConfig } from "@/lib/config";
import { AgentNetwork, validateNetwork } from "../../public/runtime/kernel.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PEER_FIXTURE_HOST, PEER_HOST, peerHostRewrite } from "@/lib/peer/host";
import { PEER_PUBLIC_FILES, peerFile } from "@/lib/peer/files";

const on = { fixturesEnabled: true };
const off = { fixturesEnabled: false };
const defaults = loadConfig({ SESSION_SECRET: "x".repeat(32) });
const MAIN_HOSTS = ["retrofit.thecreativetoken.com", "127.0.0.1:3010", "localhost:3010"];
const AGENT_FILES = [
  "/agent-manifest.json",
  "/harbor_tours.network.json",
  "/harbor_invalid.network.json",
  "/harbor_loop.network.json",
  "/agent-mcp.json",
  "/.well-known/nsdeploy.json",
  "/.well-known/nsdeploy-agent.json",
];
const onDisk = (path: string) => readFileSync(join(process.cwd(), "peers/demo-harbor/public", path), "utf8");

type Route = typeof import("@/app/peer/[...path]/route");
async function route(fixtures: boolean): Promise<Route["GET"]> {
  vi.resetModules();
  process.env.RETROFIT_TEST_FIXTURES = fixtures ? "1" : "";
  process.env.SESSION_SECRET = "x".repeat(32);
  return (await import("@/app/peer/[...path]/route")).GET;
}
/** A request as the route sees it after the request hook rewrote it: the Host header is the original one. */
const get = (GET: Route["GET"], host: string, segments: string[]) =>
  GET(new Request(`http://localhost:3010/peer/${segments.join("/")}`, { headers: { host } }), { params: Promise.resolve({ path: segments }) });

describe("peerHostRewrite", () => {
  it("rewrites every path on the peer host to the peer route, and / to index.html", () => {
    expect(peerHostRewrite(PEER_HOST, "/agent-manifest.json", off)).toBe("/peer/agent-manifest.json");
    expect(peerHostRewrite(PEER_HOST, "/harbor_tours.network.json", off)).toBe("/peer/harbor_tours.network.json");
    expect(peerHostRewrite(PEER_HOST, "/", off)).toBe("/peer/index.html");
    // Unknown paths still go to the peer route, which answers 404: the peer host never serves Retrofit's pages.
    expect(peerHostRewrite(PEER_HOST, "/api/health", off)).toBe("/peer/api/health");
    expect(peerHostRewrite(PEER_HOST.toUpperCase(), "/agent-manifest.json", off)).toBe("/peer/agent-manifest.json");
  });

  // Fails if the main host could reach the peer files through the request hook.
  it("never rewrites on the main host", () => {
    for (const host of MAIN_HOSTS) {
      for (const path of ["/", "/agent-manifest.json", "/peer/agent-manifest.json", "/peer/index.html"]) {
        expect(peerHostRewrite(host, path, on), `${host}${path}`).toBeNull();
      }
    }
  });

  it("serves the loopback fixture host only in fixtures mode, and only on its exact port", () => {
    expect(peerHostRewrite(PEER_FIXTURE_HOST, "/agent-manifest.json", off)).toBeNull();
    expect(peerHostRewrite(PEER_FIXTURE_HOST, "/agent-manifest.json", on)).toBe("/peer/agent-manifest.json");
    expect(peerHostRewrite("demo-harbor.fixture.test:3011", "/agent-manifest.json", on)).toBeNull();
    expect(peerHostRewrite(`${PEER_HOST}:8443`, "/agent-manifest.json", on)).toBeNull();
    expect(peerHostRewrite(`evil.${PEER_HOST}`, "/agent-manifest.json", on)).toBeNull();
  });
});

describe("peer route with fixturesEnabled false", () => {
  let GET: Route["GET"];
  beforeEach(async () => {
    GET = await route(false);
  });

  // Peer paths 404 on the main host.
  it("answers 404 on the main host for every peer file", async () => {
    for (const host of [...MAIN_HOSTS, "", PEER_FIXTURE_HOST]) {
      for (const path of ["/index.html", ...AGENT_FILES]) {
        const res = await get(GET, host, path.slice(1).split("/"));
        expect(res.status, `${host}${path}`).toBe(404);
        expect(res.headers.get("access-control-allow-origin"), `${host}${path}`).toBeNull();
        expect(await res.text()).not.toContain("harbor");
      }
    }
  });

  it("serves every public agent file on the peer host with CORS for every origin", async () => {
    for (const path of AGENT_FILES) {
      const res = await get(GET, PEER_HOST, path.slice(1).split("/"));
      expect(res.status, path).toBe(200);
      expect(res.headers.get("access-control-allow-origin"), path).toBe("*");
      expect(res.headers.get("content-type"), path).toBe("application/json; charset=utf-8");
      expect(res.headers.get("x-content-type-options"), path).toBe("nosniff");
      expect(await res.text(), path).toBe(onDisk(path));
    }
  });

  it("serves index.html with its own page CSP: own scripts only, no framing", async () => {
    const res = await get(GET, PEER_HOST, ["index.html"]);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toMatch(/(?:^|; )script-src 'self'(?:;|$)/);
    expect(csp).not.toMatch(/nonce-|unsafe-eval/);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const html = await res.text();
    expect(html).toBe(onDisk("index.html"));
    expect(html).toContain('<script type="module" src="/harbor-chat.js"></script>');
  });

  // Fails if a path outside the allowlist, or a source file next to it, could be read.
  it("refuses traversal, source files and unknown paths", async () => {
    const attempts = [
      ["..", "..", "package.json"],
      ["..", "agent", "harbor_tours.hocon"],
      ["%2e%2e", "package.json"],
      ["..%2fpackage.json"],
      [".well-known", "..", "agent-manifest.json"],
      ["agent", "harbor_tours.hocon"],
      ["harbor_tours.hocon"],
      ["AGENT-MANIFEST.JSON"],
      ["agent-manifest.json", ""],
      ["links.json"],
      ["api", "health"],
      ["index.html", "x"],
      ["runtime/index.js"],
      [".well-known/nsdeploy.json"],
    ];
    for (const segments of attempts) {
      const res = await get(GET, PEER_HOST, segments);
      expect(res.status, segments.join("/")).toBe(404);
      expect(res.headers.get("cache-control"), segments.join("/")).toBe("no-store");
    }
    expect(peerFile(PEER_HOST, "/../package.json", defaults)).toBeNull();
  });

  it("lists exactly the published files, all present on disk", () => {
    expect([...PEER_PUBLIC_FILES].sort()).toEqual(["/index.html", "/harbor-chat.js", ...AGENT_FILES].sort());
    for (const path of PEER_PUBLIC_FILES) expect(onDisk(path).length, path).toBeGreaterThan(0);
  });
});

describe("peer route with fixturesEnabled true", () => {
  let GET: Route["GET"];
  beforeEach(async () => {
    GET = await route(true);
  });
  afterEach(() => {
    process.env.RETROFIT_TEST_FIXTURES = "";
  });

  it("serves the same files on the loopback fixture host and the peer host, and nothing on the main host", async () => {
    for (const host of [PEER_FIXTURE_HOST, PEER_HOST]) {
      const res = await get(GET, host, ["agent-manifest.json"]);
      expect(res.status, host).toBe(200);
      expect(await res.text()).toBe(onDisk("agent-manifest.json"));
    }
    for (const host of MAIN_HOSTS) expect((await get(GET, host, ["agent-manifest.json"])).status, host).toBe(404);
  });
});

describe("Harbor chat and bakery link", () => {
  const local = loadConfig({
    SESSION_SECRET: "x".repeat(32),
    PUBLIC_ORIGIN: "http://127.0.0.1:3010",
    RETROFIT_TEST_FIXTURES: "1",
    DEMO_BAKERY_ORIGIN: "http://127.0.0.1:3012",
    FREE_AI_DEMO_ORIGINS: "http://demo-harbor.fixture.test:3010",
  });
  const bakery = "http://127.0.0.1:3012";
  const ref = bakery + "/site_127_0_0_1_3012";

  it("only allows own scripts on the chat document and bounds peer fetches and frames", () => {
    const page = peerFile(PEER_FIXTURE_HOST, "/index.html", local)!;
    expect(page.body).toContain('<script type="module" src="/harbor-chat.js"></script>');
    expect(page.body).toContain('id="harbor-app"');
    const csp = page.headers["content-security-policy"]!;
    expect(csp).toMatch(/(?:^|; )script-src 'self'(?:;|$)/);
    expect(csp).toMatch(/(?:^|; )frame-src http:\/\/127\.0\.0\.1:3012(?:;|$)/);
    expect(csp.split("; ").find(directive => directive.startsWith("connect-src "))).toBe(
      "connect-src 'self' http://127.0.0.1:3010 http://127.0.0.1:3012 " +
      "https://api.otari.ai https://eu.api.otari.ai https://generativelanguage.googleapis.com " +
      "https://api.groq.com https://openrouter.ai https://api.openai.com https://api.anthropic.com",
    );
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("serves the shared chat stylesheet and composes Harbor's chat and agents", () => {
    const $ = load(peerFile(PEER_FIXTURE_HOST, "/index.html", local)!.body);
    const href = "/site-assets/retrofit-widget.css";
    expect($(`link[rel="stylesheet"][href="${href}"]`)).toHaveLength(1);
    expect($('#harbor-app.rf-widget.rf-quiet-badge > [data-ns-slot="agents"]')).toHaveLength(1);
    const file = peerFile(PEER_FIXTURE_HOST, href, local);
    expect(file?.headers["content-type"]).toBe("text/css; charset=utf-8");
    expect(file?.headers["x-content-type-options"]).toBe("nosniff");
    expect(file?.body).toBe(readFileSync(join("public", href), "utf8"));
    expect(peerFile("127.0.0.1:3010", href, local)).toBeNull();
  });

  it("serves pinned runtime modules and the two Retrofit helpers on the Harbor host only", () => {
    for (const [pathname, diskPath] of [
      ["/runtime/index.js", "public/runtime/index.js"],
      ["/runtime/generated/validation.gen.mjs", "public/runtime/generated/validation.gen.mjs"],
      ["/site-assets/runtime-icons.js", "public/brand/runtime-icons.js"],
      ["/site-assets/demo-ai.js", "public/site-assets/demo-ai.js"],
    ] as const) {
      const file = peerFile(PEER_FIXTURE_HOST, pathname, local)!;
      expect(file.headers["content-type"]).toBe("text/javascript; charset=utf-8");
      expect(file.headers["access-control-allow-origin"]).toBeUndefined();
      expect(file.body).toBe(readFileSync(join(process.cwd(), diskPath), "utf8"));
      expect(peerFile("127.0.0.1:3010", pathname, local)).toBeNull();
    }
    const worker = peerFile(PEER_FIXTURE_HOST, "/runtime/sandbox-worker.js", local)!;
    expect(worker.headers["content-security-policy"]).toMatch(/connect-src 'none'/);
    for (const pathname of ["/runtime/%2e%2e/site-assets/demo-ai.js", "/runtime/engine.js/extra", "/runtime/unknown.js"]) {
      expect(peerFile(PEER_FIXTURE_HOST, pathname, local)).toBeNull();
    }
  });

  it("emits the exact installed bakery ref, consent label and bakery triggers while preserving the conformance fixtures", () => {
    const manifest = JSON.parse(peerFile(PEER_FIXTURE_HOST, "/agent-manifest.json", local)!.body);
    expect(manifest.allowed_peers).toEqual(["https://retrofit.thecreativetoken.com", bakery]);
    expect(manifest.peer_policy.mode).toBe("closed");
    expect(manifest.linking.imports).toEqual([]);
    expect(manifest.llm_router).toMatchObject({
      base_url: "http://127.0.0.1:3010/api/inference/v1",
      byok_router: "https://api.otari.ai/api/v1",
    });
    const network = JSON.parse(peerFile(PEER_FIXTURE_HOST, "/harbor_tours.network.json", local)!.body);
    expect(network.tools[0].tools).toEqual(["tour_specialist", ref]);
    expect(network.link_labels).toEqual({ [ref]: "Larch & Loaf Bakery" });
    expect(network.tools[0].instructions).toMatch(/site_127_0_0_1_3012.*lunch.*coffee/);
    // Questions about the bakery itself, and direct requests to ask it, go to the bakery instead of a link.
    expect(network.tools[0].instructions).toMatch(/site_127_0_0_1_3012[^\n]*opening hours/);
    expect(network.tools[0].instructions).toMatch(/site_127_0_0_1_3012[^\n]*asks you to ask or contact the bakery/);
    expect(network.tools[0].instructions).toContain("For a question, send the visitor's question.");
    expect(network.tools[0].instructions).toContain("If the bakery offers no table action for a table request, or the call fails, give the bakery's page");
    expect(network.tools[0].instructions).not.toContain("If no table action is offered");
    // The wider trigger keeps the privacy and once-per-turn limits for every request.
    expect(network.tools[0].instructions).toContain("Ask only once per turn.");
    expect(network.tools[0].instructions).toContain("In every request, leave out the visitor's name, email address, phone number, home address and any booking code.");
    expect(network.tools[0].instructions).toContain("Never ask for personal details or offer the bakery's form in this chat.");
    expect(network.tools[0].instructions).toContain("the bakery's own window");
    expect(network.tools[0].instructions).toContain(bakery + "/");
    for (const variant of ["/harbor_loop.network.json", "/harbor_invalid.network.json"]) {
      expect(peerFile(PEER_FIXTURE_HOST, variant, local)!.body).toBe(onDisk(variant));
    }
    const validation = validateNetwork(new AgentNetwork(network, "harbor_tours"));
    expect(validation.errors).toEqual([]);
  });

  it("uses the configured HTTPS partner on production and keeps the Harbor free router opt-in", () => {
    const origin = "https://larch-and-loaf.thecreativetoken.com";
    const config = loadConfig({ SESSION_SECRET: "x".repeat(32), DEMO_BAKERY_ORIGIN: origin });
    const manifest = JSON.parse(peerFile(PEER_HOST, "/agent-manifest.json", config)!.body);
    const network = JSON.parse(peerFile(PEER_HOST, "/harbor_tours.network.json", config)!.body);
    const expectedRef = origin + "/site_larch_and_loaf_thecreativetoken_com";
    expect(manifest.allowed_peers).toContain(origin);
    expect(manifest.llm_router.base_url).toBe(manifest.llm_router.byok_router);
    expect(network.tools[0].tools).toContain(expectedRef);
    expect(network.link_labels[expectedRef]).toBe("Larch & Loaf Bakery");
  });

  it("keeps the production link absent and uses direct BYOK with no demo configuration", () => {
    const defaults = loadConfig({ SESSION_SECRET: "x".repeat(32) });
    const manifest = JSON.parse(peerFile(PEER_HOST, "/agent-manifest.json", defaults)!.body);
    expect(manifest.allowed_peers).toEqual(["https://retrofit.thecreativetoken.com"]);
    expect(manifest.llm_router.base_url).toBe(manifest.llm_router.byok_router);
    const network = JSON.parse(peerFile(PEER_HOST, "/harbor_tours.network.json", defaults)!.body);
    expect(network.tools[0].tools).toEqual(["tour_specialist"]);
    expect(peerFile(PEER_HOST, "/index.html", defaults)!.headers["content-security-policy"]).toContain("frame-src 'none'");
  });
});

describe("peer host rewrites before files", () => {
  // Fails if the peer host could reach Retrofit's static files (runtime, bridge, _next) that the request hook skips.
  it("sends every path on the production peer host to the peer route", async () => {
    const { peerRewrites } = await import("@/lib/peer/rewrites");
    const rules = peerRewrites();
    expect(rules).toHaveLength(2);
    for (const r of rules) {
      expect(r.has).toEqual([{ type: "host", value: "demo-harbor.thecreativetoken.com" }]);
      expect(r.destination.startsWith("/peer/")).toBe(true);
    }
    expect(rules.find((r) => r.source === "/:path((?!peer/).+)")?.destination).toBe("/peer/:path");
  });
});
