import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, it, vi } from "vitest";
import nextConfig from "../../next.config";
import { bundleAssets } from "@/lib/bundle/assets";

vi.mock("node:fs/promises", { spy: true });

it.each(["/p/**", "/s/**"])("traces the catalog module for %s", route => {
  const patterns = nextConfig.outputFileTracingIncludes?.[route] ?? [];
  expect(patterns.some(pattern => path.matchesGlob("public/site-assets/catalog.js", pattern.replace(/^\.\//, "")))).toBe(true);
});

it("includes every installed bundle dependency outside public in the download route trace", async () => {
  await bundleAssets();
  const inputs = new Set(vi.mocked(readFile).mock.calls
    .map(([file]) => path.relative(process.cwd(), String(file)))
    .filter(file => !file.startsWith("public/")));
  const patterns = nextConfig.outputFileTracingIncludes?.["/p/**"] ?? [];
  expect([...inputs].filter(file => file.endsWith(".woff2"))).toHaveLength(4);
  expect([...inputs].filter(file => file.endsWith("/LICENSE"))).toHaveLength(2);
  expect(inputs.has("tools/agentic-web/templates/assistant.css")).toBe(true);
  for (const input of inputs) {
    expect(patterns.some(pattern => path.matchesGlob(input, pattern.replace(/^\.\//, ""))), input).toBe(true);
  }
});
