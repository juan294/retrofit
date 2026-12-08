# Notes: the agent acts, sites link, and the demo

Plan: `docs/plans/2026-12-08-agent-acts-demo.md`. Phases: `docs/plans/2026-12-08-agent-acts-demo-phases/phase-{1..5}.md`.

## Handoff

- Objective and scope: every change needed to record the demo arc in the plan. Juan asked on 2026-12-08: "plan the agent acts feature first, let's make all changes needed to record the best demo possible". This authorizes the plan. It does not authorize implementation, continuation across phases, a push, a deployment, a Vercel project, a domain or DNS change, or a production variable.
- Base: `develop` at `621f5e7` (clean). Planning wrote only these documents. No worktree, no service and no port was allocated; nothing to clean up.
- Overlay: `.rpi/project/rpi-plan.md` does not exist; no declared override applied.
- Next: `/rpi-implement` Phase 1 in a new worktree, after Juan accepts this plan. Entry conditions are in each phase file.

## Owner decisions (2026-12-08, from the planning question set)

- D1 Forms + dialog: actions come from the site's own forms; personal fields only in the dialog; real submission only in the installed bundle; dry run in `/p/` and `/s/`.
- D2 Separate static demo site in `demo-sites/bakery/`, deployed by Vercel CLI as its own project at a `thecreativetoken.com` subdomain.
- D3 Shared reads plus a shared booking; the harbor demo gets a chat page.
- D4 Free AI for an allow-list of Retrofit-owned demo origins.

Routine choices made from evidence (no owner decision needed): option 1 of the spike stays (all form actions `irreversible`); personal values pass from the dialog to `execute` through a one-shot store, because the confirm hook gets copies of the arguments and returns only a boolean (`public/runtime/actions.js:130-145`, spike notes) and tool calls run one at a time; Retrofit's browser modules live in a new `public/site-assets/` folder so no vendored file or folder changes; free AI for demo origins uses a bearer token because the runtime does not send cookies cross-origin (`public/runtime/llm.js:118`); partner origins for shared writes come from a data file the owner edits (`bridge/partners.json`), never `"*"`; the bakery is stateless and stores nothing; the fixture name "Larch & Loaf Bakery" may change before deploy.

## Research inputs (2026-12-08)

Three read-only research assignments, each with a fixed objective, read-only permissions, a cited report and a tool budget, all completed:

1. AS-M1 peer tools: cause is the empty bridge manifest (`src/lib/generate/agent-json.ts:12-13`); fix sketch and affected tests. Open point resolved in the plan: `/p/` keeps the empty bridge (flag on `bridgeManifest`).
2. Generation and bundle: forms are extracted without constraints and dropped from the agent snapshot (`src/lib/fetch/extract.ts:205-248`, `src/lib/snapshot/types.ts:123-125,182-190`); no `onActionConfirm` hook in `src/`; the installed assistant runs on the owner's origin (`src/lib/bundle/assistant.ts:38-46`); the runtime's own form discovery gives `write` proposals with dynamic names (`public/runtime/form-actions.js:87,132-241`), which D1 does not use. Spike line citations to the runtime are stale after the re-vendor: `runner.js:201-207`/`:347-359` are now `:144-156`/`:376`, `ui.js:536` is now `:602`.
3. Score and demo site: a full install adds the three agentic-web checks (30 points); every probe reads the origin root, so before and after need one host read twice or two hosts; verified-owner new read after one hour, 24-hour cache, 1 s pacing, 12 pages.

Upstream specification repository: `a631ef9a6cd86f96fba31b368b74d7c0178260b7` read on 2026-12-08; spec file unchanged since the vendored `0516537`. Saved copies for the implementer (scratch, re-fetch if gone): `skills/agentify-website/references/site_actions.md`, `references/linking.md`, `examples/marrow_point_pizza_agentified/{README.md,bridge/bridge-actions.js,bridge/order-window.js}`.

## Evidence limits

- The local HTTP bakery scored 36 before installation and 67 after. The projected HTTPS scores are 40 and 71. Verify the HTTPS scores on the authorized deployment before recording.
- That `data.business` and `data.offers` count as checked (and fail) for a site with no JSON-LD is INFERRED from the agent report; Phase 1's golden test settles it.
- The official Devpost overview and rules were checked on 2026-12-08. The submission deadline is 11 January 2027 at 17:00 Madrid time. Judging ends 19 January 2027 at 02:00 Madrid time. The runbook gives the video and entry requirements and the steps that still need authorization.
- No live cross-site call has been run against production for published agents.

## Phase status

