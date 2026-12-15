import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

const commit = "317db34f7f4b6dbbc117b42fe61416753050067e";
const source = "src/lib/fetch/extract.ts";
const candidate = realpathSync(source);
const blob = (path: string) => execFileSync("git", ["hash-object", path], { encoding: "utf8" }).trim();

mkdirSync(".local", { recursive: true });
const frozen = join(mkdtempSync(".local/record-ids-"), "extract.ts");
writeFileSync(frozen, execFileSync("git", ["show", commit + ":" + source]));
const baseline = realpathSync(frozen);
const baselineBlob = blob(baseline);
if (baselineBlob !== "7decf8592f9f1276f0bce9fecd594176a59f6060" || candidate === baseline) {
  throw new Error("Expected an independent copy of the approved record ID baseline");
}
console.log({
  baseline, baselineBlob, candidate, candidateBlob: blob(candidate), node: process.version,
  lockSHA256: createHash("sha256").update(readFileSync("pnpm-lock.yaml")).digest("hex"),
});

export default defineConfig({
  resolve: { alias: { "@": realpathSync("src") } },
  test: {
    include: ["tests/bench/record-ids.compare.ts"],
    env: { RECORD_ID_BASELINE: baseline },
    testTimeout: 120_000,
    reporters: ["verbose"],
  },
});
