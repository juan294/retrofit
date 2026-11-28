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

## Deviations

- Phase 1 listed the declaration selector inside the crawler. Phase 2 needs identical selection for report evidence. The selector is shared in `src/lib/fetch/sitemap.ts:6`. Credential-bearing and oversized addresses cannot be stored as public probe URLs and are skipped.

- A phase 2 build that emitted v2 while the public decoder still rejected v2 would break the existing browser and bridge checks. The decoder now accepts both versions in phase 2. The ready-report API assertion moved with the version change. Both new expectations failed on the phase 1 candidate. The descriptions and cache policy remain phase 3 work. JavaScript already loaded from an earlier release needs a reload to recognize v2.
- The client report imports fix hints. A small shared definitions module keeps the crawler, HTML parser and Node dependencies outside that client import path.

- The owner failure message says no owner has both required fields. This covers a record with a name but no address or URL. The existing snapshot stores at most 64 characters of the language attribute, so the scorer tests the retained value.
- The implementation overlay `.rpi/project/rpi-implement.md` is absent. No workflow override applies.
- The plan classified two publication assertions as historic data. Their helpers at `tests/publish/setup.ts:28` and `tests/publish/setup.ts:66` score the supplied snapshots live. At `b3b9e84` both failed with expected v1 and received v2 in unit and coverage runs. The network suite also recorded the new personal site's stable preview digest, changing a tracked input during the gate. The repaired candidate pins that digest and expects v2 in the two live-score tests. The initial failed receipt is preserved under `phase-2/`, with the repaired run under `phase-2-repaired/`.
