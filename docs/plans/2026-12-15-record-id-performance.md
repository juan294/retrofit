# Speed up record ID assignment for product variants

Approved on 2026-12-15 for implementation, local integration into `develop` and cleanup of the task branch. See the [implementation notes](2026-12-15-record-id-performance-notes.md).

## Outcome and limits

Make full HTML extraction at least 10× faster on the measured page with 1,000 different SKUs under one product name. Preserve exactly which records an agent receives, in which order, and what each ID retrieves. This target applies to the elapsed time in milliseconds for a synchronous call to `extractPage`. Network pacing, browser rendering and model response time are outside the measurement.

On `develop` at `317db34f7f4b6dbbc117b42fe61416753050067e`, a named product without a usable explicit ID gets a base derived from its type, name and page URL. The SKU affects the content but does not distinguish the base. Each new variant checks every occupied suffix again (`src/lib/fetch/extract.ts:482`, `src/lib/fetch/extract.ts:503-526`). For 1,000 distinct variants that means 499,500 visits to occupied IDs. The 100-item limit applies to top-level entries. One nested list can contain all the variants (`src/lib/fetch/extract.ts:373-399`, `src/lib/fetch/extract.ts:529-567`, `src/lib/snapshot/types.ts:20`).

Local prototype medians in milliseconds on Node 24.24.0 come from `.local/speed-check/catalog.log:4-76`. They establish feasibility. The frequency of these catalogs on real sites is unknown.

| Synthetic page | Baseline | Prototype | Ratio |
| --- | ---: | ---: | ---: |
| 1,000 distinct names | 4.09 | 3.80 | 1.08× |
| 100 names with 10 variants each | 4.07 | 3.26 | 1.25× |
| 4 names with 250 variants each | 32.78 | 2.63 | 12.47× |
| 1 name with 1,000 variants | 136.45 | 3.06 | 44.62× |
| 1 name with 2,000 variants | 571.43 | 6.43 | 88.92× |

Keep the hash inputs, normalization, field order, explicit ID handling, URL dependency, collection boundaries, traversal, limits and snapshot format. No change to crawl delays, robots requests, caching, scoring, publication policy, ZIP compression, runtime assets or tools. No data migration. A future change to how variants are identified belongs in a separate compatibility decision at `src/lib/fetch/extract.ts:507-518`. Adding the SKU to the hash would change existing IDs.

## Phase 1

**Deliverable.** A page with many variants yields the same usable records in less time. One owner implements and integrates locally after review. Work is sequential because every reader check depends on the same ID assignment.

**Dependencies and ownership.** Begin from the reviewed local integration tree on an isolated local branch or worktree. Use the existing locked dependencies. Change only `src/lib/fetch/extract.ts` in production. Extend `tests/fetch/extract.test.ts` and add `tests/snapshot/record-ids.test.ts` for reader checks. Keep the paired benchmark in `tests/bench/record-ids.compare.ts` with a dedicated `tests/bench/record-ids.config.mts`. The comparison runs explicitly outside the default unit and server performance suites (`vitest.config.mts:16-39`). Keep evidence and the baseline copy under the implementation worktree's ignored `.local/`. Record the result in the plan handoff. No new package, shared fixture, CI change or service.

### 1. Freeze the example and demonstrate the failure

Use a synthetic page at `https://shop.example/` with empty headers and one JSON-LD ItemList. Use Product entries named `T-shirt` with distinct string SKUs. The expected base B is the literal `product-66f609e61572f751`, independently calculated from the first 16 hex characters of SHA-256 over `["Product","T-shirt","https://shop.example/",""]`. Assert literal ordered pairs at the output of `extractPage` before using any other reader. In this table A, C and D are different SKUs. An entry with an explicit ID otherwise has the same fields as its generated counterpart.

