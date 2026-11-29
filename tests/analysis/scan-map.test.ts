import { expect, it } from "vitest";
import { EMPTY_SCAN_MAP, recordScanTarget, scanTarget } from "@/components/analysis/scan-map";

it("only opens branches for work the crawler actually reports", () => {
  expect(scanTarget(null)).toBeNull();
  for (const [status, step] of [["queued", "queued"], ["ready", "ready"], ["crawling", "joined"], ["crawling", "home"], ["crawling", "unknown"]] as const) {
    expect(scanTarget({ status, step })).toBeNull();
  }
  expect(scanTarget({ status: "crawling", step: "probes" })).toEqual({ branch: "files" });
  expect(scanTarget({ status: "crawling", step: "probe network" })).toEqual({ branch: "files", label: "Agent network" });
});

it("grows from observed file and page steps, without filling in skipped polls or duplicating repeat polls", () => {
  const observe = (map: typeof EMPTY_SCAN_MAP, step: string) => recordScanTarget(map, scanTarget({ status: "crawling", step }));
  const files = observe(EMPTY_SCAN_MAP, "probe /robots.txt");
  expect(observe(files, "probe /robots.txt")).toBe(files);
  const pages = observe(observe(files, "page 2"), "page 8");
  expect(pages).toEqual({ files: ["robots.txt"], pages: ["Page 2", "Page 8"] });
  expect(recordScanTarget(pages, null)).toBe(pages);
});

it("keeps the site files branch when the next poll skips directly to a linked page", () => {
  const files = recordScanTarget(EMPTY_SCAN_MAP, scanTarget({ status: "crawling", step: "probes" }));
  const pages = recordScanTarget(files, scanTarget({ status: "crawling", step: "page 3" }));
  expect(pages.files).toEqual([]);
  expect(EMPTY_SCAN_MAP.files).toBeUndefined();
  expect(pages.pages).toEqual(["Page 3"]);
});

it("keeps a bounded window of page labels on long crawls", () => {
  let map = EMPTY_SCAN_MAP;
  for (let page = 2; page <= 10; page++) {
    map = recordScanTarget(map, scanTarget({ status: "crawling", step: `page ${page}` }));
  }
  expect(map.pageOffset).toEqual(1);
  expect(map.pages).toEqual(["Page 7", "Page 8", "Page 9", "Page 10"]);
});
