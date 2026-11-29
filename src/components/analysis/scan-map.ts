import type { StatusBody } from "@/lib/api/status";

export interface ScanMap {
  readonly files?: readonly string[];
  readonly pages?: readonly string[];
}

export const EMPTY_SCAN_MAP: ScanMap = {};

export interface ScanTarget {
  branch: keyof ScanMap;
  label?: string;
}

// The worker reports probe targets and page ordinals, but never a linked page's URL.
const fileLabels = new Map([
  ["probe /robots.txt", "robots.txt"],
  ["probe /agent-manifest.json", "agent-manifest.json"],
  ["probe /llms.txt", "llms.txt"],
  ["probe sitemap", "Sitemap"],
  ["probe network", "Agent network"],
]);

export function scanTarget(status: Pick<StatusBody, "status" | "step"> | null): ScanTarget | null {
  if (status?.status !== "crawling") return null;
  const label = fileLabels.get(status.step);
  if (label) return { branch: "files", label };
  if (status.step === "probes") return { branch: "files" };
  const page = /^page ([1-9]\d*)$/.exec(status.step);
  return page ? { branch: "pages", label: `Page ${page[1]}` } : null;
}

/** Keep each observed file and a small window of recent page reads. A missed poll leaves no node. */
export function recordScanTarget(map: ScanMap, target: ScanTarget | null): ScanMap {
  if (!target) return map;
  const seen = map[target.branch];
  if (!target.label) return seen ? map : { ...map, [target.branch]: [] };
  if (seen?.includes(target.label)) return map;
  const labels = [...(seen ?? []), target.label];
  return { ...map, [target.branch]: target.branch === "pages" ? labels.slice(-4) : labels };
}
