import { scanStepText } from "@/components/analysis/scan-steps";
import { expect, it } from "vitest";

it.each([
  ["queued", "queued", "Waiting for a free crawler"],
  ["crawling", "home", "Reading the home page"],
  ["crawling", "claim", "Reading the home page"],
  ["crawling", "probes", "Checking robots.txt, sitemap, llms.txt and agent manifest"],
  ["crawling", "probe /agent-manifest.json", "Checking agent-manifest.json"],
  ["crawling", "probe sitemap", "Checking the sitemap"],
  ["crawling", "page 4", "Reading linked pages (page 4)"],
  ["crawling", "joined", "Joining a crawl of the same site"],
  ["crawling", "unknown", "Reading the site"],
  ["ready", "done", "Preparing your report"],
] as const)("reports the live step for %s/%s", (status, step, text) => {
  expect(scanStepText({ status, step })).toBe(text);
});

it("reports that it is waiting for the first status", () => {
  expect(scanStepText(null)).toBe("Getting the analysis status");
});
