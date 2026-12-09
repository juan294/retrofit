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
- The first Phase 5 gate on `371197a0c5a5a5b8eae1954b46479851ea1ae71d` exceeded the five-second default in the full-install test under coverage. Its assertions compare every generated file. The test now compares against the bundle it already generated and allows up to 20 seconds. The interrupted gate's log and partial reports are archived in `.local/runs/2026-12-08-agent-acts/phase-5-install-timeout`. Its database and performance services had completed and cleaned up before the runner stopped.
- The standalone rehearsal originally inherited the release gate's Playwright output paths. It now writes its artifacts under `.local/demo-rehearsal/results/` and reports to the terminal, so daily rehearsal leaves the release reports available. The gate on `8f3b5414758605b42a2a328972d30b7292590859` was stopped after test cleanup to verify this correction on the final candidate. The interrupted run is in `.local/runs/2026-12-08-agent-acts/phase-5-rehearsal-output-review`.

## Validation repair

The 8 December review on `5aade7e` is preserved in `docs/agents/validation-report.md`. Its earlier evidence remains in the original five phase archives. The repair evidence is in `.local/runs/2026-12-08-agent-acts-validation/`. See `analysis.txt` for the tested commit and suite results. Juan's manual acceptance and the runbook's production approvals stay open.

- V1 and V11. The demo keeps a short-lived, signed session in tab storage scoped to the exact page origin and inference router. A reload revalidates the session with the models endpoint. Expired or rejected tokens are discarded. The signed bearer goes only to Retrofit's expected methods and endpoints. Reloads within a live session reuse the network allocation. New sessions and judge access retain their existing caps. Synthetic model catalogs are limited to the exact free endpoint and the provider draft in the setup UI.
- V2, V3, V4 and V12. Address parts and dates of birth are personal fields. Repeated equivalent forms share one action. Distinct actions take priority when the six slots fill. Forms with hidden controls or a default that can affect step validation stay tied to their source page. The snapshot keeps only the presence of that default. Live duplicates can be submitted only when their controls, hidden values and submission rules agree. Ambiguous forms and installs on a different origin link visitors to the source page.
- V5 through V7. The release inventory now requires the form, bridge, demo inference and installation safety tests. The installer tests cover the original-directory guard, exclusive lock, rollback, cleanup failure and retry. Browser coverage exercises Escape, a reload after an unknown outcome and the skipped-form disclosure. The vendor handshake test verifies rejection of a window opened after 120 seconds. The 180-second execution timer applies after a connection, and the vendor's pending Open prompt can remain visible until the visitor acts.
- V10 and V13. Partner writes require exact HTTPS origins outside loopback. The named Harbor HTTP test origin is accepted only from the exact loopback bakery fixture. The rehearsal passes one selected booking date through the mock model and expected POSTs.
- V15. The runbook marks the narration as draft, names the newly created project in its linking step, and points to the current source for the cache interval.

## Deviations

- Intermediate phase files call for a merge into `develop` after individual phases. Juan asked for the merge after all phases. Each phase still has a separate candidate and verification boundary on the same local branch.
- The Vercel functions keep shared handler modules under `demo-sites/bakery/lib/`. Vercel discovers modules in `api/` as function entry points, so that directory contains just the two public wrappers.
- The demo scores 36 over local HTTP and 40 over HTTPS before installation. The local crawler confirms 35 passed weight of 97 checked. HTTPS adds the 4-point transport check. The earlier worksheets assumed HTTPS.
- The stored form structure has a 256 KiB budget per snapshot within the existing publication size limit. This bounds the new data for sites that fill the per-page extraction limits.

