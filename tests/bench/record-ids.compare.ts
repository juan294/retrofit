import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { extractPage, type ExtractInput } from "@/lib/fetch/extract";
import { mergeRecords, validateSnapshot } from "@/lib/snapshot/types";
import { snapshotOf } from "../helpers/agent-snapshot";

const { extractPage: original } = await import(/* @vite-ignore */ process.env.RECORD_ID_BASELINE!) as typeof import("@/lib/fetch/extract");
const url = "https://shop.example/";
const base = "product-66f609e61572f751";
const shirt = (sku: number, id?: string) => ({ "@type": "Product", name: "T-shirt", sku: String(sku), "@id": id });

function page(items: unknown[]): ExtractInput {
  const list = JSON.stringify({ "@type": "ItemList", itemListElement: items });
  return { url, headers: {}, html: `<main>Shop</main><script type="application/ld+json">${list}</script>` };
}

it("matches the frozen extractor for duplicate and interleaved explicit IDs", () => {
  const a = shirt(1), c = shirt(2), d = shirt(3);
  const sequences = [
    [a, c, c, d, a], [a, shirt(2, base + "-2"), c, d], [shirt(2, base + "-3"), a, c, d],
    [a, c, shirt(3, base + "-2"), d], [shirt(2, base), a, c, d], [a, c, shirt(3, base + "-3"), d],
    [a, c, shirt(3, base + "-4"), d], [a, shirt(2, base + "-2"), d, c, a],
  ];
  let seed = 341;
  function draw(limit: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  }
  for (let i = 0; i < 250; i++) {
    sequences.push(Array.from({ length: 50 }, () => {
      const sku = draw(17), n = draw(23);
      return shirt(sku, draw(5) < 2 ? (n ? base + "-" + (n + 1) : base) : undefined);
    }));
  }
  for (const [index, items] of sequences.entries()) {
    const input = page(items);
    expect(JSON.stringify(extractPage(input)), "sequence " + index).toBe(JSON.stringify(original(input)));
  }
});

const median = (samples: number[]) => samples.toSorted((a, b) => a - b)[Math.floor(samples.length / 2)]!;

function measure(size: number, group: number) {
  const items = Array.from({ length: size }, (_, i) => ({
    ...shirt(i), name: group === size ? "T-shirt" : "Shirt " + Math.floor(i / group),
  }));
  const input = page(items);
  if (size === 1000 && group === size) expect(Buffer.byteLength(input.html)).toBe(48_991);
  const expected = items.map(({ name, sku }, i) => {
    const hash = createHash("sha256").update(JSON.stringify(["Product", name, url, ""])).digest("hex").slice(0, 16);
    return ["product-" + hash + (i % group ? "-" + (i % group + 1) : ""), sku];
  });
  const reference = original(input);
  expect(reference.records.products?.map(r => [r.id, r.sku])).toEqual(expected);
  const pages = [{ ...reference, status: 200, truncated: false }];
  validateSnapshot({ ...snapshotOf("shop.example", "2026-12-15T00:00:00Z"), pages, records: mergeRecords(pages) });
  const serialized = JSON.stringify(reference);
  const baseline: number[] = [], candidate: number[] = [];
  const pair = [{ run: original, times: baseline }, { run: extractPage, times: candidate }];
  for (let round = 0; round < 11; round++) {
    for (const { run, times } of pair) {
      const start = performance.now();
      const output = run(input);
      const ms = performance.now() - start;
      expect(JSON.stringify(output)).toBe(serialized);
      if (round >= 2) times.push(ms);
    }
    pair.reverse();
  }
  const baselineMs = median(baseline);
  const candidateMs = median(candidate);
  const ratio = baselineMs / candidateMs;
  console.log(JSON.stringify({ size, group, baseline, candidate, baselineMs, candidateMs, ratio }));
  return ratio;
}

it("speeds up 1,000 variants by at least 10x and bounds the distinct-name cost", () => {
  expect(original).not.toBe(extractPage);
  measure(20, 1);
  const distinct = measure(1000, 1);
  for (const size of [100, 500]) measure(size, size);
  const variants = measure(1000, 1000);
  measure(2000, 2000);
  for (const group of [10, 100, 250]) measure(1000, group);
  expect(variants, "same-name speedup").toBeGreaterThanOrEqual(10);
  expect(distinct, "distinct-name speedup").toBeGreaterThanOrEqual(1 / 1.25);
});
