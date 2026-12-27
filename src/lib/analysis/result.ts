import type { Config } from "@/lib/config";
import { generateNetwork, GenerationFailed } from "@/lib/generate/network";
import { readyAnalysis, reportBody, type AnalysisView } from "./record";

/** The private page and the full status endpoint must agree on both the score and the download. */
export function fullResult(view: AnalysisView, config: Pick<Config, "crawlCacheTtlS">) {
  const ready = readyAnalysis(view);
  if (!ready) return { report: null, bundleReady: false };
  const report = reportBody(ready.score, ready.readyAt, config);
  try {
    generateNetwork({ snapshot: ready.snapshot, target: "bundle" });
    return { report, bundleReady: true };
  } catch (error) {
    if (error instanceof GenerationFailed) return { report, bundleReady: false };
    throw error;
  }
}