- Phase 2 model receipts use structured status, safe recovery text and the source page. The browser displays the site's receipt details locally because arbitrary merchant response text can repeat personal information or contain instructions. A bakery reference appears in that local display.
- Forms with a read-only control, an unsupported input, a sensitive payment or security field, or a choice the model cannot map safely remain on their source page. The analysis lists why each of those forms was skipped.
- The plan says private previews keep an empty bridge manifest. The prior route served the bridge page but returned 404 for its manifest, and also served unused vendor templates. The private route now serves an explicit empty manifest and the bridge page. It exposes no shared action module.
- The shared write returns a fixed receipt and the form kind. It omits even a reference-shaped string from the merchant so a site cannot put personal values into the partner model’s request. The installed assistant can display the bakery’s reference locally.

- Validation V8. Choice values from public forms remain untrusted site data in the model schema. Keep the submitted values to preserve the tool contract. Each value is limited to 256 characters, each field to 50 choices, and each tool to 4,096 bytes. The browser checks the live form and requests confirmation before a write. Replacing merchant values with opaque identifiers would change the generated tool contract.
- Validation V9. The plan names Retrofit's free router and the bakery in Harbor's connection policy. Harbor also permits the exact preset provider origins so a visitor can use their own key if free AI is unavailable. The test checks the full list and the separate bakery frame restriction.
- Validation V14. The generated `site-forms.json` specifies `dryRun` or `installed`. The demo adapter passes a marker to the runtime and substitutes the real bearer only on Retrofit inference calls. `DEMO_BAKERY_ORIGIN` is a validated runtime variable. The ordinary bundle browser case uses an origin outside the demo allow-list to verify the existing key prompt.
- Recording risk R1. Phase 3 used the same hourly new-session counter for first-party visitors and allowed demo sites. Two demo sites can need eight tokens in one hour, because each token lasts 15 minutes. Give each allowed origin its own hourly per-network counter with the existing limit, six by default. This can admit more sessions per network across all origins combined. Model calls still share the public inference budget and its caps. Judge sessions and the first-party counter keep their existing rules. The follow-up starts from `28eb4e5`. See `.local/runs/2026-12-08-agent-acts-retake-quota/analysis.txt` for the tested commit and results.

## Owner acceptance (2026-12-09)

- Juan watched the headed rehearsal and answered "accepted". This accepts the demo's manual review: the bakery page, the booking dialog, the Harbor chat and the shot list. It does not authorize any production release, Vercel project, domain, DNS record, production variable, recording upload or Devpost submission. Each of those still needs its own approval (`docs/release/demo-runbook.md`).
- Rehearsal evidence on `5ab16d1`: `pnpm test:e2e e2e/demo-arc.spec.ts` passed headless in 20.6 s. The headed runs on 9 December (two from a Codex session, one from this session) stopped with "Target page, context or browser has been closed" at different steps (the before score and the after score), each after 3 to 14 s. Playwright's browser log shows that the browser process did not crash: it exited with code 0 and no signal, and only after the test page was closed. The closure probably came from outside the test, because several sessions were driving or replaying the browser at the same time (INFERRED). For a watched rehearsal, run one session at a time and leave the Chromium window alone until the run ends.

## Production demo setup (2026-12-09)

Juan approved these three steps in this session after the Marky session relayed his "go ahead". He also decided that the model badge and the Harbor consent fold get no code change: the crew crops the badge and records Harbor in a taller window.

- **Bakery project:** Vercel project `demo-bakery` (`prj_6zaWacUDqKkUA9TtbtX1hj2WhFF7`), created by the CLI with no connected Git repository. Its source is a clean copy of `demo-sites/bakery/` from the v0.6.0 tag, kept outside the checkout at `retrofit-demo/bakery-before/`.
- **Domain:** `demo-bakery.thecreativetoken.com`, attached to the project. Route 53 has a CNAME to Vercel's team target, matching the Retrofit and Harbor hosts (change `C0156256LQT71LJG8CTC`, INSYNC). TLS verifies.
- **Before deployment:** `dpl_6PyFsRQaPkwNwyP6XD9ohFq9qm51`. The homepage and menu return 200, `/book` redirects to the form, and `/agent-manifest.json` returns 404.
- **Baseline score:** Retrofit's public score API gives 40 of 100 (score/v2), with 7 of 15 checked checks passing, read at 2026-12-09T07:37:00Z and cached until 2026-12-10T07:37:00Z. This confirms the projected HTTPS before score.
- **Retrofit variables:** `DEMO_BAKERY_ORIGIN` and `FREE_AI_DEMO_ORIGINS` (bakery and Harbor) are set in Vercel Production. The production redeploy of `792d46a` is `dpl_BsMkQSMJk7vqydWWcp3JQTPK7Adr`, and it serves both Retrofit hosts.
  - Harbor's network links the bakery.
  - The session endpoint answers 200 to the bakery origin and 403 to an unlisted origin.
  - Production evidence passed 24 of 24 cases again, and the analyzer accepted it.
