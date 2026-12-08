# Plan: the agent acts, sites link, and the demo that shows it

Date: 2026-12-08. Owner: Juan. Notes, decisions and phase status: `docs/plans/2026-12-08-agent-acts-demo-notes.md`.

## Objective

Make every change needed to record the strongest Retrofit demo video. The demo arc (from the 2026-12-08 session) is: a fictional small business site scores low; Retrofit's preview agent fills its booking form and shows the confirmation (a dry run); the owner installs the bundle and the score rises; the installed assistant makes a real booking after the visitor confirms; a partner site's agent asks the bakery for a table and the visitor confirms in the bakery's own window.

The brief names the gap this closes: "The demo must show the agent acting and two sites calling each other" (`docs/research/2026-11-14-retrofit-brief.md`, Positioning). Today generated agents only read: `site_guide` has two read tools and tells the visitor "I can't do this for you here" (`src/lib/generate/network.ts:139,195`), and a partner calling a published or installed agent gets no tools (AS-M1, `docs/agents/pre-launch-report.md:425-435`, `CHANGELOG.md` 0.3.0 Known issues).

## Owner decisions (Juan, 2026-12-08)

- D1, actions: Retrofit turns the site's own HTML forms (booking, order, contact, sign-up) into confirmed actions. The agent fills only non-personal fields. The confirmation dialog asks the visitor for personal fields (name, email, phone, address), so they never reach the model. The installed assistant submits on the owner's origin; the preview (`/p/`) and the published page (`/s/<host>`) show the same dialog as a dry run and send nothing.
- D2, demo site: a separate static site with one serverless booking endpoint, source in this repository at `demo-sites/bakery/`, deployed with the Vercel CLI as its own project at a `thecreativetoken.com` subdomain. On camera, "install" is copying the downloaded `site/` folder in and deploying. Creating the project, the domain and each deploy need Juan's authorization for that action.
- D3, cross-site: fix AS-M1 (shared reads) and add a shared booking. The harbor demo site gets a working chat page; after consent its agent asks the bakery, and a booking opens the bakery's own window where the visitor confirms (the organizers' write-window pattern).
- D4, AI on demo sites: Retrofit's free AI also serves an allow-list of Retrofit-owned demo origins, with the public pool's caps, so the bakery and the harbor chat need no key and judges can try them free.

Earlier accepted decisions this plan keeps: option 1 of the write-confirmation spike (every state-changing action is `irreversible`, listed in `agentTools`, confirmed by the runtime; `docs/plans/2026-11-15-retrofit-url-to-preview-notes.md:231`); vendored files are never edited (`pnpm vendor:verify`); a visitor's key stays in the browser; previews of unclaimed sites stay private and unofficial; consent before any third-party contact.

## Specification and runtime baseline

- Vendored runtime: `cognizant-ai-labs/agentic-web` at `05165377aca457381bd41b5c05e7a26cd23e6d74` (`vendor/agentic-web.json`).
- Upstream read on 2026-12-08 at `a631ef9a6cd86f96fba31b368b74d7c0178260b7` (`git ls-remote`). `gh api .../compare/0516537...a631ef9` lists 225 commits; the specification file `docs/worldwide_agentic_web_mvp_spec.md` is not among the changed files (VERIFIED). Changes are to the listing, examples, the skill's guidance (`skills/agentify-website/references/site_actions.md`, `linking.md`) and the skill's runtime copy. This plan does not re-vendor; it follows the upstream guidance where the vendored runtime supports it.
- Runtime facts used (VERIFIED in `public/runtime/`): `website_*` tools need a name in `agentTools` and `local-only` availability, and `irreversible` needs a confirm callback (`runner.js:144-156`); the confirm function is chosen at `runner.js:376`; the UI default is `reviewActions` (`ui.js:602`); action modules load only on their own origin (`action-transport.js:14`) and `registerActions` is awaited (`:20-21`); a bridge shares entries that are not `local-only` and whose `callerOrigins` match (`:201`); a shared write opens a window on the owner's origin and may set `confirmsInWindow` (`:215-223`); the router call sends `Authorization: Bearer <key>` (`llm.js:118`).

## Phases

