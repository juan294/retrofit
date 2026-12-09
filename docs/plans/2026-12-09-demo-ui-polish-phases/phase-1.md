# Phase 1: full-screen score view

Plan: `docs/plans/2026-12-09-demo-ui-polish.md`. Entry: `develop` at or after `9534c1b`, clean; a worktree under `/Users/juan/code/retrofit-worktrees/demo-ui-polish`, branch `work/demo-ui-polish`. Read `node_modules/next/dist/docs/` for route segments, `generateMetadata` and `notFound` before writing code (`AGENTS.md`).

## Goal

`/s/<host>/score` shows the published score of a site, centred in the window and scaled from a 320 px phone to 3008 × 1692, in the Field Inspection design. It is the film's "now my site is so much better" shot (D3).

## Changes (one owner)

### 1. Shared published read (owns `src/app/s/[host]/load.ts`, `src/app/s/[host]/page.tsx`)

Move the per-request `load` (`src/app/s/[host]/page.tsx:20`) into `load.ts` so the report and the score view share it. Add one link on the report, after the "published by" line (`page.tsx:43-46`): "Show the score full screen", to `/s/<host>/score`. Keep every existing id, test id, heading and link.

### 2. Score view route (owns new `src/app/s/[host]/score/page.tsx`, new `src/components/publish/ScoreCertificate.tsx`, new `src/lib/site/score-view-texts.ts`)

```
@ ScoreViewPage({ host }) -> page
ctx: readPublishedPage (src/lib/publish/page.ts), PageShell parts, ui/Surface (Panel, MonoLabel, Stamp)
pre: host is the raw path segment; untrusted
do:
  1. lookup the published read through the shared load (one read per request)
  2. compute passed and checked from report.checks (same rule as ScoreReport.tsx: groupPoints, result "pass")
  3. emit the certificate: label, host, score, checks line, stamp, saved date, report link
br: no published site -> notFound() (parent not-found.tsx); score null -> "No score"
fail: account data outage -> throw (parent error.tsx with "Try again")
```

- Composition: a full-viewport `<main class="fi-score-view">` (`min-block-size: 100dvh`, `container: score-view / size`). A slim top row carries the Retrofit wordmark link home and the mono label "Form R-03 · Public record" (E7). The centre is a raised accent panel (`Panel raised fi-on-accent`, 3 px ink border, 8 px hard shadow) with: mono "Agent readiness of"; the host (`PublishedHost`); the score as `71 / 100` in the display face with `data-testid="score-total"`; "10 of 15 checks passed." with `data-testid="score-passed"`; the "Inspected" stamp with the score version; "Published by the verified owner of <host>. Saved on <date>." (reuse `PUBLISHED_PAGE_TEXT.publishedBy`); a link "See the full report" to `/s/<host>`. A hazard stripe closes the bottom edge.
- Sizing: the score uses `font-size: clamp(96px, min(30cqi, 38cqb), 960px)` with `font-stretch: 62%`, weight 900, line height 0.85, `overflow-wrap: normal`, `white-space: nowrap`. The host uses `overflow-wrap: anywhere` only on the host element (a long host must wrap, never overflow), and display headings keep `overflow-wrap: break-word` (Field Inspection wrap rule). Motion (the stamp entry) stops under `prefers-reduced-motion: reduce`.
- Styles: a new `fi-score-view` section in `src/app/globals.css` with tokens only (Field Inspection D4; no hex outside `:root`).
- Metadata: title "<host> score · Retrofit", `robots: { index: false }`, `alternates.canonical` = `publishedUrl(publicOrigin, host)`. Unpublished: the report's not-found title. Outage: the unavailable title with `index: false`.
- Texts: `SCORE_VIEW_TEXT` in the new module (`fullScreen: "Show the score full screen"`, `fullReport: "See the full report"`, `metaTitle`, `noScore: "No score"`). The existing text modules do not change.

## Tests (write first)

- `tests/publish/score-view.test.ts` (unit, render): a published report gives the host, `71`, "/ 100", "10 of 15 checks passed." and both links; `score: null` gives "No score" and the report link; metadata has `index: false` and the canonical report URL.
- `e2e/score-view.spec.ts` (uses `e2e/support/publish.ts`):
  - an owner publishes; a visitor without cookies opens the report, follows "Show the score full screen" and sees the same score as `score-total` on the report;
  - at 390 × 844, 1440 × 900 and 3008 × 1692: no scroll in either direction (`scrollWidth <= innerWidth`, `scrollHeight <= innerHeight`); the panel's centre is within 2 px of the viewport's horizontal centre and within 8% of its height from the vertical centre; the score's computed font size at 3008 × 1692 is at least 1.8 times the size at 1440 × 900;
  - at 320 × 640: no sideways scroll; the score, host and both links are visible (vertical scroll is allowed);
  - unknown and differently written hosts answer 404 with "No published agent here" and "Analyze a site";
  - with the account data outage helper, the view answers 5xx with "Temporarily unavailable", and "Try again" shows the score after the outage ends;
  - with `**/*.woff2` aborted, no sideways scroll at 320 and 3008, and the score is visible;
  - the published agent files still answer under `/s/<host>/` (`agent-manifest.json` 200 with JSON);
  - text contrast of the panel's texts is at least 4.5:1 (reuse the helper of `e2e/preview-theme.spec.ts`).
- Existing `e2e/publish.spec.ts`, `e2e/demo-arc.spec.ts` and `tests/security/proxy-matcher.test.ts` pass unchanged.

## Verification

`python3 .rpi/scripts/rpi-verify.py` on the committed phase candidate; `node tools/release/analyze-evidence.mjs <commit>`. Screenshots of the view at 390 × 844, 1440 × 900 and 3008 × 1692 (full page, device scale 1) into `.local/design/demo-ui-polish/shots/score-*.png`. Resources: the gate's own; record any manual server's port and pid and stop it.

## Acceptance (Juan)

Open the three screenshots and accept the composition for the film. Name any change to the wording or the panel before Phase 2 starts.