- **Before cue:** sent to the Marky session.
- **Ownership claim:** Juan approved the DNS claim and signed in to his Retrofit account in Chrome himself. From that account, Retrofit analyzed the bakery (40 of 100, the cached read) and started a DNS claim for `demo-bakery.thecreativetoken.com`. Route 53 holds the TXT record at `_retrofit-verification.demo-bakery.thecreativetoken.com` (change `C08369451EANMSH4Q1F4F`, INSYNC). Route 53, 1.1.1.1 and 8.8.8.8 served it. The claim check reported "Verified on 9 December 2026" at 08:09 UTC, and the claim now offers Publish. Keep the TXT record while the claim is in use. The same account must download the bundle, request the reread and publish.
- **Installed copy (local, not deployed):** from Juan's account, Retrofit's bundle for analysis `823905479d06a95d1ff539a18c196a9b` was downloaded through Chrome (540,365 bytes, SHA-256 `15fdc8aa…81d7`). A copy is kept at `retrofit-demo/bundles/`, and the extracted bundle is at `retrofit-demo/bundle-extracted/`.
  - `retrofit-demo/bakery-after/` is a fresh copy of the v0.6.0 bakery. `tools/demo/install-bundle.mjs` (unchanged since v0.6.0) installed the bundle into it. `public/bridge/partners.json` lists only `https://demo-harbor.thecreativetoken.com`.
  - Against the before copy, only `vercel.json` (the seven merged header rules) and the new `public/` files differ. The original pages are unchanged.
  - A local fixture smoke test on port 3012 served `/`, `/menu`, `/assistant/`, the manifest, the network, `links.json` and `.well-known/nsdeploy.json` with 200, and the four agent files with `Access-Control-Allow-Origin: *`. The port was released afterwards.
  - The copy is linked to the `demo-bakery` project, ready for `vercel deploy --prod`.
- **Before takes:** the Marky session reported shots 1 and 2 recorded against `dpl_6PyFsRQaPkwNwyP6XD9ohFq9qm51` between 08:12 and 08:14 UTC, with no reread.
- **After deployment:** Juan approved the installed deployment and the owner reread. `vercel deploy --prod` from `retrofit-demo/bakery-after/` produced `dpl_B3sn16JwJfDSGSiMVg3NXj78Vjr7`, READY and aliased to `demo-bakery.thecreativetoken.com`.
  - `/assistant/`, the manifest, the network file, `links.json`, `.well-known/nsdeploy.json` and `bridge/partners.json` return 200, and `bridge/partners.json` lists only Harbor.
  - Vercel serves `Access-Control-Allow-Origin: *` on every static file of this deployment, the bakery pages included. The local fixture sends it only on the agent files.
- **Reread timing:** the last real read was 07:37:00Z, so the owner reread window opens at 08:37:00Z. An owner analysis at 08:17Z (`f9da62742fc88fd9fc0f17d2e2d13f21`) returned the cached 40/100 read, as designed.
- **Owner reread:** at 08:37:50Z, an analysis from Juan's verified account replaced the read (report `e81495a3ac1b72eb2591a20c08959c14`). The score went from 40 to 71 (score/v2), with 10 of 15 checked checks passing and agentic web at 30/30. Structured data stayed at 0/23.
  - The public score API agrees (fetchedAt 2026-12-09T08:37:50.893Z, cached until 2026-12-10T08:37:50Z).
  - The handoff's local rehearsal figure was 36 to 67. Use the production figures in the video.
