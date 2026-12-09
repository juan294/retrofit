# Plan: demo UI polish (full-screen score, installed assistant, responsive chat)

Date: 2026-12-09. Owner: Juan. Proposed release: v0.7.0. Notes, decisions and phase status: `docs/plans/2026-12-09-demo-ui-polish-notes.md`. Input brief: `docs/agents/2026-12-09-demo-ui-requests-brief.md` (ignored operational report, read in full on 2026-12-09).

## Objective

Make the three screens the film re-records look like one product at any window size, from a 320 px phone to the 3008 × 1692 point recording display:

1. A full-screen score view of a published site, in the Field Inspection design, for the "now my site is so much better" shot (71/100).
2. The installed `/assistant/` page in the Field Inspection design.
3. A chat widget that adapts to the screen and uses the available width, with Harbor's consent card fixed.

The change is presentational. No score rule, action path, consent rule, fixture name or demo fact changes.

## Owner decisions (Juan, 2026-12-09)

- D0: the three requests ship as one release, planned before implementation (brief, "Request and decisions").
- D1, Harbor look: Harbor keeps its own colours and serif headings as a separate business. It gets the shared widget layout fixes and a chat that uses the available width. Harbor does not take the Field Inspection theme.
- D2, assistant header: the model badge shows only for problem states (API key required, mock, error), so no provider or model name is in frame. "Developer" stays as a quiet mono secondary button, because the trace shows the runtime working in the browser.
- D3, score view: `/s/<host>/score`, from the published read, no sign-in, centred and scaled to the window, not indexed, with a canonical link to the report. The public report links to it ("Show the score full screen").

## Decisions made from evidence

