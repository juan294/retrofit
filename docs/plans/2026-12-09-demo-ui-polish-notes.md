# Notes: demo UI polish

Plan: `docs/plans/2026-12-09-demo-ui-polish.md`. Phases: `docs/plans/2026-12-09-demo-ui-polish-phases/phase-{1..4}.md`.

## Handoff

- Objective and scope: plan the three demo UI requests of `docs/agents/2026-12-09-demo-ui-requests-brief.md` as one release, proposed v0.7.0. Juan's request on 2026-12-09: "Plan the three demo UI changes in docs/agents/2026-12-09-demo-ui-requests-brief.md as one release." This authorizes the plan only. It does not authorize implementation, continuation across phases, a merge, a push, a deployment, a bundle download, a bakery redeploy or a reread.
- Base: `develop` at `9534c1b`, clean at the start. Planning wrote only the plan, these notes and the four phase files, uncommitted in `/Users/juan/code/retrofit`. No worktree, service or port was allocated; nothing to clean up.
- Overlay: `.rpi/project/rpi-plan.md` does not exist; no declared override applied.
- Next: `/rpi-implement` Phase 1 in the worktree named in `phase-1.md`, after Juan accepts this plan. On resume, compare `git rev-parse develop` with `9534c1b` and reread the files cited in the plan's "Decisions made from evidence" and "Consumer sweep" if it moved.

## Owner decisions (Juan, 2026-12-09, planning question set)

- D1 Harbor keeps its own look; it gets the shared layout fixes and a full-width chat.
- D2 The model badge shows only for problem states; "Developer" stays as a quiet mono button.
- D3 `/s/<host>/score`, linked from the public report.

Routine decisions from evidence are E1 to E8 in the plan.

## Research inputs (2026-12-09)

Two read-only assignments, each with a fixed objective, grep and read permissions only, a cited report under about 1,000 words and a budget of about 40 tool calls. Both completed:

1. Bundle and Harbor consumer sweep: the bundle, installer, README, release inventory and Harbor serving paths that a new stylesheet and fonts touch. Key results were checked in source by the planner: Harbor's served types and UTF-8 reads (`src/lib/peer/files.ts:40,57-60,70`), the CSP (`:51`), the shared asset list (`src/lib/peer/assets.ts:4-9`), the `thecreativetoken.com` ban for `site/` files (`tests/bundle/files.test.ts:56`) and the installer's reserved folders (`tools/demo/install-bundle.mjs:6`).
2. Runtime widget markup and CSS: the composed and fixed layouts, the header, consent and action-window markup, and the causes of Harbor's two consent-card bugs. The planner checked the layout switch (`public/runtime/ui.js:340-343`), the header (`:401-412`), the consent rules (`:174-178`), the message rule (`:230`) and the Developer toggle (`:694-711`).

Planner reads: the brief, `docs/plans/2026-12-08-agent-acts-demo{,-notes}.md`, `docs/plans/2026-11-26-field-inspection-ui.md`, `docs/release/release-playbook.md`, `docs/release/demo-runbook.md` (shot list), `src/lib/bundle/{assistant,assets,files}.ts`, `peers/demo-harbor/public/index.html`, `src/app/s/[host]/page.tsx`, `src/components/analysis/ScoreReport.tsx`, `src/lib/badge/handler.ts`, `src/app/fonts.ts`, `next.config.ts`, `src/app/globals.css:366-404,1122-1160`, `tests/site/design-tokens.test.ts:136-145`, `e2e/demo-arc.spec.ts:60-135`.

## Evidence limits

- Nothing was rendered during planning. The Harbor card width (about 255 px) in the research report is an estimate from the CSS, not a measurement. Phase 2's layout test measures it.
- Whether Next.js 16 accepts a global stylesheet import from `public/` in `src/app/layout.tsx` was not checked. Phase 2 checks the bundled docs first and records an adjustment if it does not.
- The 3008 × 1692 recording display is taken from the brief. Playwright renders it at device scale 1; the real display may use scale 2, which changes pixel density but not the CSS layout.
- The cascade-layer browser floor (Chrome 99, Safari 15.4, Firefox 97) comes from general knowledge, not a source read in this session (INFERRED). Phase 3 verifies the layered template loses in Chromium; the release notes name the floor.

## Phase status