| Input in document order | Expected output in insertion order | What it detects |
| --- | --- | --- |
| A, C, C, D, A | B → A, B-2 → C, B-3 → D | A duplicate consumes no suffix, including a duplicate of a suffix |
| A, explicit B-2 for C, C, D | B → A, B-2 → C, B-3 → D | An explicit ID can occupy the next slot |
| Explicit B-3 for C, A, C, D | B-3 → C, B → A, B-2 → C, B-4 → D | The gap before B-3 must be filled even when content matches B-3 |
| A, C, explicit B-2 for D, D | B → A, B-2 → C, B-3 → D | First writer wins even after the index exists |

A counter alone would emit the second C in the first case. A set of all explicit content would lose B-2 in the third. Check these wrong changes independently on a disposable copy and preserve the failed assertions. Add controls for interleaved groups, two collections using the same explicit ID, another page URL, unnamed and overlong-ID fallback, repeated extraction in one process, and a non-product collection with repeated names. Preserve existing checks at `tests/fetch/extract.test.ts:269-284` and `tests/fetch/extract.test.ts:336-359`.

Before the production edit, run the paired comparison below with both sides at baseline. Equality must pass and the 10× assertion must fail. Preserve the command, input identity, raw samples and first failure. A setup failure or a missing output is not evidence of the performance defect.

### 2. Change only the occupied-ID search

Keep the existing per-page contents map authoritative. Within the builder, retain a cursor and a set of exact serialized contents per collection and generated base only when different content collides. Use the existing strings. No shared cache, content digest substitution or exported allocator. Discard state with the page. Extra space is proportional to the occupied prefixes examined. Each suffix in a group is examined at most once as the cursor advances. The expected cost for n variants is linear in n for bounded record size and average constant-time map and set operations.

```text
@ add(collection, type, node, fields) -> append one record or skip
ctx: one builder per page, append-only contents keyed by collection and ID
do:
  1. Form the same clean fields and content string as today.
  2. For a usable explicit ID, skip if occupied, otherwise go to 7 with that ID.
  3. Compute the existing base. If free, go to 7 with the base. If its content matches, skip.
  4. Get the group for this collection and base, initially next = 2 and seen = empty.
  5. If seen contains this content, skip.
  6. Take the next suffix and advance the cursor.
     a. If occupied, add its stored content to seen. Skip on equality, otherwise repeat 6.
     b. If free, add the new content to seen and use this suffix.
  7. Save content under the chosen ID and append the unchanged record exactly once.
fail: no internal retry or partial page reuse. A fresh extraction builds new maps.
```

The cursor covers only a contiguous occupied prefix. Explicit inserts after a gap become visible when the search reaches them. The base is checked separately. Do not retain a suffix as occupied unless the corresponding record exists or is about to be appended synchronously.

### 3. Compare performance and compatibility immediately

Create the comparison before the first baseline run in step 1. Configure a single Vitest file with an explicit include for the comparison and a 120-second test timeout so two slow baseline copies can finish. Use the existing source alias and a separate import for the frozen module. Materialize the baseline with `git show 317db34f7f4b6dbbc117b42fe61416753050067e:src/lib/fetch/extract.ts` in a fresh ignored directory inside the checkout so package resolution works. Have the comparison config do this automatically without overwriting earlier evidence. The expected Git blob is `7decf8592f9f1276f0bce9fecd594176a59f6060`. Load the candidate directly from the working source. Verify the baseline blob and both resolved paths, log the candidate blob, Node version and lockfile digest. Both sides use identical dependencies and snapshot constants. Stop and rebaseline explicitly if those inputs or the extraction source changed before implementation. Do not rely on the ignored prototype to exist in a clean checkout.

Reproduce the original page exactly by concatenating `<main>Shop</main><script type="application/ld+json">`, compact JSON with keys `@type` set to `ItemList` then `itemListElement`, and `</script>`. Each item has keys `@type`, `name`, `sku` in that order. Use `Product`, `T-shirt` and the zero-based decimal index as a string. At 1,000 items check 48,991 ASCII bytes and 1,000 returned products. For grouped controls use `Shirt ` followed by the integer part of index divided by group size.

