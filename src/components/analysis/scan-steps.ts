import type { StatusBody } from "@/lib/api/status";

/** Describe the worker's current step. A joined or cached crawl can skip intermediary steps. */
export function scanStepText(status: Pick<StatusBody, "status" | "step"> | null): string {
  if (!status) return "Getting the analysis status";
  if (status.status === "ready") return "Preparing your report";
  if (status.status === "queued") return "Waiting for a free crawler";
  if (status.step === "home" || status.step === "claim") return "Reading the home page";
  if (status.step === "joined") return "Joining a crawl of the same site";
  if (status.step === "probe sitemap") return "Checking the sitemap";
  if (status.step === "probe network") return "Checking the declared agent network";
  if (status.step.startsWith("probe /")) return `Checking ${status.step.slice("probe /".length)}`;
  if (status.step.startsWith("probe")) return "Checking robots.txt, sitemap, llms.txt and agent manifest";
  if (status.step.startsWith("page")) return `Reading linked pages (${status.step})`;
  return "Reading the site";
}