| Phase | Status | Candidate | Evidence |
| --- | --- | --- | --- |
| 1 | Local gate accepted | `3de18ef` | 2,583 unit, 3 performance, 125 database and 223 browser tests passed |
| 2 | Local gate accepted | `acd928c` | 2,586 unit, 3 performance, 125 database and 227 browser tests passed |
| 3 | Local gate accepted | `074eed9` | 2,588 unit, 3 performance, 125 database and 230 browser tests passed |
| 4 | Local gate accepted | `f3d5d01` | 2,588 unit, 3 performance, 125 database and 230 browser tests passed. All 2,420 required tests passed. |

## Implementation handoff

On 2026-12-09 Juan authorized all four phases in order, local integration into `develop` and removal of the task worktree. The accepted plan and its phase files were committed together as `2ab08ea` on top of `9534c1b`. Implementation uses `work/demo-ui-polish` at `/Users/juan/code/retrofit-worktrees/demo-ui-polish`. The project has no `.rpi/project/rpi-implement.md` overlay or declared override. Film approval and the production actions listed in Phase 4 belong to Juan.

The integration checkout retains screenshots in `.local/design/demo-ui-polish/shots/` and each full verification receipt, sealed reports, log and analyzer result under `.local/design/demo-ui-polish/gates/`. The phase number and full commit identify each archived run. The gate database uses the project's disposable lifecycle on the local Docker Desktop daemon. Each test owns and stops its fixture servers.

## Deviations

Phase 1 uses the same stored check-count display on the report and the certificate. Review found duplicate count rules in the first version. Sharing `ChecksPassed` in `src/components/analysis/ScoreReport.tsx` addressed that finding while preserving the report's group breakdown. The simplify pass checked component reuse, route error handling, CSS and per-request reads. The null-score case keeps its report link.

The score implementer owned the Phase 1 code and its tests. The integration owner reviewed the implementation and browser evidence independently. Two render cases and three browser stories demonstrated RED on the baseline. Focused logs are in `.local/design/demo-ui-polish/phase-1/`. The screenshot host and score come from the local published fixture. The production bakery remains a separate recording subject.

The gate on `b602b0f` caught an unscoped accent hover color on the new report link. Hover now thickens its underline and preserves the established ink-surface text contrast. The design-token check retains its original assertions.

Phase 2 design adjustment before integration. The planned 150 rem Harbor width is 2,400 px at the recording viewport, which leaves 304 px on each side of a 3,008 px window and misses the 10% limit. The layout must leave enough room for both sidebars and the 55% chat-width target. Use the measured browser criteria to choose the cap. A container query applies to its descendants, so the grid places the slots in columns based on the mount's own container width.

The widget filename belongs in the shared site-asset module but outside its form-action list. That list automatically places every entry in the bundle root, which would add a second, unused copy next to the planned assistant file. Use the same widget name for Harbor and the assistant bundle.

Phase 2 used one production and unit-test owner for the shared CSS, hosted preview and Harbor. A second owner wrote the browser cases and operated the fixture ports. The integration owner reviewed both patches, screenshots and measurements. Five unit checks and four browser cases were red on the previous implementation. Chromium reproduced the 320 px consent overflow before the change. The new cases check text line boxes directly, which distinguishes wrapped text from the padding required for a 44 px touch target. The build accepted the shared CSS import. A test-only lint error on the Playwright type import was repaired. The simplify pass removed repeated file reads in the token tests and the duplicated Harbor chat-height default. Focused logs are in `.local/design/demo-ui-polish/phase-2/`.

The full Phase 2 gate rejected `a76f2ba` because the unchanged homepage footer test measured a 110 to 148 px startup shift at five widths. The homepage had reserved room for a 480 px chat with no row gaps. The repair scopes that original sizing to the homepage while Harbor and the other widget surfaces use the responsive sizing. The first receipt and browser failure remain in the phase archive.

Phase 3 removes the vendored template's obsolete two-slot wrapper from the generated HTML so the shared widget can arrange all four slots. The vendored template stylesheet still ships byte for byte. Next's hosted font loader requires literal file paths. The ZIP builder and its deployment trace share the same six-entry package inventory, and the hosted font declarations reference that list. Chromium rejected the percentage-width shorthand proposed for `document.fonts.check()`. The test inspects loaded font faces and responses from the installed site instead.