- Use the same Node process and one worker. Alternate which module runs first by round. Discard two warmup rounds and record nine paired rounds. Time only the complete synchronous extraction with `performance.now()`. Compare the two medians in milliseconds. Prepare input, serialize, validate and assert outside the timer.
- Require baseline median divided by candidate median ≥ 10 for 1,000 same-name SKUs. At 1,000 unique names require candidate median ≤ 1.25 times baseline. This proposed guard allows timing noise while catching a material common-case regression. Record 20 unique names, 100, 500 and 2,000 same-name SKUs and groups of 10, 100 and 250 among 1,000 products. Report each separately. Do not average across workloads.
- Require byte-identical serialized page output on every pair. Check independent record counts, IDs, SKUs and order, then validate the merged snapshot. Repeat the six collision sequences and 250 deterministic mixes from `.local/speed-check/catalog.test.ts:9-17` and `.local/speed-check/catalog.test.ts:40-54`. Preserve the corpus in the tracked comparison. In the table notation use A, C and D with string SKUs 1, 2 and 3. Include all four table cases plus [explicit B for C, A, C, D] and [A, C, explicit B-3 for D, D]. Generate 50 entries per mix with seed 341, unsigned 32-bit recurrence `s = (1664525*s + 1013904223) mod 2^32`, advancing before each draw. Draw SKU modulo 17, suffix index modulo 23 (zero means base, otherwise index plus one), then explicit ID if the draw modulo 5 is below 2.
- Review allocations for both controls. No set per distinct noncolliding name, no retained page references across calls and no growth on repeated duplicates. Check with an allocation profile on repeated pages outside timed runs if retention is uncertain. Stop before reader work on any mismatch, invalid run or missed budget.

### Consumer sweep

The 2026-12-11 local graph gave leads. The TypeScript check on the planning commit found one production call across 359 files. Recheck with these commands from the primary checkout and repeat the source search on the candidate.

```sh
bash /Users/juan/code/archy/scripts/graphify-ctl.sh callers --project-path /Users/juan/code/retrofit --file src/lib/fetch/extract.ts --symbol extractPage --scope production
rg -n 'RecordBuilder|collectRecords|extractPage|crawlSite\(|mergeRecords|toSiteContent|agentSnapshot|\.records\b|get_site_records|site-content\.json' src tests e2e e2e-prod tools public/site-assets public/preview-assets/content-actions.js -g '!tools/agentic-web/**'
```