| Phase | Status | Candidate | Evidence |
| --- | --- | --- | --- |
| 1 | PASS, evidence accepted | `24cc6c773461cc386298e7a64e7bf4904a016f0d` | `.local/runs/2026-12-08-agent-acts/phase-1` |
| 2 | PASS, evidence accepted | `15440bd1535fddcbbd17953876b7d6441491bda9` | `.local/runs/2026-12-08-agent-acts/phase-2` |
| 3 | PASS, evidence accepted | `c2c10ba692d69b05ddcaebf1579ab790d7f754f1` | `.local/runs/2026-12-08-agent-acts/phase-3` |
| 4 | PASS, evidence accepted | `8ad9b691a8bba55919dc5aad521fc7ac895494a5` | `.local/runs/2026-12-08-agent-acts/phase-4` |
| 5 | Rehearsal passed. Full gate status is in the sealed evidence. | See `analysis.txt` | `.local/runs/2026-12-08-agent-acts/phase-5` |

## Implementation handoff

- Juan authorized every implementation phase, continuation after each passing local gate, a final merge into local `develop` and removal of the owned worktree. The base is `655e619`, worktree `/Users/juan/code/retrofit-worktrees/agent-acts`, branch `work/agent-acts`. The implementation overlay `.rpi/project/rpi-implement.md` is absent. No override applies.
- Phase 1 adds the bakery fixture, validates and classifies forms from its real crawl, and retains bounded eligible form structure in the publication snapshot. Form-label scoring uses the same visible inputs and labels. Test records, gate logs and teardown evidence are kept in the local agent-acts archive.
- Independent review found and the implementation resolved personal radio labels and accessibility cues, hidden controls, rewritten or private destinations, ambiguous HTML keywords, named submit buttons and hidden-name collisions. The simplify pass reuses the crawler's private-path policy and gathers form headings in one pass. Older snapshots still parse and require a new read before exposing a form action.
- Bakery form receipts give a reference. They send no email and store no booking data. Headless checks covered desktop and mobile layouts. Juan's visual review remains part of demo acceptance.

- Phase 2 defines the workflow in `docs/research/form-action-tool-contract.md`. A generated assistant can offer up to six form actions. Hosted previews and publications use the dry-run inventory. The installation checks the live form and sends a same-origin POST after one confirmation. Playwright checks decline, a changed form, an HTTP refusal, a timeout and an identical retry. The tests scan captured model requests for all synthetic personal details.
- Phase 2 independent review covered routing, privacy, form semantics and model usability. Fixes preload the inventory and wrap the consent hook before asynchronous review setup, verify the live form's constraints, use vetted labels for model arguments, and retain identical executable definitions when publication storage reaches its form budget. The simplify pass shares asset names across all three delivery paths and uses one submission function for the installation and the planned peer window. The first full run on `9fb054818754fd6ed00b948e79b227fedfe0c58a` exposed a module-name collision with Retrofit’s own home and conformance agents. The repaired preview limits the form hook to `/p/` and `/s/`. The first run evidence is preserved in `.local/runs/2026-12-08-agent-acts/phase-2-failed`. The next full run passed 214 browser tests. In the two-account ownership test, both claims verified and the final reload waited about 17 seconds for static JavaScript before the test exceeded 30 seconds. That journey now has 60 seconds. Its assertions and app behavior are unchanged. The trace is in `.local/runs/2026-12-08-agent-acts/phase-2-static-timeout`. The third run on `788ee4e` passed all 15 checks. The evidence analyzer found five outdated publication test titles in its required-test list. The correction keeps those same five required cases and matches their new dry-run assertions. The rejected run is in `.local/runs/2026-12-08-agent-acts/phase-2-inventory-mismatch`.

- Phase 3 issues 15-minute, exact-origin public tokens and shares the existing public limits and overrun hold. Independent review covered CORS and origin binding, key and token handling, quota reuse, and judge isolation. It found a regression in the first-party path for a same-origin deployment alias. The repair accepts the alias only when the request URL's origin matches the explicit Origin header and Fetch Metadata says `same-origin`. Focused regression tests cover both the alias and contradictory foreign origins.
- Phase 3 keeps the signed token in the installed assistant's request wrapper and passes a fixed marker to the runtime. The runtime can display a credential suffix, so the wrapper substitutes the actual bearer only for Retrofit's exact models and chat URLs. It fetches the configured free model before boot. Chromium caught a keyless Otari model-list request made by the settings panel. The repair uses only the verified free model for keyless lookups while a free session is active, including after a visitor clears a draft personal key. An existing personal key goes to its direct provider. If its saved router points at Retrofit, settings open and the visitor can choose the provider. The demo browser test disables traces that could record the signed header.