One implementation owner changed the installed page, bundle assets, download trace, fixture MIME type and tests. The integration owner reviewed the patch, font licenses, screenshots and emitted deployment trace independently. Two unit tests and four browser cases reproduced missing assets or styling on the previous build. Review found that the first dynamic font-path join caused Turbopack to collect 973 files for the download route, including unrelated plan documents. The explicit inventory supplies the package paths for the corrected trace. The simplify pass checked the shared font inventory, ZIP byte comparisons and test-fixture service teardown.

The repaired download route trace contains 205 entries, including the two new stylesheets, the unchanged template, all four font files and both font licenses. It contains zero project documents. The trace inspection is in `.local/design/demo-ui-polish/phase-3/download-trace.json`. All 50 focused bundle/installer unit cases and 10 focused browser cases passed, including the existing rehearsal and form-action cases.

Phase 4 adds the public score view to the established rehearsal sequence after publication. The baseline had nine ordinary screenshots and lacked `06b-score-view.png`. The updated rehearsal produces ten and captures five 3008 × 1692 frames at CSS pixel scale. The fixture's HTTP score goes from 36 to 67, and its badge, report and full-screen view agree. Exactly three check outcomes change. Both direct and partner bookings require confirmation. Production's recorded HTTPS scores are 40 and 71.

The phase owner maintained the rehearsal, release inventory and release documents. Independent review verified all 2,797 prior unique unit and browser test identities were preserved and all 17 new identities appear in the required release inventory. The simplify pass checked the reuse of the existing rehearsal, viewport restoration, gallery framing and authorization steps. The latest Retrofit and bakery deployment aliases were checked read-only and matched the recorded rollback IDs. Each published action in the release notes needs separate authorization. Film acceptance stays with Juan.

## Local integration

The four phase candidates passed the full local gate and evidence analyzer. This merge integrates the final candidate from `work/demo-ui-polish` into local `develop`. Run `python3 .rpi/scripts/rpi-verify.py` and `node tools/release/analyze-evidence.mjs HEAD` on the merge. The merge receipt and analyzer output belong in `.local/design/demo-ui-polish/gates/integrated-<merge SHA>/`. The branch, worktree and disposable gate resources can be removed after the integrated gate, artifact transfer and ownership checks.

The headless `pnpm demo:rehearse` run passed in 22.4 seconds. The ten ordinary frames are archived under `.local/design/demo-ui-polish/phase-4/rehearsal/`. The five recording-size frames are in `.local/design/demo-ui-polish/shots/recording-*.png`. Juan's film review and individually authorized production steps remain open.

## Validation repairs

The validation report on local develop at `3d78a3c` identified a consent regression and five smaller findings. The repair uses `work/demo-ui-validation`. The candidate receipt, analyzer output and before-and-after frames are retained under `.local/design/demo-ui-polish/`.

- V1. While the partner permission card awaits a decision, the shared widget hides the premature “Contacting” line. The installed Field Inspection card uses its cyan accent. If the widget CSS fails, the installed page restores the vendored template's amber highlight and hidden status. Harbor retains its pale green card. Chromium exercises an installed assistant configured with a real peer and observes zero peer requests through decline. The Harbor case approves the request and receives the partner's answer.
- V2 and V3. The installed booking test blocks only the widget stylesheet, checks that the other two stylesheets load, and declines the booking. The successful-answer test now requires a verified model badge before it checks that the badge is hidden.
- V4. The score metadata tests cover missing and unavailable hosts. Removing the indexing directive from both error paths in an isolated copy failed exactly those two tests.
- V5. At 320 px the installed assistant's open AI settings panel and its contents fit the viewport. The browser test measures the panel while the key input is visible.
- V6. In the 1440 × 900 screenshot the hosted report's 648 px chat left a large blank area below the greeting. The private analysis report and the published report now use the previous 480 px chat height. Browser tests measure both with the chat mounted. Harbor and the installed assistant retain their recording-size layouts.

The review covered all 22 frames, including the five at 3008 × 1692. Film sign-off belongs to Juan. The release and bakery operations remain subject to the individual authorizations in the v0.7.0 release notes.

## Release v0.7.0 (2026-12-09)

Juan asked for the release with "/rpi-release" and authorized finishing it after the gate. The overlay `.rpi/project/rpi-release.md` does not exist; no declared override applied. No retirement ledger exists; nothing was retired.