1. [Phase 1](2026-12-08-agent-acts-demo-phases/phase-1.md): the demo bakery site (before state) and form capture. Bakery source and local server, richer form extraction, the form classifier, forms kept in the agent snapshot.
2. [Phase 2](2026-12-08-agent-acts-demo-phases/phase-2.md): confirmed form actions. Tool contract (via `rpi-tool-design`), generated `site-forms.json`, Retrofit's site actions module, the confirmation dialog with personal fields, dry run on `/p/` and `/s/`, real submission in the installed bundle, unknown-outcome guard, new grounding rules.
3. [Phase 3](2026-12-08-agent-acts-demo-phases/phase-3.md): free AI for demo origins. Allow-listed origins get a short-lived bearer token from the session endpoint; bundles for those hosts point at the free router.
4. [Phase 4](2026-12-08-agent-acts-demo-phases/phase-4.md): sites that call each other. AS-M1 shared reads for published and installed agents, a shared booking window, and the harbor demo chat page that links to the bakery.
5. [Phase 5](2026-12-08-agent-acts-demo-phases/phase-5.md): demo rehearsal and release preparation. A local end-to-end rehearsal of the whole arc, the demo runbook and shot list, changelog, tool-contract and legal texts, and the list of external actions that need authorization.

Phases are sequential: 2 needs 1's forms, 3 is independent of 2 in code but 4 needs 2 and 3, and 5 needs all. Each phase follows the project loop (implement, independent review, repair, simplify, verify) and stops for Juan's acceptance unless he authorizes continuation. Phase status lives in the notes file.

## Success criteria

Automated (each phase, then the integrated candidate):

- `python3 .rpi/scripts/rpi-verify.py` passes every declared check on the committed candidate, and `node tools/release/analyze-evidence.mjs <commit>` accepts it.
- `pnpm vendor:verify` still reports every vendored file unchanged.
- Each phase's named new tests fail before its change and pass after it (TDD, `.rpi/rules/testing.md`).
- The integrated rehearsal `e2e/demo-arc.spec.ts` (Phase 5) passes: bakery before score, preview dry run, installed bundle, after score, a real booking through the dialog, a partner booking through the bakery window, and no personal field in any model request body.

Manual (Juan):

- Watch the rehearsal on the local stack and accept the dialog wording, the bakery page and the harbor chat page.
- Authorize, one by one, the external actions listed in Phase 5 (production release, bakery Vercel project and domain, the production allow-list variable, the harbor change in production).
- Record the video after the production checks in the runbook pass.

## Stuck states and recovery

| State | Who sees it, and what | How it ends | Test |
| --- | --- | --- | --- |
| A form is not eligible (password or file input, off-origin action, GET search, inline submit handler) | The agent has no action for it. Its instructions say to give the page link for tasks it cannot do, and the report lists each skipped form with its reason | The owner changes the form, or the visitor uses the page | Phase 1 classifier cases; Phase 2 network text test |
| The visitor declines the dialog | Chat: the agent says nothing was sent (receipt `cancelled`) | Ends at once; the visitor can ask again | Phase 2 e2e decline case |
| The live form no longer matches the saved form (fields renamed or removed) | The dialog does not open; the agent gets the refusal "This form changed since Retrofit read the site. Use the page: <url>" and passes it on | The owner downloads a new bundle; the visitor uses the page | Phase 2 installed e2e case with a changed fixture form |
| The site answers the submission with an error status | Receipt `succeeded` with `ok: false` and "The site answered <status>. Nothing is confirmed. Use the page: <url>" | The visitor uses the page | Phase 2 installed e2e case |
| The submission times out or the network fails after it starts | Receipt `unknown`; the agent says the request may have gone through and not to repeat it | A repeat of the same call in that page is refused with "Your last request may have gone through. Check your email or the site before you try again." Reloading the page clears it | Phase 2 unknown-outcome and repeat-guard cases |
| Dry run in the preview or published page | The dialog title and button say "Preview only: nothing will be sent"; the receipt says so and names the install step | The owner installs the bundle | Phase 2 preview e2e case |
| A demo origin's free-AI token expires or the pool cap is reached | The assistant status line shows the free path's existing visitor text and offers the AI model settings | A new token is fetched on the next boot; caps reset by the existing rules | Phase 3 token expiry and cap cases |
| An origin outside the allow-list asks for a token | 403 with "Open Retrofit at its own address to use the free AI." (existing text); the bundle then shows the key panel | The owner adds a key or the origin is allow-listed by Juan | Phase 3 cross-origin refusal case |
| A partner not listed in `bridge/partners.json` asks for a booking | The partner's agent gets no booking tool, only shared reads, and its instructions say to give the bakery's link | The owner lists the partner's origin | Phase 4 bridge catalog case |
| The browser blocks the booking window | The runtime's own chat message with an Open button (`ui.js`, `setActionWindowPrompt`) | The visitor can retry Open before the 120-second bridge handshake deadline. If the prompt is still open when that deadline expires, a late Open closes without sending the action. The 180-second execution timeout applies only after the handshake | Phase 4 e2e popup case |
| The visitor cancels in the booking window | The partner agent gets `ok: false` with "The visitor cancelled. Nothing was booked." | Ends at once | Phase 4 e2e cancel case |