- Phase 4 uses the same content data and validated read definitions for local and bridge calls. Only the installed bridge loads the owner’s partner file and write adapter. A listed partner receives the non-personal form schema. The bakery window checks its top-level window and caller origin, validates the live form and asks the visitor to review and confirm there. The static Harbor site boots the vendored runtime. Its configured bakery link uses the normal peer consent prompt. Both conformance fixture networks retain their original definitions.
- Phase 4 independent review covered bridge routing, caller authorization, popup-only writes, post-confirmation submission, safe receipts, and Harbor's limited peer and model destinations. It found that optional form metadata could block public read registration. The bridge now bounds that fetch to three seconds and keeps both reads when it fails. The first Chromium run also showed the named HTTP fixture lacks `crypto.randomUUID`. The fix reuses the project’s test-only UUID helper on the exact Harbor fixture origin. The production page uses its normal HTTPS context.
- The organizers' `check_partner.mjs` reported “Its bridge loads” and “can be called from other sites” for the local published bakery fixture and the installed demo bakery. The outputs are in `.local/runs/2026-12-08-agent-acts/phase-4/published-partner-check.txt` and `.local/runs/2026-12-08-agent-acts/phase-4/installed-partner-check.txt`. The Chromium test verified that the Harbor consent card appears before the first bakery request. It read the bakery’s hours, submitted one confirmed booking, and recovered from a blocked popup before cancelling without a POST. Typed details reached only the bakery endpoint.
- The first Phase 4 gate on `e4c67d4fe5c5c67d369bea1531d05a821f20749b` passed all 218 Chromium tests. Unit and coverage runs failed the same proxy boundary test because the new Harbor matcher came before the generic matcher inspected by the test. The generic matcher now stays first. The failed candidate evidence is in `.local/runs/2026-12-08-agent-acts/phase-4-matcher-order`. All 75 focused proxy, peer and CSP tests passed after the repair.
- All 15 checks passed on `5bf5ca8edde1b64ab70f5be91696f02efc1f952f`. The analyzer rejected that run because the required-test list still named Harbor's old no-script CSP test. The updated title requires the case that checks the current same-origin script and anti-framing policy. The sealed run and rejection are in `.local/runs/2026-12-08-agent-acts/phase-4-inventory-mismatch`.

- Phase 5 adds `pnpm demo:rehearse`. It runs the whole journey in Chromium using the local bakery, the test mailbox and a scripted model. The user verifies ownership with a meta tag in a temporary bakery copy. The installer copies the actual ZIP files into that copy and merges the Vercel headers. The test clock advances past the owner reread interval. The score rises from 36 to 67 with only the three agentic-web outcomes changed. The published report and badge show 67. The local and Harbor assistants each make one confirmed bakery POST. The model scan checks the synthetic personal details in plain, URL-encoded and form-encoded representations and checks normalized phone digits.
- Phase 5 independent review covered the staging, collision and rollback path of the installer, the rehearsal and privacy observations, the production approvals and the draft retention path. The first rehearsal timed out because the account form lists the newly attached result as a recent analysis. The corrected test selects that entry. A screenshot and a hit-test also showed that the default 700 × 650 partner popup clipped the buttons. Compact spacing at short heights keeps the controls reachable, including their 44 px hit targets. The final one-command run passed, and the screenshots, installer tests and review evidence are in the Phase 5 archive.

## Deviations

- Intermediate phase files call for a merge into `develop` after individual phases. Juan asked for the merge after all phases. Each phase still has a separate candidate and verification boundary on the same local branch.
- The Vercel functions keep shared handler modules under `demo-sites/bakery/lib/`. Vercel discovers modules in `api/` as function entry points, so that directory contains just the two public wrappers.
- The demo scores 36 over local HTTP and 40 over HTTPS before installation. The local crawler confirms 35 passed weight of 97 checked. HTTPS adds the 4-point transport check. The earlier worksheets assumed HTTPS.
- The stored form structure has a 256 KiB budget per snapshot within the existing publication size limit. This bounds the new data for sites that fill the per-page extraction limits.

- Phase 2 model receipts use structured status, safe recovery text and the source page. The browser displays the site's receipt details locally because arbitrary merchant response text can repeat personal information or contain instructions. A bakery reference appears in that local display.
- Forms with a read-only control, an unsupported input, a sensitive payment or security field, or a choice the model cannot map safely remain on their source page. The analysis lists why each of those forms was skipped.
- The plan says private previews keep an empty bridge manifest. The prior route served the bridge page but returned 404 for its manifest, and also served unused vendor templates. The private route now serves an explicit empty manifest and the bridge page. It exposes no shared action module.
- The shared write returns a fixed receipt and the form kind. It omits even a reference-shaped string from the merchant so a site cannot put personal values into the partner model’s request. The installed assistant can display the bakery’s reference locally.
