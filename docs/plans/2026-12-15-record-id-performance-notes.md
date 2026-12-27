# Record ID performance implementation

[2026-12-15-record-id-performance.md](2026-12-15-record-id-performance.md) has one phase. Juan approved all phases, local integration into `develop` and removal of the task branch. The [production deployment](#production-deployment-of-v071) had separate approval.

## Phase 1

- [x] Reproduce the performance failure with the frozen source and verify the preservation cases.
- [x] Index occupied suffixes within a page and preserve explicit IDs and duplicate handling.
- [x] Check paired performance, stored and served records, recovery and deliberate wrong edits.
- [x] Complete independent review, repair, simplification and focused verification.

The implementation and tests are in `8cb435a825aa6e7b70963ee60ffccc01d5c059f3` on local branch `perf/record-ids-317db34` from `317db34f7f4b6dbbc117b42fe61416753050067e` in `/Users/juan/code/retrofit`. Codex owns implementation and integration. The optional overlay `.rpi/project/rpi-implement.md` was absent. No overrides applied.

The only application change is in `src/lib/fetch/extract.ts:496-548`. A group starts when a generated base first collides with different content. Each subsequent visit skips the occupied prefix and checks exact content equality. Explicit IDs beyond a gap remain invisible until the gap closes. A page retains one extra set entry per distinct examined suffix content. The builder is local to one extraction. Neither snapshots nor subsequent pages retain its index.

## Measurements

The implementation run used Node 24.24.0 and pnpm 12.15.0. The comparison imported the frozen blob `7decf8592f9f1276f0bce9fecd594176a59f6060` and candidate blob `d23fad4c323e12303e01d18baf704329a3d22aa2` in one process. Two identical baseline runs failed the 10× assertion as intended (0.98× and 1.02×). The implementation run compared complete serialized pages for eight fixed collision sequences, 250 seeded mixes and all nine timed workloads. Reproduce with the commands in the plan. Values below are medians of nine alternating measurements after two warmup rounds.

| Products | Variants per name | Baseline ms | Candidate ms | Baseline / candidate |
| ---: | ---: | ---: | ---: | ---: |
| 20 | 1 | 0.163 | 0.197 | 0.83× |
| 1,000 | 1 | 3.072 | 2.984 | 1.03× |
| 100 | 100 | 1.439 | 0.293 | 4.90× |
| 500 | 500 | 30.341 | 1.369 | 22.16× |
| 1,000 | 1,000 | 132.594 | 3.248 | 40.82× |
| 2,000 | 2,000 | 479.154 | 5.712 | 83.89× |
| 1,000 | 10 | 3.874 | 2.798 | 1.38× |
| 1,000 | 100 | 14.725 | 3.869 | 3.81× |
| 1,000 | 250 | 39.577 | 3.843 | 10.30× |

Both relative budgets passed. The smallest distinct-name case took 0.034 ms longer. This synthetic measurement does not establish a typical visitor speedup. Network waits and model calls are unchanged.

## Review and evidence

The local evidence directory is `.local/runs/record-ids-317db34/`. The reviewed implementation diff from the base has SHA-256 `18ab7facfce181eede6ba451d887692838436bbef9edd93cbeb3bdecc5b30438`. Feynman performed a read-only review of the diff and source, checked the repairs and approved the final median reuse. The review used no services. The implementation dispatch check passed for this digest.

| Finding | Disposition |
| --- | --- |
| R1 | Preserved the first free suffix even when a later explicit ID has identical content. See `tests/fetch/extract.test.ts:404-415`. |
| R2 | Enforced 10× and the 1.25 cost limit for 1,000 distinct names in `tests/bench/record-ids.compare.ts:77-87`. |
| R3 | Confirmed the single production caller at `src/lib/fetch/crawl.ts:79` and repeated the source sweep. Checked real preview, ZIP, public content and tool results at `tests/snapshot/record-ids.test.ts:52-126`. |
| RID-01 (QA-M1) | Replaced the pre-extraction redirect case with an invalid record injected after extraction. The real validator rejects it. A new read restores both expected IDs and SKUs (`tests/snapshot/record-ids.test.ts:129-171`). |
| RID-02 (QA-M2) | Expired the lease before the ready write and verified a different job reached ready with correct records (`tests/snapshot/record-ids.test.ts:150-171`). |
| RID-03 (QA-M3) | Shared one explicit ID across two collections and checked a fresh base after noindex (`tests/fetch/extract.test.ts:417-437`). |

The simplify pass retained existing fixture, account, preview and snapshot helpers. The independent ID expectations remain separate from production logic. The first-gap rule stays beside the cursor. The only simplify edit reused two medians in `tests/bench/record-ids.compare.ts:70-73`. This invalidated the earlier benchmark report. The final rerun covered all affected checks.

Logs `final-0.log` through `final-5.log` record 32 extraction tests, the comparison, 453 related tests, three mutations with successful restorations, typecheck and lint. The wrong edits ignored duplicate suffixes, deduplicated beyond a gap and changed one preview ID. Each failed the intended assertion. The fixture servers closed in their owning tests. The task retains the local logs, isolated copies and ignored benchmark inputs for review. Keep the prior gate evidence under `prior-gate/` and `prior-verification.json`.

## Deviations

- The six sequences in the original harness and the six described in the plan overlap but differ. The comparison runs their union of eight. Default Vitest output hid passing samples, so the comparison enables verbose reporting.
- The initial reader check referred directly to an undeclared field in the vendored JavaScript and triggered a React hook lint rule. Restore the original property descriptor and use a lower-case module alias. Typecheck and lint passed after repair.
- The dispatch validator requires domain and severity prefixes. The first record was rejected for ID syntax. The accepted record retains each original review ID alongside its QA identifier.
- During verification, local `develop` advanced to `2b854e852fc9358762272e554e3ade64966b86e0`. Juan asked to include the Harbor bakery fixes and keep both changelog entries. The integration branch `integrate/record-ids-2b854e8` starts at that tip. The merge preserves the bakery code, tests and Fixed entry and adds the performance entry under Changed. The whole merged tree needs a new gate.
- The shared cc-rpi checkout advanced after the first gate. The installation check then required a local update. Juan authorized a separate tooling commit for Retrofit only. The reviewed installer plan applied 17 operations from cc-rpi 3.0.1 at `e0d2fe86e491e128d0141a611a86f627f00dd754`. The installation check reported healthy with no pending operations. The test selection, thresholds and CI configuration stayed unchanged.

## Integration evidence

The first candidate `a20329eb227f667fb812b784317f8d4efdb7a56f` passed all 15 checks and the evidence analyzer. The first run covered 2,601 unit tests, 125 database tests, three performance tests and 232 browser cases. The database wrapper verified removal. The archived reports are in `.local/runs/record-ids-317db34/gate-1-reports/`.

The combined source passed the paired comparison again. For 1,000 same-name SKUs, the median fell from 118.260 ms to 2.790 ms (42.39×). For 1,000 distinct names it went from 2.959 ms to 2.605 ms (1.14×). The four groups of 250 measured 8.87× on this run. Only the single group of 1,000 has a 10× target. See `.local/runs/record-ids-317db34/integration-bench.log` for all samples.

The merge `b2ebd5fc0168f5faae796e21f3505953206cfb67` passed the 501 focused tests. The full gate passed 14 of 15 checks. The evidence analyzer rejected the commit because `rpi-installation` exited 2. All 232 browser cases completed as expected and the database wrapper verified removal. The private evidence directory retains `verification-2.json`, `analysis-2.log` and `gate-2-reports/`.

After the tooling sync, `7bb28bed9299ca3b2f3f4cacd5f7695f123d80a4` passed all 15 checks. The analyzer accepted all 2,424 required cases. The database wrapper confirmed teardown and lock release. Local `develop` advanced to this commit and both merged task branches were removed. The final integration reports are in `.local/runs/record-ids-317db34/gate-3-reports/`.

## Production deployment of v0.7.1

On 15 December 2026 Juan authorized a backup check, one production push and one run of the 24 live checks. The [release notes](../release/2026-12-15-v0.7.1-notes.md) include both Harbor changes, compatibility limits and accepted issues. The optional project overlay `.rpi/project/rpi-release.md` was absent. No procedure overrides applied.

- The tested merge `c647e123dce94803365b1d4146309a8d695fa362` has first parent `cf1d37f2edfc86a6e86236e0257bee28795aa179` and second parent `914ad84010fa6f3d28d41f2ad5b69b01c47d9e6a`. The [develop run](https://github.com/juan294/retrofit/actions/runs/49491177056) passed before promotion. Source review and the local security checks for both branch comparisons found no actionable issues.
- The detached merge passed all 15 local checks, including 2,601 unit tests, 125 database tests, three performance tests and 232 browser outcomes. The analyzer accepted all 2,424 required cases without exceptions. Statement coverage reached 93.69% and branch coverage reached 87.89%. The gate removed its database and released the test ports.
- The merge benchmark measured 151.694 ms before and 3.978 ms after for 1,000 same-name SKUs (38.14×). The distinct-name case measured 1.02×. These figures apply to synthetic page extraction.
- Supabase reported the 15 December physical backup complete. No migration, Auth change, environment change or bakery reinstall was necessary. The single push to `main` deployed `dpl_Bm2Vd52jbqVspoz348gLraktvMZC` to Retrofit and Harbor. [Main CI](https://github.com/juan294/retrofit/actions/runs/49495238057) passed all 35 steps on the first attempt for this merge. Vercel created no Preview deployment.
- The production analyzer accepted all 24 cases at 09:16 Madrid time. The deployment URL and both aliases matched the same deployment before and after the checks. All 14 browser tests passed on their first attempt, including two live model cases. Five concurrent analyses completed in 15.95 seconds. The sign-in check used the SES simulator.
- Juan authorized one real sign-in email and a read-only check of the existing bakery. The inbox recorded the message at 09:43:47 Madrid time. At 09:44 the browser opened the link and signed in to the expected account. The account showed the verified claim and active publication for `demo-bakery.thecreativetoken.com`. Its badge loaded and the test session signed out.
- At 09:45 the exact account snippet rendered a 202 × 44 badge on the live bakery homepage in an isolated browser. The image showed 71/100 and linked to the [published report](https://retrofit.thecreativetoken.com/s/demo-bakery.thecreativetoken.com), whose score also read 71/100. This used the browser embed method in `e2e/publish.spec.ts:96-105`. None of the four pages checked included the badge before the test. Reloading the homepage removed the test embed. No claim, report, bakery files or settings changed.
- Juan accepted v0.7.1 and authorized its annotated tag and GitHub Release once main CI and the owner checks passed. The [GitHub Release](https://github.com/juan294/retrofit/releases/tag/v0.7.1) went live at 09:50 Madrid time on 15 December. The remote tag resolves to the production merge. The published notes match the approved file byte for byte. Both hosts stayed on the same deployment.

The local evidence is in `.local/release/v0.7.1/`. The production reports are in `.local/evidence/production/dpl_Bm2Vd52jbqVspoz348gLraktvMZC/`. The [rollback procedure](../release/2026-12-15-v0.7.1-notes.md#rollback) targets v0.7.0 deployment `dpl_3pCFWKfDTRxgjceCpt6BvXQPQcR3` and requires Juan’s approval.