## Consumer sweep

Commands run on 2026-12-08 at `621f5e7`; each phase reruns its own before changing a shared shape.

- `grep -rn "agentSnapshot\|AgentSnapshot" src tests e2e tools`: `src/lib/publish/publish.ts:9,81`, `src/lib/accounts/supabase.ts:100`, `src/lib/accounts/data.ts:186-187,214`, `src/lib/accounts/memory.ts:81`, `src/lib/generate/network.ts:12,153`, `tests/publish/stored.test.ts`, `tests/publish/setup.ts:69`, `tests/accounts/data-contract.ts:783`, `tests/site/legal-texts.test.ts:128`, `tests/helpers/agent-snapshot.ts`. Phase 1 covers all (forms added to the agent snapshot, publication size cap `MAX_PUBLISHED_SNAPSHOT_BYTES` at `data.ts:435` unchanged, privacy notice text updated in Phase 5).
- `grep -rln "FormExtract\|\.forms\b" src tests e2e`: `src/lib/snapshot/types.ts`, `src/lib/fetch/extract.ts`, `src/lib/score/checks.ts`, `tests/fetch/extract.test.ts`. Phase 1 covers all; `act.form-labels` must keep its result (golden `tests/fixtures/expected-scores.json` unchanged).
- `grep -rln "content-actions" src tests e2e tools/release next.config.ts`: 22 files (`src/lib/bundle/assets.ts`, `src/lib/publish/{files,assets}.ts`, `src/lib/generate/network.ts`, `src/lib/preview/{artifacts,fetch-guard}.ts`, `src/lib/snapshot/types.ts`, `next.config.ts`, `tools/release/required-tests.json`, tests under `tests/{snapshot,security,bundle,publish,generate,preview,vendor}`, `e2e/{publish,hostile-output,provider-switch}.spec.ts`). Phase 2 covers all: `actions.module` changes to Retrofit's `./site-actions.js`, which imports the unchanged `content-actions.js`.
- `grep -rn "bridgeManifest\|shares no actions" src tests e2e`: `src/lib/generate/agent-json.ts:13,22`, `src/lib/publish/files.ts:40`, `e2e/publish.spec.ts:72` (and `:212-247`), `e2e/conformance.spec.ts:27`, `tests/publish/files.test.ts:81-92`. Phase 4 covers all; `/p/` previews keep an empty bridge.
- `grep -rln "can't do this" src tests e2e`: `src/lib/generate/network.ts`, `tests/fixtures/runtime-requests/bakery-session.json`. Phase 2 covers both (the fixture is a recorded request body; regenerate it with its documented tool or exclude it with a reason in the phase notes).
- Free path: `isSameOrigin` in `src/lib/inference/session.ts:146,204` and `src/lib/inference/proxy.ts:219`. Phase 3 covers both and `src/app/api/inference/v1/models/route.ts`.

## Out of scope

Re-vendoring the runtime; changing score/v2 rules (the bakery's rise comes from the three agentic-web checks a full install passes); stored bookings or emails (the demo endpoint is stateless); actions on checkout, login or account pages (the crawler never reads them, `src/lib/fetch/crawl.ts:22`); `write`-effect cart actions; billing; CI routing (Sutura owns it).
