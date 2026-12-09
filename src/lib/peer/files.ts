import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { routerOrigins } from "@/lib/keys/providers";
import { SANDBOX_WORKER_CSP } from "@/lib/security/headers";
import { PEER_SHARED_ASSETS } from "./assets";
import { harborFreeRouter, harborManifest, harborNetwork, type HarborConfig } from "./bakery";
import { isPeerHost } from "./host";

const PAGE = "/index.html";
const CHAT = "/harbor-chat.js";
const TOUR_NETWORK = "/harbor_tours.network.json";
const MANIFEST = "/agent-manifest.json";

/** The exact peer-local files. Only the agent's discovery files get cross-origin reads. */
export const PEER_PUBLIC_FILES: readonly string[] = [
  PAGE,
  CHAT,
  MANIFEST,
  TOUR_NETWORK,
  "/harbor_invalid.network.json",
  "/harbor_loop.network.json",
  "/agent-mcp.json",
  "/.well-known/nsdeploy.json",
  "/.well-known/nsdeploy-agent.json",
];

const PEER_PUBLIC_DIR = join("peers", "demo-harbor", "public");

export interface PeerFile {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const cache = new Map<string, string>();
function readPeerFile(file: string): string {
  let text = cache.get(file);
  if (text === undefined) {
    // Every disk path comes from one of the allowlists, never visitor input.
    text = readFileSync(join(/* turbopackIgnore: true */ process.cwd(), file), "utf8");
    cache.set(file, text);
  }
  return text;
}

function chatCsp(config: HarborConfig, freeRouter: string | null): string {
  const frame = config.demoBakeryOrigin ?? "'none'";
  const connect = ["'self'", ...(freeRouter ? [new URL(freeRouter).origin] : []),
    ...(config.demoBakeryOrigin ? [config.demoBakeryOrigin] : []), ...routerOrigins()];
  return [
    "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    "worker-src 'self'", `connect-src ${[...new Set(connect)].join(" ")}`, `frame-src ${frame}`,
    "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join("; ");
}

const types = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"], [".json", "application/json; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"], [".mjs", "text/javascript; charset=utf-8"],
]);

/** Serve only exact public files on the two Harbor hosts. */
export function peerFile(host: string, pathname: string, config: HarborConfig): PeerFile | null {
  if (!isPeerHost(host, config)) return null;
  const path = PEER_PUBLIC_FILES.includes(pathname) ? join(PEER_PUBLIC_DIR, pathname) : PEER_SHARED_ASSETS.get(pathname);
  if (!path) return null;

  const ext = extname(pathname);
  const headers: Record<string, string> = {
    "content-type": types.get(ext) ?? "text/plain; charset=utf-8",
    "cache-control": "public, max-age=300",
    "x-content-type-options": "nosniff",
  };
  if (pathname === PAGE) headers["content-security-policy"] = chatCsp(config, harborFreeRouter(host, config));
  if (pathname === "/runtime/sandbox-worker.js") headers["content-security-policy"] = SANDBOX_WORKER_CSP;
  if (ext === ".json") headers["access-control-allow-origin"] = "*";

  let body = readPeerFile(path);
  if (pathname === MANIFEST) body = harborManifest(body, config, harborFreeRouter(host, config));
  if (pathname === TOUR_NETWORK) body = harborNetwork(body, config.demoBakeryOrigin);
  return { status: 200, headers, body };
}