| ID | Decision | Evidence |
| --- | --- | --- |
| E1 | One Retrofit-owned widget stylesheet, `public/site-assets/retrofit-widget.css`, with three opt-in classes on the runtime mount: `rf-widget` (layout and wrapping fixes; all three surfaces), `rf-widget-fi` (the Field Inspection theme; hosted app and installed assistant), `rf-quiet-badge` (D2; installed assistant and Harbor). The hosted app's runtime theme moves from `globals.css` into this file. | The hosted app, the installed assistant and Harbor all render the same vendored widget. Today its fixes exist three times or not at all: hosted rules at `src/app/globals.css:368-403` and `:1124-1160`, the vendored template's `#agent-app` fixes at `tools/agentic-web/templates/assistant.css:63-73`, and nothing on Harbor (`peers/demo-harbor/public/index.html:27-32`). The bundle already ships a Retrofit stylesheet with token fallbacks (`public/site-assets/form-dialog.css:8-12`). |
| E2 | Harbor gets an `agents` slot, so the runtime uses its composed layout. | VERIFIED: the runtime uses the composed layout only when both `chat` and `agents` slots exist (`public/runtime/ui.js:340-343`). Harbor has `chat` and `settings` only (`index.html:64-67`), so it gets the fixed `.ns-app` grid with a 220 px minimum rail and an 8 px drag bar (`ui.js:127-131`), and Harbor's `#harbor-app.ns-composed-app` rule (`index.html:28`) never matches. |
| E3 | The consent card fix: the button row wraps, buttons keep one line, the card fills its bubble up to a readable cap, and the domain line may break at any point. | VERIFIED causes: `.ns-consent-actions{display:flex;gap:8px}` has no wrap (`ui.js:178`); `.ns-msg{max-width:85%;white-space:pre-wrap}` (`ui.js:230`) overrides `.ns-consent{max-width:95%}` (`ui.js:174`); `.ns-consent-sub` (`ui.js:176`) sets no `overflow-wrap`, so "demo-bakery.thecreativetoken.com" breaks after the hyphen and the rest runs past the edge. |
| E4 | The installed page keeps shipping the vendored `assistant/assistant.css` unchanged, but loads it into a lower cascade layer (`@import url("assistant.css") layer(template)` at the top of Retrofit's page stylesheet). | The template sets the `--ns-*` theme on `#agent-app` with an id selector (`assistant.css:9-19`), which would beat any class rule. An unlayered rule beats every layered rule, whatever its specificity. `tests/bundle/files.test.ts:34` compares the shipped `assistant.css` byte for byte with the vendored file, and `vendor/agentic-web.json:86` pins it. |
| E5 | Fonts in the bundle: the Archivo variable file and IBM Plex Mono 400, 500 and 600, under `assistant/fonts/`, read from the pinned `@fontsource` packages (5.3.0, OFL-1.1), with each package's `LICENSE` shipped beside them. | The app loads the same four files from `node_modules` (`src/app/fonts.ts:10-34`). `assistant/` is a reserved folder of the installer (`tools/demo/install-bundle.mjs:6`), so the installer needs no change. Sizes 90,104 + 14,708 + 14,888 + 15,620 bytes (VERIFIED with `ls -l`). The README credits only the runtime's licence today (`src/lib/bundle/readme.ts:40`). |
| E6 | D2 also applies to Harbor. | The recording handoff says to keep "provider badges" out of frame (`docs/release/demo-recording-handoff.md:72`). The hosted preview keeps its badge unchanged. |
| E7 | The score view uses the page label "Form R-03 · Public record", the same as the report it belongs to. | Labels R-01 to R-06 are in use (`grep -rhno 'Form [A-Z]-[0-9]*' src`); R-03 is the public record (`src/app/s/[host]/page.tsx:50`). |
| E8 | `/s/<host>/score` is a static route segment beside the agent-file catch-all. | Next.js matches a static segment before a catch-all. `score` is not a published file name (`src/lib/publish/files.ts:24-47`). Phase 1 tests that the agent files still answer. |

## Baseline

- Base: `develop` at `9534c1b`, clean (2026-12-09).
- Production: v0.6.0 (`792d46a`), deployment `dpl_BsMkQSMJk7vqydWWcp3JQTPK7Adr`. The bakery's installed deployment is `dpl_B3sn16JwJfDSGSiMVg3NXj78Vjr7`; the published score is 71/100 (`docs/plans/2026-12-08-agent-acts-demo-notes.md`, "Owner reread").
- Vendored runtime: `cognizant-ai-labs/agentic-web` at `05165377aca457381bd41b5c05e7a26cd23e6d74` (`vendor/agentic-web.json`). This plan reads the vendored copy only and does not re-vendor.
- Design oracle: the Field Inspection specification in `docs/plans/2026-11-26-field-inspection-ui.md` ("Design specification") and the live app styles in `src/app/globals.css`. The canvas has no board for a score view or the installed assistant (`.local/design/field-inspection/mockups/`), so each phase writes screenshots for Juan's visual review.

## Phases

| Phase | Result | Depends on |
| --- | --- | --- |
| [1. Full-screen score](2026-12-09-demo-ui-polish-phases/phase-1.md) | `/s/<host>/score` and the report's link to it. | Plan acceptance |
| [2. Shared widget stylesheet and Harbor](2026-12-09-demo-ui-polish-phases/phase-2.md) | `retrofit-widget.css`, the hosted app moved onto it, Harbor's composed and responsive layout. | Phase 1 accepted (sequential gate; no code dependency) |
| [3. Installed assistant](2026-12-09-demo-ui-polish-phases/phase-3.md) | The Field Inspection `/assistant/` page with fonts, the quiet badge and a full-width chat. | Phase 2 (uses its stylesheet) |
| [4. Rehearsal and v0.7.0 preparation](2026-12-09-demo-ui-polish-phases/phase-4.md) | Score unchanged by the restyle, large-width screenshots, changelog, release notes, runbook updates and the authorization list. | Phases 1 to 3 |

Each phase follows the project loop (implement, independent review, repair, simplify, verify), ends with `python3 .rpi/scripts/rpi-verify.py` on a committed candidate, and stops for Juan's acceptance unless he authorizes continuation.

## Success criteria

Automated (each phase, then the integrated candidate):

1. `python3 .rpi/scripts/rpi-verify.py` passes every declared check, and `node tools/release/analyze-evidence.mjs <commit>` reports ACCEPTED.
2. `pnpm vendor:verify` reports every vendored file unchanged.
3. No existing test title changes, except where a phase file names the change and the matching `tools/release/required-tests.json` entry (`git diff develop -- e2e tests | grep '^-.*\(test\|it\)("'` lists only those).
4. Each phase's named new tests fail before its change and pass after it (`.rpi/rules/testing.md`).
5. The new layout tests pass at 320 × 640, 390 × 844, 768 × 1024, 1440 × 900 and 3008 × 1692: no sideways scroll; every consent and action-window button lies inside its card; the domain line does not overflow its card; at 3008 × 1692 the chat uses at least the widths named in Phases 2 and 3.
6. `pnpm demo:rehearse` passes with its existing score and outcome assertions unchanged (`e2e/demo-arc.spec.ts:68,119-120`), so the restyle changes no check (Phase 4).

Manual (Juan, visual only):

7. Compare the score view, the installed assistant and Harbor at 390 px, 1440 px and 3008 × 1692 from the screenshots in `.local/design/demo-ui-polish/shots/`, and accept them for the film.
8. Authorize each production step of Phase 4 by name.

## Stuck states and recovery

| State | Who sees it, and what | How it ends | Test |
| --- | --- | --- | --- |
| The score view's host is unpublished, paused, lapsed or written in another form | A visitor gets the existing 404 page: "No published agent here" and "Analyze a site" (`src/lib/site/publish-texts.ts:53-55`) | The owner publishes again; the visitor follows "Analyze a site" | Phase 1 e2e: unknown host and differently written host answer 404 with that text and link |
| Account data is unavailable when the score view loads | The existing error page "Temporarily unavailable" with "Try again" (`publish-texts.ts:57-59`, `src/app/s/[host]/error.tsx`) | "Try again" succeeds once the data is back | Phase 1 e2e: outage answers 5xx with the text; the retry shows the score after the outage ends |
| A published report has no score (`score: null`) | The view shows "No score" and the link to the full report | The owner publishes a newer read | Phase 1 unit render case |
| A font file fails to load on the score view or the installed assistant | Fallback fonts (Arial, a system mono); wider letters | The layout holds; the next load tries again | Phases 1 and 3 e2e: with `**/*.woff2` aborted, no sideways scroll at 320 and 3008, the score and the chat input are visible |
| `retrofit-widget.css` fails to load (any surface) | The runtime's own defaults; on the installed page also the vendored template's consent fixes (`assistant.css:63-73`) | Chat, consent and actions still work; a reload tries again | Phase 2 e2e (Harbor) and Phase 3 e2e (installed): with the stylesheet aborted, the assistant connects and a consent or action button is clickable |
| The model badge is hidden while the model works (D2) | Nothing needs attention, so nothing shows | A problem state (key required, mock, error) shows the badge again, beside the existing status line | Phase 3 e2e: a bundle on an origin outside the demo allow-list shows "API key required"; after a scripted reply no badge is visible |
| The Developer trace is open | The agents panel is replaced by the graph and log (`ui.js:146,219-221`) | The same button closes it; the state is kept in `nsweb-dev` | Phase 3 e2e: the button toggles its `.on` class and `data-dev`, and the agents panel returns |

## Consumer sweep

Commands run on 2026-12-09 at `9534c1b`. Each phase reruns its own before it changes a shared shape.

- `grep -rnE "assistantHtml|assistant/index\.html|assistant\.css" src tests e2e tools`: `src/lib/bundle/assistant.ts:4`, `src/lib/bundle/files.ts:39`, `src/lib/bundle/assets.ts:25`, `tests/bundle/files.test.ts:34,85-89`, `tests/tools/demo-install.test.ts:194,230`, `tests/demo/bakery.test.ts:134` (own stub, unaffected), `next.config.ts:19`. Phase 3 covers all.
- Bundle file list and bytes: `tests/bundle/files.test.ts:32-37` (named files byte for byte), `:48` (README folders), `:51-57` (every `site/` file: listed in the README; no `/api/inference` or `thecreativetoken.com` in its bytes, so no new file may contain Retrofit's host, for example in a comment); `tests/bundle/oracle.test.ts:23-52` and `tests/bundle/zip.test.ts:47-55` (unaffected); `tools/demo/install-bundle.mjs:6,68-75,102` (fonts stay inside `assistant/`, so unchanged); `tests/tools/demo-install.test.ts:70-75,88`. Phase 3 covers all.
- Served types: `tools/demo/bakery-server.mjs:14-15` has no `.woff2` type; `tools/agentic-web/scripts/serve_site.mjs` (vendored) knows `.css` and `.woff2`. Phase 3 adds `.woff2` to the bakery server.
- Tracing: `next.config.ts:18-27`. `/p/**` (the bundle download) already includes `public/site-assets/**`; Phase 3 adds the four font files and two `LICENSE` files. `/peer/[...path]` derives its list from `PEER_SHARED_ASSETS` (`src/lib/peer/assets.ts:4-9`), so Phase 2's new entry is traced with no other change.
- Harbor: `grep -rln harbor tests e2e tools/release` (20 files). Directly pinned: `tests/routes/peer-host.test.ts:92-104` (HTML equals the file, script tag, CSP parts), `:134` (`PEER_PUBLIC_FILES`, unchanged), `:170-182` (`#harbor-app`, `connect-src`), `:186-199` (shared assets; Phase 2 updates it); `tests/peer/networks.test.ts:212-218` (four tour names stay); `peers/demo-harbor/public/harbor-chat.js:7-9` (`#harbor-app`, `#harbor-status`, `#harbor-partner-prompt` stay); `e2e/partner-booking.spec.ts:74`, `e2e/support/partner-bakery.ts:47-61`, `e2e/demo-arc.spec.ts:164-175`. Phase 2 covers all. Harbor serves only allowlisted files and has no `.css` type (`src/lib/peer/files.ts:57-60,70`); Phase 2 adds `text/css`. Its CSP allows `style-src 'self'` (`files.ts:51`), so the stylesheet comes from Harbor's own origin.
- Hosted runtime theme: `grep -rln runtime-surface src e2e tests`: `src/app/globals.css`, `src/components/preview/Preview.tsx`, `tests/site/design-tokens.test.ts:136-145` (reads the `.runtime-surface` block). Phase 2 moves the `--ns-*` mapping and points this test at `retrofit-widget.css` with the same assertions and title.
- Runtime header: `grep -rn "llmbadge\|devtoggle\|Developer" e2e tests src`: `e2e/field-inspection.spec.ts:164,491` (hosted Developer button; the hosted surface keeps it), `src/app/globals.css:1139`. Phases 2 and 3 cover both.
- Runtime layout classes: `grep -rn "ns-app\|ns-main\|ns-split\|ns-composed" e2e tests src peers` finds no consumer outside the vendored runtime. Harbor's switch to the composed layout breaks no selector.
- Published page: `grep -rln '/s/' e2e tests` (11 files, among them `e2e/publish.spec.ts`, `e2e/demo-arc.spec.ts`, `tests/security/proxy-matcher.test.ts`). Phase 1 adds one link to `/s/<host>` and keeps every id, test id, heading and link (Field Inspection D6).

## Batch eligibility

Phase 2 has two `[batch-eligible]` units after its shared stylesheet lands: the hosted app move and Harbor. Their file sets do not overlap. Each unit runs typecheck, lint and unit tests in its own worktree under `.local/worktrees/`. One integration owner merges locally and runs Playwright once per merged state, because port 3010 is shared (`docs/development/resource-lifecycle.md`). No working branch is pushed and no pull request is opened. Phases 1, 3 and 4 each have one owner.

## Out of scope

The badge image and its embed location; the post-booking reply wording (both recorded as follow-ups in `docs/plans/2026-12-08-agent-acts-demo-notes.md`); any vendored file; Harbor's own colours and fonts (D1); the bakery's own pages; score rules; text in `src/lib/site/*-texts.ts` except one new link label and the new score view module; CI routing (Sutura owns it); push, deployment, reread, bundle download and bakery redeploy (each needs Juan's authorization, listed in Phase 4).

## Risks

- A cascade-layer `@import` inside the installed page's stylesheet needs a current browser (Chrome 99, Safari 15.4, Firefox 97). Older browsers drop the layer and apply the template unlayered, so the template's colours can win. The assistant still works. Accepted for a demo-era release; recorded in the release notes.
- Moving the hosted runtime theme into a shared file can change cascade order in the hosted app. The existing contrast tests (`e2e/preview-theme.spec.ts`, `e2e/field-inspection.spec.ts`) guard it with unchanged titles.
- The bundle grows by about 140 KB (fonts and licences) on a 540,365-byte download (`docs/plans/2026-12-08-agent-acts-demo-notes.md`, "Installed copy").
- The film is re-recorded after production steps that each need authorization. A changed bundle needs a new download from Juan's account and a reinstall; the published score must stay 71 without a reread (Phase 4 proves the outcomes are unchanged before anything is deployed).
