import { readFile, realpath } from "node:fs/promises";
import http from "node:http";
import { Readable } from "node:stream";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { POST as book } from "../../demo-sites/bakery/api/book.js";
import { POST as contact } from "../../demo-sites/bakery/api/contact.js";

const PUBLIC = fileURLToPath(new URL("../../demo-sites/bakery/public/", import.meta.url));
const HOST = "127.0.0.1";
const PORT = 3012;
const MIME_TYPES = new Map([
  [".html", "text/html; charset=utf-8"], [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"], [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"], [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"], [".webp", "image/webp"], [".png", "image/png"], [".txt", "text/plain; charset=utf-8"],
]);

async function fileAt(root, candidate) {
  try {
    const file = await realpath(join(root, candidate));
    if (!file.startsWith(root + sep)) return null;
    return await readFile(file);
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EISDIR"].includes(error.code)) return null;
    throw error;
  }
}

async function serveFile(roots, pathname, rules) {
  const candidate = pathname.endsWith("/") ? pathname + "index.html" : extname(pathname) ? pathname : pathname + ".html";
  for (const root of roots) {
    const body = await fileAt(root, candidate);
    if (!body) continue;
    const headers = { "content-type": MIME_TYPES.get(extname(candidate)) ?? "application/octet-stream" };
    for (const rule of rules) {
      if (rule.source === pathname) {
        for (const { key, value } of rule.headers) headers[key] = value;
      }
    }
    return new Response(body, { headers });
  }
  return new Response("Page not found", { status: 404 });
}

function formHandler(request, url) {
  const handler = url.pathname === "/api/book" ? book : contact;
  if (url.pathname === "/api/newsletter") url.searchParams.set("form", "newsletter");
  return handler(new Request(url, {
    method: "POST",
    headers: request.headers,
    // Required by Node's Request constructor for streaming request bodies.
    body: Readable.toWeb(request),
    duplex: "half",
  }));
}

async function route(request, roots, rules) {
  const url = new URL(request.url, `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);
  if (["/api/book", "/api/contact", "/api/newsletter"].includes(pathname)) {
    if (request.method !== "POST") return new Response("Use POST", { status: 405, headers: { allow: "POST" } });
    url.pathname = pathname;
    return formHandler(request, url);
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Use GET or HEAD", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  if (pathname === "/book") return new Response(null, { status: 307, headers: { location: "/#book" } });
  if (pathname.includes("\\") || pathname.includes("\0") || pathname.split("/").includes("..")) {
    return new Response("Invalid path", { status: 400 });
  }
  return serveFile(roots, pathname, rules);
}

/**
 * Build a disposable fixture server. The caller owns listening and closing it.
 * By default the installed directory is the extracted bundle's site/ folder,
 * next to hosting/vercel-headers.json. Pass hostingConfig for a merged config.
 * @param {{installed?: string, publicDir?: string, hostingConfig?: string}} options
 */
export async function createBakeryServer({ installed, publicDir = PUBLIC, hostingConfig } = {}) {
  const roots = await Promise.all((installed ? [installed, publicDir] : [publicDir]).map(root => realpath(root)));
  const configPath = hostingConfig ?? (installed && join(dirname(installed), "hosting/vercel-headers.json"));
  const rules = configPath ? (JSON.parse(await readFile(configPath, "utf8")).headers ?? []) : [];
  return http.createServer(async (request, response) => {
    try {
      const result = await route(request, roots, rules);
      const body = request.method === "HEAD" || !result.body ? undefined : Buffer.from(await result.arrayBuffer());
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(body);
    } catch (error) {
      response.writeHead(error instanceof URIError ? 400 : 500);
      response.end("Cannot serve bakery fixture");
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    installed: { type: "string" },
    public: { type: "string" },
    headers: { type: "string" },
  } });
  const server = await createBakeryServer({ installed: values.installed, publicDir: values.public, hostingConfig: values.headers });
  server.listen(PORT, HOST, () => console.log(`Open http://${HOST}:${PORT}/ (PID ${process.pid})`));
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      server.close();
      server.closeAllConnections();
    });
  }
}
