# Phase 3: consumers and cutover

Plan: `docs/plans/2026-11-28-score-v2.md` (decision D3 and the consumer sweep). Entry: Phase 2 accepted.

## Changes

### Unit 3A `[batch-eligible]`: no reuse of a cached v1 read

Files: `src/lib/crawl/jobs.ts`, `tests/crawl/jobs.test.ts`.

```
@ reusable(job, config, now) -> boolean                 (jobs.ts:123-128)
pre: job.score is the stored report (unknown type)
do:
  1. for a ready job, read job.score.scoreVersion
  2. reuse only when it equals SCORE_VERSION and the job is younger than crawlCacheTtlS
br: crawling and queued jobs -> today's rules
fx: a ready v1 job counts as expired, so the existing replace path (jobs.ts:178-190) starts a new read
risk: the destination alias check (jobs.ts:220) uses the same function, so joins follow the version too
```

Tests (write first):

- A ready job with a `score/v1` report, younger than the cache life, is not reused: the request creates a new job.
- A ready `score/v2` job younger than the cache life is reused (today's behaviour).
- With the site's daily read limit used up, replacing a v1 job answers the existing `daily_limit` failure with its retry time, and no v1 report is returned.

### Unit 3B `[batch-eligible]`: agent-facing texts and the `score_site` tool

Files: `public/site-actions.js`, `src/lib/analysis/texts.ts`, `tests/agent/score-action.test.ts`, `tests/agent/bridge-actions.test.ts`, `tests/api/analyze.test.ts`.

- `public/site-actions.js:17` and `src/lib/analysis/texts.ts:106`: "score/v1" becomes "score/v2" in the published descriptions. Read `.rpi/rules/webmcp.md` first; only the version text changes.
- `public/site-actions.js:96`: accept `scoreVersion` `score/v1` or `score/v2` with 16 checks; any other version still answers `unexpected_response`.
- Tests: `tests/agent/score-action.test.ts:162` keeps refusing an unknown version (for example `score/v9`) and accepts a v2 report; `tests/api/analyze.test.ts:225` expects `score/v2`; the bridge test fixtures that model a live answer use v2.
- `pnpm agent:check` and `pnpm peer:check` pass without a rebuild (the hocon names the field, not the value). If either reports a difference, rebuild with `pnpm agent:build` and record it.

### Unit 3C `[batch-eligible]`: documents and comments

Files: `docs/research/score-tool-contract.md`, `src/lib/accounts/data.ts` (comments at 57, 65, 188, 432), `src/components/analysis/ScoreReport.tsx:14`, `src/lib/site/own-site.ts:2`, `CHANGELOG.md`.

- The contract names score/v2 in its descriptions and E06, and points to the plan's v2 table; `phase-3.md` keeps the v1 table as history.
- Comments that say "score/v1 report" say "score report" (stored bodies can be either version).
- `CHANGELOG.md` `[Unreleased]`: a `Changed` entry that names score/v2, the changed checks in plain words, that stored reports keep their version, and that a site whose home page cannot be read gets no score.

### Integration test (after 3A to 3C)

- A stored v1 saved report and a published v1 page render through `src/lib/api/saved-reports.ts` and `src/lib/publish/publish.ts` with their own summary (naming score/v1) and score; the badge for that host shows the stored score.
- `/api/score` on a fixture site returns `score/v2`; a fixture whose home page is not HTML returns `score: null` with the new summary, and the report page shows it (extend `e2e/analyze.spec.ts` or `e2e/score-api.spec.ts`).

## Automated success criteria

- The full gate: `python3 .rpi/scripts/rpi-verify.py` passes all 15 checks on the integrated commit, and `node tools/release/analyze-evidence.mjs <commit>` accepts it.
- Strix (`bash /Users/juan/code/archy/scripts/strix-scan.sh /Users/juan/code/retrofit`) on the candidate before any push.

## Manual success criteria (Juan)

- On the dev server (`pnpm dev`, port 3009), analyze `https://portfolio.thecreativetoken.com/`. The report says score/v2; `data.business` passes with the Person, `data.offers` is not checked, `read.server-text` counts the body text, `disc.sitemap` passes with the declared URL, `act.task-links` fails (no contact link on the home page). The plan predicts 60; any other number is explained by a rule or recorded as a defect.
- An account with a v1 saved report and a v1 published page still shows both, with "score/v1" in the summary.

## Exit

Notes record the units, the review, the gate and the manual checks. Release follows `rpi-release` with its own authorization; nothing in this plan authorizes a push or a deployment.