- Preparation `9985b02` (version 0.7.0, dated changelog, rollback row) on `develop`. Local merge `cf1d37f` into `main` in a detached release worktree.
- Local gate on `cf1d37f`: 15 checks passed; analyzer ACCEPTED (unit 2,590, perf 3, db 125, browser 232; 2,424 required). Archive: `.local/release/v0.7.0/gate-cf1d37f2edfc86a6e86236e0257bee28795aa179/`.
- Push review: exit 0, no findings, for `develop` (9985b02 against origin/develop 9534c1b) and `main` (cf1d37f against origin/main 792d46a). Targeted source review of the score route, peer asset list, served types and tracing found nothing. Output in `.local/release/v0.7.0/push-review-*.txt`.
- No migrations, variables or auth settings changed, so the backup, migration, auth and variable steps did not apply.
- Pushed `develop` and `main`. Production deployment `dpl_3pCFWKfDTRxgjceCpt6BvXQPQcR3` READY; `/api/version` names `cf1d37f`. Production evidence: 24 cases passed; analyzer with `--production` ACCEPTED (`.local/release/v0.7.0/production-analysis.txt`).
- Production checks: the score view shows 71; Harbor serves `retrofit-widget.css` as `text/css`; the bakery's v0.6.0 `/assistant/` answers 200.
- Hosted CI: run 48304128845 (`main`, cf1d37f) and 48304123179 (`develop`, 9985b02), Gate and Database success.
- Tag `v0.7.0` at `cf1d37f`; GitHub release https://github.com/juan294/retrofit/releases/tag/v0.7.0.
- Rollback target: v0.6.0 `dpl_BsMkQSMJk7vqydWWcp3JQTPK7Adr`.
- Next, each needing Juan's authorization by name: the v0.7.0 bundle download, the reinstall into `retrofit-demo/bakery-after-v0.7.0/` and the bakery redeploy. Film sign-off stays with Juan.

## Bakery bundle download and reinstall (2026-12-09)

Juan authorized the download and the reinstall ("go ahead with the bakery download and reinstall"). The redeploy was not authorized and was not done.

- **Download:** from Juan's signed-in Chrome profile, the analysis page `/r/823905479d06a95d1ff539a18c196a9b` (the analysis used for the v0.6.0 download) served `bundle.zip` with HTTP 200, `application/zip`, 684,330 bytes, SHA-256 `01734d21…15da4`. Stored as `retrofit-demo/bundles/retrofit-demo-bakery.thecreativetoken.com-2026-12-09-v0.7.0.zip`, next to the unchanged v0.6.0 ZIP (`15fdc8aa…81d7`). All 71 entry paths are relative. Extracted to `retrofit-demo/bundle-extracted-v0.7.0/`; the v0.6.0 extraction is kept.
- **Bundle comparison:** only the expected differences. The v0.7.0 bundle adds `site/assistant/retrofit-assistant.css`, `site/assistant/retrofit-widget.css` and `site/assistant/fonts/` (four WOFF2 files and two SIL OFL 1.1 license files), and changes `site/assistant/index.html`. The README adds those files to its list and the font license credit.
- **Install:** `retrofit-demo/bakery-after-v0.7.0/` is a fresh `cp -Rp` of `bakery-before/` (identical by `diff -rq`, including the `.vercel` link to `demo-bakery`). `node tools/demo/install-bundle.mjs` exited 0. `public/bridge/partners.json` was set to Harbor's exact origin only. `.source-commit` records the bundle and analysis.
- **Comparison with `bakery-after/`:** `vercel.json` and `public/bridge/partners.json` are identical. Only `public/assistant/index.html`, the two new style sheets and `public/assistant/fonts/` differ (plus the `.source-commit` marker). Every relative file reference in the installed `index.html` and style sheets resolves.

## Bakery redeploy and booking check (2026-12-09)

Juan authorized both ("go ahead with the bakery redeploy and booking check").

