import type { AccountData } from "@/lib/accounts/data";
import path from "node:path";
import { isAnalysisId, readAnalysisView } from "@/lib/analysis/record";
import { bundleFiles } from "@/lib/bundle/files";
import { writeZip } from "@/lib/bundle/zip";
import { visitorTexts } from "@/lib/analysis/texts";
import { findOwnedAnalysis, requesterOf } from "@/lib/analysis/owner";
import type { JobDeps } from "@/lib/crawl/jobs";
import { bridgeManifest, EMPTY_LINKS } from "@/lib/generate/agent-json";
import { FORM_ASSET_DIR, FORM_ASSETS } from "@/lib/generate/site-assets";
import { GenerationFailed, generateNetwork, type GeneratedPreview, type NetworkValidator } from "@/lib/generate/network";
import { assetResponse, jsonResponse, respond } from "./agent-response";

export interface PreviewDeps extends JobDeps {
  readonly accounts: AccountData;
  /** Replaces the vendored validator (tests force a failure through it). */
  readonly validate?: NetworkValidator;
  /** Folder holding content-actions.js and bridge/. Defaults to public/preview-assets. */
  readonly assetsDir?: string;
}

const DEFAULT_ASSETS = path.join(process.cwd(), "public", "preview-assets");
const FORM_ASSET_ROOT = path.join(process.cwd(), "public", FORM_ASSET_DIR);
const notFound = () => jsonResponse(404, { error: "not_found" });
const otherBrowser = () => jsonResponse(404, { error: "not_found", message: visitorTexts.otherBrowser });

type Artifact = { kind: "json"; body: unknown } | { kind: "asset"; relative: string; dir?: string };

/** Maps the path segments to one allowed artifact, or null. Exact names only. */
function resolveArtifact(g: GeneratedPreview, segments: readonly string[]): Artifact | null {
  if (segments.length === 1 && segments[0]) {
    const name = segments[0];
    switch (name) {
      case "agent-manifest.json":
        return { kind: "json", body: g.manifest };
      case `${g.networkName}.network.json`:
        return { kind: "json", body: g.network };
      case "site-content.json":
        return { kind: "json", body: g.siteContent };
      case "site-forms.json":
        return { kind: "json", body: g.siteForms };
      case "links.json":
        return { kind: "json", body: EMPTY_LINKS };
      case "content-actions.js":
        return { kind: "asset", relative: "content-actions.js" };
      default:
        return FORM_ASSETS.includes(name) ? { kind: "asset", relative: name, dir: FORM_ASSET_ROOT } : null;
    }
  }
  if (segments.length === 2 && segments[0] === "bridge") {
    if (segments[1] === "agent-manifest.json") return { kind: "json", body: bridgeManifest(g.networkName) };
    if (segments[1] === "action-bridge.html") return { kind: "asset", relative: "bridge/action-bridge.html" };
  }
  return null;
}

/**
 * GET /p/[id]/[...file]: the private preview's artifacts, served only to the
 * analysis owner: its visitor or its attached account (same 404 text for another
 * visitor or account and an unknown id).
 * Expired -> 410 with the expiry text. Not ready, or GenerationFailed -> 404 with
 * the generation text. content-actions.js and bridge/* are read from
 * public/preview-assets and returned at this URL (a rewrite, not a redirect), so
 * content-actions.js finds ./site-content.json next to its own module URL.
 */
export async function handlePreviewFile(request: Request, deps: PreviewDeps, id: string, segments: readonly string[]): Promise<Response> {
  const who = requesterOf(request, deps.config);
  if ((!who.visitorToken && !who.accountToken) || !isAnalysisId(id)) return otherBrowser();
  let generated: GeneratedPreview;
  try {
    const { analysis } = await findOwnedAnalysis(id, who, deps);
    if (!analysis) return otherBrowser();
    const view = await readAnalysisView(deps, analysis);
    if (view.status === "expired") return jsonResponse(410, { error: "expired", message: view.failure?.message ?? visitorTexts.expired(new Date(analysis.expiresAt)) });
    const snapshot = view.analysis.snapshot;
    if (view.status !== "ready" || !snapshot) return jsonResponse(404, { error: "not_ready", message: visitorTexts.generationFailed });
    try {
      if (segments.length === 1 && segments[0] === "bundle.zip") {
        const { topFolder, entries } = await bundleFiles(snapshot, deps.validate, deps.config);
        const response = respond(200, writeZip(entries), "application/zip");
        response.headers.set("content-disposition", `attachment; filename="${topFolder}.zip"`);
        return response;
      }
      generated = generateNetwork({ snapshot, publicOrigin: deps.config.publicOrigin }, { validate: deps.validate });
    } catch (e) {
      if (!(e instanceof GenerationFailed)) throw e;
      console.error("Preview generation failed:", e.message);
      return jsonResponse(404, { error: "generation_failed", message: visitorTexts.generationFailed });
    }
  } catch (e) {
    console.error("GET /p/[id] failed:", e instanceof Error ? e.message : String(e));
    return jsonResponse(503, { error: "unavailable", message: visitorTexts.unavailable });
  }
  const artifact = resolveArtifact(generated, segments);
  if (!artifact) return notFound();
  if (artifact.kind === "json") return jsonResponse(200, artifact.body);
  return (await assetResponse(artifact.dir ?? deps.assetsDir ?? DEFAULT_ASSETS, artifact.relative)) ?? notFound();
}
