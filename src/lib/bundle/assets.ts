import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { BUNDLE_BRIDGE_ASSETS, FORM_ASSET_DIR, FORM_ASSETS, WIDGET_STYLESHEET } from "@/lib/generate/site-assets";
import { BUNDLE_FONTS } from "./font-assets";
import { prepareZipData } from "./zip";

async function asset(name: string, file: string) {
  const bytes = await readFile(file);
  return { path: name, bytes, prepared: prepareZipData(bytes) };
}

async function readAssets() {
  const runtime = path.join(process.cwd(), "public/runtime");
  const files = await readdir(runtime, { recursive: true, withFileTypes: true });
  const runtimeFiles = files.filter(file => file.isFile()).map(file => {
    const diskPath = path.join(file.parentPath, file.name);
    const relative = path.relative(runtime, diskPath).split(path.sep).join("/");
    return asset("runtime/" + relative, diskPath);
  });
  const assets = await Promise.all([
    ...runtimeFiles,
    ...FORM_ASSETS.map(name => asset(name, path.join(process.cwd(), "public", FORM_ASSET_DIR, name))),
    ...BUNDLE_BRIDGE_ASSETS.map(name => asset(`bridge/${name}`, path.join(process.cwd(), "public", FORM_ASSET_DIR, name))),
    asset("content-actions.js", path.join(process.cwd(), "public/preview-assets/content-actions.js")),
    asset("bridge/action-bridge.html", path.join(process.cwd(), "public/preview-assets/bridge/action-bridge.html")),
    asset("assistant/assistant.css", path.join(process.cwd(), "tools/agentic-web/templates/assistant.css")),
    ...[WIDGET_STYLESHEET, "retrofit-assistant.css"].map(name => asset(`assistant/${name}`, path.join(process.cwd(), "public", FORM_ASSET_DIR, name))),
    // next.config.ts traces these exact package files. Inferring this dynamic join would include the entire project.
    ...BUNDLE_FONTS.map(([name, source]) => asset(`assistant/fonts/${name}`, path.join(/* turbopackIgnore: true */ process.cwd(), source))),
    // Retrofit's icons in place of the runtime's emoji; site.js starts them before the runtime boots.
    asset("assistant/runtime-icons.js", path.join(process.cwd(), "public/brand/runtime-icons.js")),
  ]);
  return assets.sort((a, b) => a.path.localeCompare(b.path, "en"));
}

let cached: ReturnType<typeof readAssets> | undefined;

/** Concurrent downloads share one load. A failed read can be retried by the next request. */
export function bundleAssets() {
  return cached ??= readAssets().catch(error => {
    cached = undefined;
    throw error;
  });
}

export function bundleDemoAiAsset() {
  const name = "demo-ai.js";
  return asset(name, path.join(process.cwd(), "public", FORM_ASSET_DIR, name));
}