- **Deployment:** `bakery-after-v0.7.0/.vercel/project.json` names `demo-bakery` (`prj_6zaWacUDqKkUA9TtbtX1hj2WhFF7`); the CLI was signed in as juan294. `vercel deploy --prod --yes` produced `dpl_Dy4XyN7FotKZtBSHdd3pn79FC5Z6`, READY, aliased to `demo-bakery.thecreativetoken.com` and `demo-bakery-ebon.vercel.app`. The rollback target is the v0.6.0 install `dpl_B3sn16JwJfDSGSiMVg3NXj78Vjr7`.
- **Served files:** `/`, `/menu`, `/assistant/`, both new style sheets (`text/css`), an Archivo font (`font/woff2`), `/agent-manifest.json` (with `Access-Control-Allow-Origin: *`), the network it names (`site_demo_bakery_thecreativetoken_com.network.json`), `site-actions.js`, `/links.json`, `/.well-known/nsdeploy.json` and `/bridge/partners.json` return 200. `partners.json` lists only Harbor. `action-bridge.html` redirects (308) to `/bridge/action-bridge`, as on v0.6.0.
- **Assistant:** `/assistant/` renders the v0.7.0 styling, reports "Using Retrofit's free AI." and shows 5 website actions connected.
- **Booking:** the request "Please request a table for two, inside, on 2026-12-20 at 12:30." opened the review dialog with 2026-12-20, 12:30, party size 2, inside. With Rosa Demo and rosa-demo@example.test, "Request a table" returned reference `LL-4D6FFB`, and the assistant said the outcome is unverified. Runtime logs for the deployment show exactly one `POST /api/book` (2026-12-09T14:41:43Z, 200) in the 30 minutes after the deploy.
- **Automation note:** 1Password's inline menu on the assistant's inputs blocked Chrome automation clicks ("Cannot access a chrome-extension:// URL of different extension"). Focusing the input by script and filling the dialog fields directly avoided it.
- **Crew cue:** deployment `dpl_Dy4XyN7FotKZtBSHdd3pn79FC5Z6`, assistant https://demo-bakery.thecreativetoken.com/assistant/. The published report and its 71/100 read are unchanged. Film sign-off stays with Juan.

## Before-shot retake: bakery switch and restore (2026-12-09)

Juan decided on the full-screen retake of the before shots in the Marky session ("retake the before shots too") and approved the production switch and restore in this session ("go ahead with the switch and the restore").

- **Switch:** after Marky reported the v0.7.0 takes done (15:25Z), `vercel promote dpl_6PyFsRQaPkwNwyP6XD9ohFq9qm51` put the before bakery in production. At 17:51Z `/agent-manifest.json`, `/assistant/` and `/bridge/partners.json` returned 404, `/` and `/menu` 200, and `/book` redirected.
- **Fresh read (reported by Marky):** from Juan's signed-in account, report `be4160d0461b00c8ec48e45bdf815e8a`, 40/100, 7 of 15 checks, about 17:55:34Z to 17:55:45Z. An earlier signed-out attempt at about 17:52Z joined the cached shared read and created visitor report `cbfa88c28389dccc336648a1dff6d167` at 71; it was not a fresh read. No Publish, Refresh or Unpublish, and no assistant or Harbor takes while the before site was live.
- **Restore:** `vercel promote dpl_Dy4XyN7FotKZtBSHdd3pn79FC5Z6`. At 18:03Z `/`, `/menu`, `/assistant/`, the manifest, the network file and `partners.json` returned 200, and `partners.json` lists only Harbor.
- **Published state:** the full-screen score page still shows 71 / 100 (10 of 15), and the badge title is "Agent-ready 71/100 · verified by Retrofit". These read the published snapshot.
- **Bookings during the v0.7.0 takes:** the bakery logged three more `POST /api/book` (14:57:36Z, 14:59:29Z, 15:01:25Z, all 200): one from `/assistant/` (reference `LL-49B5EE`, reported by Marky) and two through Harbor's bakery window. All used the fictional Rosa Demo details.
- **Shared read during the gap:** from 17:55Z to 19:43Z the shared read was the 40 read, so the public score API and new visitor analyses showed 40. At 18:59:43Z the API still returned that read (fetchedAt 17:55:42.925Z).
- **Owner reread (restores 71):** Juan approved it here ("go ahead, ask marky to do the reread after 18:56Z") and confirmed it in the Marky session. From Juan's signed-in verified account, with the installed bakery live, Marky's analysis produced report `0c7572ed14a26fa26d7decfb0911b91b`: 71/100, 10 of 15 checks, agentic web 30/30, read at 19:43:44Z. Marky pressed no Publish, Refresh or Unpublish.
- **Verified at 19:44:36Z:** the public score API returns 71, 10 of 15 checks, score/v2, fetchedAt 2026-12-09T19:43:44.405Z, cached until 2026-12-10T19:43:44Z. The badge title is "Agent-ready 71/100 · verified by Retrofit", and the bakery serves `dpl_Dy4XyN7FotKZtBSHdd3pn79FC5Z6`.
