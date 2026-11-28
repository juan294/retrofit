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

## Deviations

- Phase 1 listed the declaration selector inside the crawler. Phase 2 needs identical selection for report evidence. The selector is shared in `src/lib/fetch/sitemap.ts:6`. Credential-bearing and oversized addresses cannot be stored as public probe URLs and are skipped.
