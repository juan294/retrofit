# Notes: score/v2

Plan: `docs/plans/2026-11-28-score-v2.md`.

## State

- 2026-11-28: plan written at base `4e28068` (`develop`, local, one commit ahead of `origin/develop`). Owner decisions D1 to D4 taken by Juan the same day. Juan authorized all three phases, local integration into develop and removal of the task worktree.

## Evidence kept from the audit

- Live probe files and the parse script: `/private/tmp/claude-501/-Users-juan-code-retrofit/be23caf0-e49f-4c59-ad62-663d77232603/scratchpad/audit/` (scratch, may be cleared; the findings are restated in the plan's gap table).
- Probe results against `src/lib/score/checks.ts` at `4e28068` (throwaway test, deleted): a declared sitemap answering 404 passed `disc.sitemap`; a nested `worksFor` Organization with `url` passed `data.business`; a Person with `url` and `address` failed it; `lang="!!"` passed; "Email me" to `mailto:`, "Contacto", "Hire me" and "Get in touch" failed `act.task-links`; with no page read, 7 checks were checked and `data.business` was not checked.

## Phase 1

Base `4b44430`, branch `task/score-v2`, worktree `.local/worktrees/score-v2`. Two implementers owned extraction and probing separately. The integration owner reviewed both changes against the phase contract. The extractor shares one threshold across main and article, preserves first-seen link order, and joins bounded labels. The sitemap probe uses the existing fetch guard, robots checks, pacing and budget, including on another origin.

The extractor regressions failed four assertions against the old behavior, then all 23 extractor tests passed. Three declared-sitemap cases failed before the probe changed. All 45 crawl tests passed after implementation. The unchanged-behavior cases passed on the baseline. All five synthetic snapshots captured from develop at `4b44430` round-tripped through the candidate validator. The simplify pass reviewed reuse, quality and efficiency. It retained the shared declaration selector for the scorer and the insertion-ordered link map. No findings remain.

Each gate archives its candidate SHA, verification receipt, sealed reports, database teardown and analyzer output in the canonical checkout under `.local/runs/2026-11-28-score-v2/`. The disposable stack and fixture servers follow the project resource contract.

The gate and analyzer accepted `82b23a8` with all 15 checks. The five existing fixture expectations still passed. Unit tests 2,306, database 125, performance 3, Chromium 190. Coverage was 93.21% statements and 87% branches. The gate confirmed teardown of its disposable database.

## Phase 2

The five old fixtures were reviewed against the rules and markup independently of scorer output. Bakery remains 62/100, SPA 10/92, agentified 93/100 and noindex 22/92 (passed weight over checked weight). Checkout on the hostile site now passes task links, taking it from 36/92 to 40/92, a score of 43. The personal site passes robots, its declared XML sitemap, text, metadata, language, JSON-LD, owner and contact. Offers, hours and form labels are unchecked. Its 48/86 yields 55.

The independent reviewer verified the version decoder, the six hand-derived fixture expectations, and the browser dependency boundary. Review finding P2-GRAPH identified a single-object JSON-LD graph that the first implementation missed. Both the owner and offers assertions failed before the repair. The walker now accepts object and array graphs while excluding unrelated nested entities. All 46 focused scorer and fixture tests passed. All 44 consumer tests passed. Simplify retained the shared definition table, page-local owner lookup and precomputed multilingual word index.

The repaired `d34f72c` gate passed all 15 checks and the evidence analyzer accepted it. Its unit count was 2,322, with 125 database, three performance and 190 Chromium tests. Coverage was 93.34% statements and 87.18% branches.

## Phase 3

Both crawl alias paths now require the current version for a ready report. Focused tests cover concurrent replacement, v2 reuse, expiry, destination aliases, and both quota responses with retry times. The tool and HTTP descriptions publish v2, and the tool still accepts v1. The agent and peer artifacts passed byte checks without regeneration. An archived synthetic report from `4b44430` exercises the save and publish paths, both report views and the badge. The browser suite checks a numeric v2 report and a non-HTML home page with all 16 results and no score.

In a local Chromium session the portfolio scored 60, from 52/86, as predicted. The report identified the Person by name, address and URL, skipped offers, fetched the declared XML sitemap, and found no task link among 27 home links. Its 218 main-text characters exceed the 200-character threshold, so this particular page used the main text. The thin-main fixture exercises the body fallback. This check used port 3012 because the primary development checkout was serving 3009. The task-owned server stopped after the check.

The contract, cache and integration changes passed independent code review. Finding P3-REQUIRED-TITLE was resolved by retaining the release-required test title while verifying the current version in its assertion. The simplify pass kept a single shared version constant in the browser-safe definition module, the existing atomic alias replacement, and one declaration parser across crawl and score.

A separate Chromium run signed into a disposable fixture account on `4b44430`, saved and published the hostile fixture's v1 report, then loaded `45395fa` with those records still present. Both pages retained the same 16 check results, 39/100 and the v1 summary. The badge retained 39/100. A fresh bakery analysis returned 62/100 and a v2 summary. A first harness attempt reopened the account list before client navigation had completed. The repeat used the saved link's actual destination. Before/after observations are in `legacy-browser/` in the task archive. Its fixture servers and temporary checkout were removed.

The complete unit preflight passed 2,332 tests. An initial preflight stalled in the existing synchronous Python ZIP test. The preflight retry passed that test with four workers. Both logs are retained. The full gate uses the project's declared commands and worker settings.

The final handoff is bound to the local integration commit by `phase-3-runtime/commit`, `phase-3-runtime/verification.json` and `phase-3-runtime/analysis.log` in the canonical task archive. Integration uses a fast-forward so the tested commit identity is preserved. This completes the authorized implementation scope when the analyzer accepts that commit.

## Deviations

- Phase 1 listed the declaration selector inside the crawler. Phase 2 needs identical selection for report evidence. The selector is shared in `src/lib/fetch/sitemap.ts:6`. Credential-bearing and oversized addresses cannot be stored as public probe URLs and are skipped.

- A phase 2 build that emitted v2 while the public decoder still rejected v2 would break the existing browser and bridge checks. The decoder now accepts both versions in phase 2. The ready-report API assertion moved with the version change. Both new expectations failed on the phase 1 candidate. The descriptions and cache policy remain phase 3 work. JavaScript already loaded from an earlier release needs a reload to recognize v2.
- The client report imports fix hints. A small shared definitions module keeps the crawler, HTML parser and Node dependencies outside that client import path.

- The owner failure message says no owner has both required fields. This covers a record with a name but no address or URL. The existing snapshot stores at most 64 characters of the language attribute, so the scorer tests the retained value.
- The implementation overlay `.rpi/project/rpi-implement.md` is absent. No workflow override applies.
- The plan classified two publication assertions as historic data. Their helpers at `tests/publish/setup.ts:28` and `tests/publish/setup.ts:66` score the supplied snapshots live. At `b3b9e84` both failed with expected v1 and received v2 in unit and coverage runs. The network suite also recorded the new personal site's stable preview digest, changing a tracked input during the gate. The repaired candidate pins that digest and expects v2 in the two live-score tests. The initial failed receipt is preserved under `phase-2/`, with the repaired run under `phase-2-repaired/`.

- The existing account and report views label a null result “No score”. The established badge contract displays “Agent-ready check” without a number, as pinned in `tests/badge/badge.test.ts:42`. The consumer sweep called for preserving badge behavior.

- At `f1745c7`, all 15 checks passed, including 2,332 unit, 125 database, three performance and 191 Chromium tests. After the fast-forward, the long-running development server on port 3009 still returned v1 and 50. The first migration harness refreshed its cached scorer wiring while preserving its records. An ordinary Next development reload keeps the previous scorer function in the process-wide dependency object at `src/lib/server/runtime.ts:189`. A regression reloads the actual modules in-process and checks scorer identity, configuration and both store adapters. It failed before the fix. Development requests now rebuild that dependency object when the scorer function changes, using the existing configuration and stores. Independent review approved the fix. The frozen-candidate verification follows this repair.

The native cutover passed in Chromium on the same Next development process. A fixture account saved and published the hostile site's 39/100 v1 report on `4b44430`. After checking out `2a0a45e`, the saved page, public page, badge and all original checks still matched. A new analysis of that same host replaced the cached read and returned 43/100 under v2. This run used ordinary hot reload with no test reset of the scorer or backing store. Results are in `legacy-browser-native/after.json`.
