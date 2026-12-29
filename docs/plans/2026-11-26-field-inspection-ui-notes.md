# Field Inspection UI implementation

Juan approved Phase 1 on 2026-11-26 ("commit the plan and /rpi-implement phase 1"). Phases 2 to 4 are not approved. The base is `develop` `9bac51d` (the plan commit, on `474e366`). The implementation branch is `feat/field-inspection-p1` in `/Users/juan/code/retrofit/.local/worktrees/field-inspection-p1`. No project rpi-implement overlay is installed. The handoffs follow 2026-11-26-field-inspection-ui.md.

## Deviations

| Plan said | Found | Chose | Why |
| --- | --- | --- | --- |
| Fluid sizes use the page as a container (`container: page / inline-size`, `cqw`, `@container page (max-width: 760px)`). | The shell is `<body>`, so the container is always the viewport. | Viewport units (`vw`) and `@media (max-width: 760px)`. | The result is the same, and no page behaviour depends on containment. VERIFIED in Chromium 159: a fixed element inside an `inline-size` container still uses the viewport. INFERRED from memory, not tested: older engines applied layout containment, which would trap the runtime's modal and the phone bar of Phase 2. |
| A `SiteHeader` component wraps `SiteNav` and the form label. | The navigation tests need the three links first and in order, also when a page renders `SiteNav` alone. | `PageShell` renders the `<header>`; `SiteNav` takes an optional `form` label and is the bar itself. | The seven pages that still build their own `<main>` get the wordmark and the links in the new look without a change. |
| `PageShell` is the container. | Next.js adds its own elements to `<body>`. | The shell class `fi-shell` is on `<body>` (`src/app/layout.tsx`); `PageShell` is header, children and footer. | Every page, also the not-found and error pages, gets the paper, the fonts and the column from one place. |
| Fonts emit `--font-display` and `--font-mono`. | Tailwind's theme owns `--font-mono`. | `--fi-font-archivo` and `--fi-font-plex` from `next/font/local`; the stylesheet builds `--fi-font-body` and `--fi-font-mono` from them. | No clash with the framework's names. One Archivo face serves body and display text: the width axis makes the difference. |
| D9: only assertions that name the old home `h1` change. | `tests/billing/post.test.ts` compares the whole failure markup of `StatusMessage`, including the old inline colour. | That one assertion now expects the notice markup. The title is unchanged, and the test still fails if the status region is not mounted, the failure is not an alert, or the id and test id are not on the element with the text. | The plan gives `StatusMessage` the notice look; the old string could not stay. |
| Tokens map the old names to the new ones. | The old boxes and buttons also use the utilities `rounded` and `border` (46 and 35 uses), and their buttons set colours inline. | Two unlayered rules square `.rounded` and give `.border` the 3 px line; the disabled-button rule uses `!important`; `[role="alert"]` outside a notice gets an ink bar. Phase 4 removes the first three (added to phase-4.md). | Without them the old pages keep round corners and hairlines until their phase, and a disabled old button keeps its ink fill. |
| The mono family preloads like the display family. | Three mono files, and most pages use one or two. | `preload: false` and no generated fallback face for the mono family. | Each file loads when a text needs it. The generated fallback is a resized Arial, which would stand before the system mono fonts. |
| The home page keeps its own footer until Phase 2. | `SiteFooter` holds the same five links. | The home page renders `SiteFooter` now. | One list of footer links. |

## Phase 1

The token test was written first and failed for 17 of its 19 cases before the stylesheet changed. The browser tests need a build, so their first run was after the implementation; the review below names, for each, the production change that makes it fail.

What exists now: six `--fi-*` tokens and no dark set; Archivo (variable, 90 KB) and IBM Plex Mono (three files of 15 KB) served from the app's own origin; the parts `Button`, `ButtonLink`, `Field`, `Select`, `Panel`, `MonoLabel`, `Stripe`, `Stamp`, `CodeBlock` and `Notice` in `src/components/ui/`; `PageShell`, `SiteFooter` and the restyled `SiteNav` and `SitePage`; `StatusMessage` shows a failure as a notice; the runtime panel takes its colours and font from the `--ns-*` variables with the ink as its primary. Pages that are not moved yet keep their layout and take the new colours, fonts and edges through the old token names.

Independent review (fresh context, read-only) returned CHANGES REQUIRED with eight findings and no blocker. Dispositions:

| ID | Finding | Disposition |
| --- | --- | --- |
| R1 | `.fi-btn` set `cursor: pointer` in a later layer than the disabled cursor. | Resolved: the line is gone, and a token test fails if the class sets a cursor again. |
| R2 | The mono family's generated fallback face (a resized Arial) stood before the system mono fonts; the fallback list was written twice. | Resolved: `adjustFontFallback: false`, one list in `globals.css`, and the blocked-font test reads the second family of the address field. |
| R3 | No versioned record of the deviations; the temporary rules were not in Phase 4's removal list. | Resolved: this file, and phase-4.md "Close" and its test line. |
| R4 | The paper focus ring of ink surfaces reached into the runtime panel. | Resolved: the rule excludes `.runtime-surface`. |
| R5 | With a form label at 760 px or less, the page links lost their push to the far side. | Resolved by a simpler rule: the second link takes `margin-left: auto` in every case. |
| R6 | The contrast cases were arithmetic on pinned constants, and a missing token passed through a fallback. | Resolved: a missing token throws; a new case fails if any rule uses the accent as a text colour outside an ink surface. The contrast table stays, because the plan's criterion 3 names it. |
| R7 | The blocked-font test did not assert the report's `h1`. | Resolved. |
| R8 | `Stripe` took only `className`. | Resolved: it passes other attributes through. |

The second review round found R1 to R8 resolved and approved the phase, with two notes:

| ID | Finding | Disposition |
| --- | --- | --- |
| N1 | The accent-colour case could accept a selector that only excludes the ink, or a list with one part off the ink, and read a comment as a selector. | Resolved: comments are dropped, each part of a list must start with `.fi-on-ink`, and the case proves its own check on a three-rule probe. |
| N2 | With `preload: false` the mono file loads on the home page only because the empty address field shows a placeholder. | Rejected with evidence: "both font families load from Retrofit's own origin" passed after the change, in a focused run and in the gate. A placeholder is rendered text, so the browser loads its font. |

The simplify pass was done in this session without subagents, because the change is small. Applied: one `fits` helper in `e2e/support/layout.ts` for `phone-width.spec.ts` and the new spec; one footer; one navigation rule in place of three; no preload of the mono files. Skipped: the contrast function in `tests/site/design-tokens.test.ts` repeats arithmetic that `e2e/preview-theme.spec.ts` runs inside the browser; the two cannot share code.

Screenshots of `/`, a report, `/pricing` (with a failure notice), `/account` and `/sign-in?link=expired` at 1440 and 390 px are in `/Users/juan/code/retrofit/.local/design/field-inspection/app-shots/phase-1/`. The test that takes them is `/Users/juan/code/retrofit/.local/design/field-inspection/tools/phase-1-shots.spec.ts`; copy it into `e2e/` to run it and remove it afterwards.

### Gate result

The gate ran on `616765011ae7d47e84a7ff8cefe1bbad07c74983` (branch `feat/field-inspection-p1`). 14 of 15 checks passed: whitespace, RPI installation, evidence begin, vendor verify, agent check, peer check, typecheck, lint, 2,279 unit tests, coverage (statements 93.14%, branches 86.91%), build, 3 performance tests, 188 browser tests and the evidence seal. The browser tests include every release-required contrast and 320 px test, with unchanged titles, and the seven new ones.

`db-tests` did not run and exited 4: `supabase start` could not start the disposable `retrofit-gate` stack. Its ports 54731 and 54732 were held by the containers `supabase_kong_chapa-p2fix` and `supabase_db_chapa-p2fix` of another project, created on 2026-11-26 at 12:12 UTC. The gate did not touch them. Its teardown completed, and no `retrofit-gate` container, volume, network or receipt remains. The analyzer therefore rejects the candidate with three reasons, all of them the missing database report.

Phase 1 changes no file under `supabase/`, `src/lib/accounts/` or `tests/db/` (`git diff 9bac51d 6167650 --stat`). That is context, not a replacement for the check. Phase 1 is not accepted until the full gate passes on the candidate with the ports free. The raw log is `/Users/juan/code/retrofit/.local/runs/2026-11-26-field-inspection/gate-p1-6167650.log`.

### Integration