- **Marky sign-in:** Juan's sign-in in the Marky capture browser hit the hourly sign-in link limit. It resets at 09:00Z, and the production limit was not changed.
- **Publishing:** with Juan's approval, the bakery was published from his account.
  - The public report `https://retrofit.thecreativetoken.com/s/demo-bakery.thecreativetoken.com` shows 71 / 100.
  - The badge `https://retrofit.thecreativetoken.com/badge/demo-bakery.thecreativetoken.com.svg` has the title "Agent-ready 71/100 · verified by Retrofit".
  - The embed HTML links the badge to the report.
- **Live booking checks:** Juan approved them, all on `dpl_B3sn16JwJfDSGSiMVg3NXj78Vjr7`, with fictional details (Rosa Demo, rosa-demo@example.test, 2026-12-20 12:30, two people, inside).
  - **Partner check:** `check_partner.mjs` against `https://demo-bakery.thecreativetoken.com/site_demo_bakery_thecreativetoken_com`, with Harbor as the origin, reported OK. It warned that `action-bridge.html` redirects to `/bridge/action-bridge` because of the bakery's `cleanUrls`, and the runtime follows the redirect. Its output is in `.local/runs/2026-12-09-v0.6.0/check-partner-bakery.log`.
  - **Direct booking:** the installed assistant opened the confirmation dialog with the right values. Confirming made exactly one POST `/api/book` (09:12:54Z, 200), and the page showed reference `LL-A2C01F`.
  - **Harbor read:** the consent card appeared before any bakery request. After Allow, Harbor answered "The bakery opens at 09:00 on Sunday."
  - **Harbor booking:** after consent and "Open Larch & Loaf Bakery", the bakery window opened on the bakery origin, naming Harbor as the requester. Juan confirmed in that window himself, because Chrome automation could not reach the pop-up. The bakery logged a second POST `/api/book` (09:17:46Z, 200). Harbor's chat received the outcome, and neither the name nor the email appeared in Harbor's chat.
  - **Model wording:** in both flows, the model's closing sentence tells the visitor to "check your email", but the demo sends none. This is a wording issue for the video, not a defect in the action path.
  - **Automation note:** 1Password's inline menu on the chat input blocked Chrome automation clicks. A page script drove the input instead.
- **Handoff:** the public URLs, references and session counts were sent to the Marky session for shots 4 to 6. Nothing needs cleanup: the bakery endpoint is stateless.

## Recording status and follow-ups (2026-12-09)

The Marky session reports every shot recorded against v0.6.0:
- shot 4: the badge and the public report;
- shot 5: a direct booking, reference `LL-8100D6`, at about 09:20Z;
- shot 6: the full Harbor exchange, good take at about 09:30Z.

Two Harbor takes failed (about 09:21Z and 09:22Z) and sent nothing to the bakery. Two Harbor takes submitted through the bakery window and are kept as backups. The bakery's Vercel logs show six POST `/api/book` requests, all 200, at 09:12:54Z and 09:17:46Z (the operator checks) and at 09:20:06Z, 09:24:55Z, 09:27:36Z and 09:31:01Z (Marky takes 07, 10, 11 and 12). Keep the bakery (`dpl_B3sn16JwJfDSGSiMVg3NXj78Vjr7`) and Harbor deployments, the claim and its TXT record in place until Juan approves the final cut.

Follow-ups for a later release (no action for the film, not yet triaged):
- After a confirmed booking, the model's closing reply suggests further action: "check your email" (both flows), and Harbor's "Please check the bakery's website to review and complete your booking with your contact details". The demo sends no email, and the booking is already submitted. Consider guidance in the action result or the front-agent instructions so the reply states that the request was sent and what happens next.
- Marky observed that the badge embed code appears only on `/account`. This is unverified against the product intent, because the embed is meant for the owner and the badge links visitors to the public report. Review whether the public report should show or explain the badge.
