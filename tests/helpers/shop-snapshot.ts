import { extractPage } from "@/lib/fetch/extract";
import { mergeRecords, validateSnapshot } from "@/lib/snapshot/types";
import { snapshotOf } from "./agent-snapshot";

/** Synthetic product catalogue used in the performance audit. */
export function shopSnapshot(count: number) {
  const base = snapshotOf("shop.example.com", "2026-12-20T01:00:00.000Z");
  const list = JSON.stringify({
    "@type": "ItemList",
    itemListElement: Array.from({ length: count }, (_, i) => ({ "@type": "Product", name: "T-shirt", sku: String(i) })),
  });
  const html = `<main>Shop</main><script type="application/ld+json">${list}</script>`;
  const page = extractPage({ url: base.source, headers: {}, html });
  const pages = [{ ...page, status: 200, truncated: false }];
  return validateSnapshot({ ...base, pages, records: mergeRecords(pages) });
}