| Path on the planning commit | Phase 1 proof or exclusion |
| --- | --- |
| `src/lib/fetch/extract.ts:529-568`, `src/lib/fetch/extract.ts:602-615` | One builder covers nested records, room offers, rooms and ordinary collections. Test all paths, including folded offers, noindex and malformed JSON-LD. |
| `src/lib/fetch/crawl.ts:79`, `src/lib/fetch/crawl.ts:127`, `src/lib/fetch/crawl.ts:199-216`, `src/lib/snapshot/types.ts:174-193`, `src/lib/snapshot/types.ts:357-378` | The home and linked pages share the only production caller. Exercise a synthetic two-page crawl, validate page and merged records, and prove that the first page wins on a shared explicit ID. |
| `src/lib/crawl/worker.ts:52-78`, `src/lib/analysis/record.ts:126-141`, `src/lib/crawl/jobs.ts:124-132` | Inspect the stored ready job and the copied analysis after status read. Repeat via a fresh analysis of the cached origin and compare records. Existing snapshots are read without reassignment. |
| `src/lib/snapshot/types.ts:197-203`, `src/lib/snapshot/types.ts:210-259`, `src/lib/generate/forms.ts:220`, `src/lib/generate/network.ts:110-119`, `src/lib/generate/network.ts:195-200`, `src/lib/generate/network.ts:230` | Compare complete records after each projection, preserve the product sample question and records action. Forms consume the page fields. The score checks read JSON-LD directly (`src/lib/score/checks.ts:103-118`), so no separate score or form change. |
| `src/lib/preview/artifacts.ts:36-37`, `src/lib/preview/artifacts.ts:76-82`, `src/lib/bundle/files.ts:30-36`, `src/lib/generate/agent-json.ts:24` | Read private site content and the actual ZIP response as the owner. Extract the single site content member with the zipfile pattern at `tests/preview/bundle-route.test.ts:27`. Check the expected ordered records in each. Retain the wrong-owner denial. |
| `src/lib/publish/publish.ts:81-90`, `src/lib/accounts/memory.ts:452`, `src/lib/accounts/memory.ts:504`, `src/lib/accounts/supabase.ts:418`, `src/lib/accounts/supabase.ts:457-458`, `src/lib/publish/files.ts:35-36`, `src/lib/publish/files.ts:75` | Use the verified-owner fixture and real publish handler as in `tests/publish/setup.ts:51-55` and `tests/publish/publish.test.ts:23-32`, read back stored records and request public site content. Compare arrays by value and order. The database adapter passes the snapshot through. Retain the local DB gate. No hosted writes. |
| `public/preview-assets/content-actions.js:21`, `public/preview-assets/content-actions.js:159-174`, `tests/agent/site-bridge.test.ts:58-71` | Feed each returned document to the vendored action separately. Verify ordered listing, exact suffixed ID lookup, unknown ID then valid lookup, and a record beyond the 50-item list cap. The bridge imports the same module (`public/site-assets/bridge-actions.js:1`). Retain bridge registration and read tests. |
| `tests/fetch/extract.test.ts:9`, `tests/snapshot/types.test.ts:22`, `tests/forms/classify.test.ts:6`, `tests/generate/forms.test.ts:16`, `tests/agent/site-actions.test.ts:178` | All direct test callers. Extend extraction and cover records in the new reader test. Other callers exercise forms or unrelated page fields and run unchanged. |
| `tests/fetch/crawl.test.ts:47`, `tests/helpers/fixture-snapshots.ts:24`, `tests/demo/bakery.test.ts:101`, `tests/publish/setup.ts:22`, `tests/helpers/agent-snapshot.ts:4`, `tests/bundle/oracle.test.ts:63` | Reuse existing patterns for loopback fixtures, saved analyses and published file reads. Keep the shared bakery and release fixtures unchanged. |
| `e2e/support/extra-hostile.ts:34`, `e2e/hostile-output.spec.ts:51`, `e2e/provider-switch.spec.ts:258`, `e2e/privacy.spec.ts:42`, `e2e/publish.spec.ts:248`, `tools/release/required-tests.json:1719` | The helper inserts already formed records. Browser and release checks cover access, loading and registration. Run unchanged. No direct script or browser caller assigns IDs. DNS fixture records are unrelated. |

In the reader test, use one small catalog with a literal expected sequence and a second with at least 51 entries. For a loopback URL with a dynamic port, compute the base independently from the actual URL and the specified hash input. Never derive expected records from the candidate. Keep the port-free literal check in step 1. Use real handlers and the local store. Follow `tests/generate/preview-setup.ts:15-24` with a task-owned ephemeral fixture, close it in a finally block and record teardown. For cached reads use a new visitor and the same origin. For publication use an account with the fixture host verified and the ready analysis attached. Restore action state between cases. A deliberate change to a suffixed ID in one returned document must fail that document's assertion even if the other documents agree.

### Stuck states and recovery

| Condition | Observable outcome and recovery proof |
| --- | --- |
| Duplicate, explicit collision or gap | The agent sees the exact sequence in step 1. Append a distinct SKU after each conflict and verify its next free ID. No retry or overwrite. |
| Invalid JSON-LD or noindex | A malformed script increments the invalid count and the next valid script still contributes records (`src/lib/fetch/extract.ts:379-398`). A noindex page contributes none. Extract a valid page afterward and verify a fresh base. |
| Home extraction or snapshot validation fails | A worker that still owns its lease records failure without a ready snapshot. The visitor sees “Retrofit could not read this site.” and “Retry” (`src/lib/analysis/texts.ts:44`, `src/components/analysis/AnalysisView.tsx:170-198`). Check replacement of a failed job and a successful new read on corrected fixture input (`tests/crawl/jobs.test.ts:49-60`, `tests/crawl/worker.test.ts:27-35`). |
| Linked page fails or worker loses its lease | Assert a failed linked page is skipped and a subsequent valid page still contributes records (`src/lib/fetch/crawl.ts:192-203`). Lease loss must prevent a stale ready write (`src/lib/crawl/worker.ts:43-48`, `src/lib/crawl/worker.ts:71-75`). Retain the takeover check at `tests/crawl/worker.test.ts:85-112` and verify a fresh job completes. |
| Baseline unavailable, noisy timing, wrong output or failed gate | The implementer records the first failure and stops acceptance. Restore matching inputs, isolate the timing run or repair the candidate. Repeat the entire affected comparison, keeping earlier evidence. Never relax the budget or publish a partial result. |