On 2026-11-26 Juan directed: "merge everything to develop and delete all trees and branches". He knew that the database tests had not run. `develop` took two merge commits: `ce39982` (branch `fix/judge-session-notes`, five commits of 2026-11-25 with the judge session repairs and the owner's release decisions) and `f0ca8e2` (Phase 1, branch `feat/field-inspection-p1`). Both merged without a conflict. The worktrees `field-inspection-p1` and `release-decisions` are removed, and the review server that ran from `release-decisions` on port 3009 is stopped. Their ignored evidence and reports are kept in `/Users/juan/code/retrofit/.local/runs/2026-11-26-field-inspection/removed-worktrees/`. The local branches `feat/field-inspection-p1`, `fix/judge-network-limit`, `fix/judge-session-notes`, `fix/release-decisions`, `fix/strix-and-free-ai` and `fix/wave1-ops` are deleted; Git confirmed each as merged. `develop` and `main` remain. Nothing was pushed.

The gate result for the merged `develop` is in the next entry of this file.

### Gate on the merged develop

The gate ran on `develop` `0ae5843`. The result is the same as on the Phase 1 branch: 14 of 15 checks passed (2,284 unit tests, coverage 93.16% statements and 86.92% branches, build, 3 performance tests, 188 browser tests). `db-tests` exited 4 for the same reason: ports 54731 and 54732 of the gate stack were still held by the `chapa-p2fix` containers. Teardown completed; no `retrofit-gate` resource remains. The analyzer rejects `0ae5843` for the missing database report only. Log: `/Users/juan/code/retrofit/.local/runs/2026-11-26-field-inspection/gate-develop-0ae5843.log`.

### For Phase 2

- `e2e/own-site.spec.ts` reads the first `<p>` inside `<main>` on the home page as the intro. The new hero's small label above the headline must not be a `<p>`, or it must come after the intro in the markup.
- The runtime's own corners (chat box, agent list, buttons) are still round: its styles are injected unlayered, so a wrapper rule needs two classes, for example `.runtime-surface .ns-chat`. Phase 2 Unit C owns that.
- No page passes a `form` label to `SitePage` or `SiteNav` yet.
- `Button`, `Field`, `Select`, `Panel`, `MonoLabel`, `Stripe`, `Stamp` and `CodeBlock` have no user yet.

## Phase 2

Phase 2 resumed on 2026-11-29 from `develop` `8ebb1a7`. The homepage now uses the teal inspection layout and the working Retrofit agent. The live report uses a score panel, points by group, evidence rows that open with the keyboard, and a phone bar for the preview and bundle. Saved and published reports use the same rendering for their stored scores and checks. The temporary unit styles were folded into `src/app/globals.css:451`.

### Deviations

- The design called for a position bar and stage list during a crawl. The released full-screen waveform stays as the visual focus, with a Field Inspection heading, the current worker status and the RetrofitBot link. A joined or cached crawl can skip stages. The screen shows the current status and keeps its reduced-motion support (`src/components/analysis/AnalysisView.tsx:61`, `src/components/analysis/scan-steps.ts:4`, `e2e/analyze.spec.ts:21`).
- The mockup showed personal-key controls before chat. The later decision to put chat first takes precedence. Advanced stays below chat and retains the existing key handling (`src/components/preview/AgentPanel.tsx:27`, `e2e/free-path.spec.ts:135`).
- Score v2 changed several rules after the canvas was drawn. Example rows use current definitions. Real reports use the checks and weights stored with each report. Version-specific fix guidance preserves the wording for archived score/v1 rows (`src/components/home/ExampleSheet.tsx:5`, `src/lib/score/group-points.ts:15`, `src/components/analysis/ScoreReport.tsx:76`).
- The three output numbers use ink text with a teal underline fill. This keeps the visual sequence and meets the design's ink contrast rule on paper (`src/app/globals.css:520`).

### Review and verification

The first browser run caught narrow report controls with fallback fonts and a 17 px runtime action disclosure. The independent review also found missing width coverage for the new homepage. The repair allows narrow controls to wrap, constrains the agent grid, makes the runtime action disclosure at least 44 px tall and checks the homepage at 390, 768, 1024 and 1440 px. The independent reviewer approved the repair from source. The follow-up run passed 14 browser tests and captured the requested desktop and phone states. The last visual pass adjusted the form proportions and the line break in the homepage's second heading. It also kept two-line phone actions inside the reserved bar height.

The first full gate at `633d839` found that the decorative footer wordmark intercepted clicks on the Pricing link. The pointer trace names the wordmark as the hit target while the pointer is inside the link. The wordmark no longer receives pointer events (`src/app/globals.css:657`). The investigation also measured a 639 to 834 px jump in the footer when the homepage agent started. The homepage reserves space for the agent when scripting is enabled. The regression test holds startup and compares the footer position at five viewport widths (`src/app/globals.css:601`, `e2e/field-inspection.spec.ts:256`). The first gate also found that the RPI record still named cc-rpi revision `59b9ddc`. The direct reconciliation plan updated the source revision to `d0b36a1` in `.rpi/manifest.json`. Installed components remain at v2.2.1.

The exact commit gate and analyzer output are kept under `.local/runs/2026-11-29-field-inspection-p2/`. Full-page screenshots are in `.local/design/field-inspection/app-shots/phase-2/`. The screenshot script is in `.local/design/field-inspection/tools/phase-2-shots.spec.ts`. Review Phase 2 before starting Phase 3.

## Phase 3

The phase started from `develop` `b866950`. Juan approved continuing through both remaining phases without an intermediate pause. The sign-in screens show the three steps and the existing recovery states. The account uses numbered sections and a sheet for each claim, with a live preview of the published badge. The public report puts the site heading beside the score and keeps the existing key and recovery flows.

- Sign-in headings and messages stay in the existing copy. The sent state keeps the editable address and resend control (`src/components/SignInForm.tsx:45`).
- The public page uses an optional overview header in the shared score report. That places the heading beside the stored score while preserving the layout of the live and saved reports (`src/components/analysis/ScoreReport.tsx:76`).
- The review found a spacing regression below the analysis failure notice. The inline sign-in form gets space below that notice. The integrated review approved the changes, including the POST actions, focus targets and browser key handling.

The new sign-in step test failed on the base and passed with the implementation. The integrated browser run passed the four Phase 3 scenarios, including the response and dimensions of the badge image. The exact gate and screenshots are recorded in `.local/runs/2026-11-29-field-inspection-p3-p4/` and `.local/design/field-inspection/app-shots/phase-3/`.

## Phase 4

The phase started from the verified `develop` commit `c0b21df`. Pricing uses numbered plan sheets and a raised notification form. Judges use the split title and code form. The Bot, legal and conformance pages share the reference layout, and unsubscribe uses the shared notice. The badge uses a 44 px teal and ink design with the existing accessible label and score-only input (`src/lib/badge/svg.ts:7`).

The v0.3.1 icon already matches the plan. Existing tests verify the `/icon.svg` response status and MIME type (`src/app/icon.svg:1`, `e2e/icons.spec.ts:4`). The score API anchor keeps its established position in the v2 copy. The style migration removes the old aliases and utility overrides. The disabled button style takes precedence without `!important` (`src/app/globals.css:1707`, `tests/site/design-tokens.test.ts:114`).

The new badge and migration tests failed on the base and passed after the change. Review and the first integrated browser run caught an extra dollar sign in the plan labels. The corrected labels, viewport matrix and disabled button checks passed on the next build. The release-required test definitions and vendored files have the same content as the base.

The exact gate and its analyzer result are in `.local/runs/2026-11-29-field-inspection-p3-p4/`. The final screenshot set uses 1440 px and 390 px fixture captures in `.local/design/field-inspection/app-shots/final/`. Juan authorized implementation of both phases in sequence. The owner visual comparison and the phone walkthroughs remain open in `.rpi/release-profile.json`.

The first full gate at `335be29` found a 27 px Developer button after the conformance runtime loaded. The trace identified the control, and the focused test reproduced the result after waiting for it. The reference-page stylesheet gives it a 44 px target (`src/app/globals.css:2065`, `e2e/field-inspection.spec.ts:415`). Three consecutive runs passed the viewport matrix and the conformance partner check. `p4-first-gate/` in the evidence directory holds the first failure and trace.

The gallery from `3b6237f` showed the public report splitting the Discoverability label at 390 px. The public score grid now reserves enough width for its group label (`src/app/globals.css:1598`). The regression failed with two text rectangles before the repair. It then passed at all four planned widths, and the published page still fit at 320 px (`e2e/field-inspection.spec.ts:384`, `e2e/phone-width.spec.ts:96`).

## Owner visual review

Juan accepted Field Inspection on desktop and phone on 29 December 2026, with v0.8.0 in production, and asked to close the review. This closes criteria 7 and 8 of the [plan](2026-11-26-field-inspection-ui.md) and the matching gap in `.rpi/release-profile.json`. The record rests on Juan's statement. Juan reported no findings and gave no details of the pages or phone used. The release notes up to v0.8.0 keep the status they had at publication.