### Automated verification and stop

Run sequentially. Start with the baseline control and preservation tests, then repeat against the edit. The dedicated comparison must enforce the thresholds in step 3. Run the reader checks only after it passes.

```sh
pnpm exec vitest run --project unit tests/fetch/extract.test.ts
pnpm exec vitest run --config tests/bench/record-ids.config.mts --no-file-parallelism
pnpm exec vitest run --project unit --no-file-parallelism tests/snapshot/record-ids.test.ts tests/snapshot/types.test.ts tests/fetch/crawl.test.ts tests/crawl tests/preview tests/publish tests/bundle tests/generate tests/agent/site-bridge.test.ts
```

Complete independent implementation review, repair and simplify. Repeat the focused checks after edits. Commit the reviewed local candidate before the gate. Follow the project resource contract for fixtures and the disposable database. Run the following in order and retain all failures.

```sh
python3 .rpi/scripts/rpi-verify.py
node tools/release/analyze-evidence.mjs "$(git rev-parse HEAD)"
```

Require all declared checks, coverage thresholds, evidence acceptance and verified task service teardown. Record baseline and candidate SHAs, measurements, review findings and dispositions. Integrate only the verified tree locally into `develop` under the project workflow. Reverify if inputs change. Stop for phase acceptance. No manual browser review is needed because output identity, lookup behavior and elapsed time are machine-checkable.

## Planning review and handoff

The planning worktree is `/Users/juan/code/retrofit` on `develop`. HEAD and local `origin/develop` both pointed to the baseline above. The tree was clean before this document. The optional overlay `.rpi/project/rpi-plan.md` is absent. No overrides applied. The vendored consumer is pinned at `05165377aca457381bd41b5c05e7a26cd23e6d74` (`vendor/agentic-web.json:3`). No external specification change is assumed.

- **R1, ID compatibility.** Resolved in the design by indexing only the occupied prefix. The explicit-gap example rules out global content deduplication.
- **R2, timing evidence.** The earlier comparison asserted only a 3× improvement (`.local/speed-check/catalog.test.ts:37`). Its measured medians support the proposed 10× target, but the new check must enforce it against the implementation. The prototype's 25 extraction tests and 250 mixed sequences establish local feasibility only.
- **R3, consumer coverage.** The graph omitted a direct test caller at `tests/agent/site-actions.test.ts:178`. The source sweep includes it. Explicit reader checks close the gap between a correct shared projection and what each route returns.

The local speed investigation owns `.local/speed-check/`. Keep its ignored logs, harness and prototype through implementation review. The earlier bakery fixture closed and this planning pass allocated no services. The prototype patch SHA-256 is `1827d99a759ad1020508d3c127b696a4e56f06c68a2edd1f091651cc45b737d6`. Its applicability was rechecked without applying it. During planning, an independent Node 24 check verified the four literal examples and all 1,000 ordered ID and SKU pairs on both baseline and trial. The first two direct imports failed on TypeScript parameter properties and alias resolution. Enabling TypeScript transformation and resolving the source aliases fixed the diagnostic harness. The implementation comparison uses Vitest to handle both. No implementation candidate existed at planning time. Recheck the branch, source and evidence on resume. This planning handoff predates the implementation approval recorded above. No push, PR, deployment or publication is authorized.
