# Phase 5: demo rehearsal and release preparation

Plan: `docs/plans/2026-12-08-agent-acts-demo.md`. Entry: Phases 1-4 accepted and integrated on `develop`.

## Goal

The whole demo arc runs locally from one command, the texts and records match the new behavior, and every external step needed for recording is listed with its authorization gate. No external action happens in this phase.

## Changes

### 1. Rehearsal test (owns new `e2e/demo-arc.spec.ts`, `tools/demo/**`)

One Playwright spec, in the order of the video, with the mock router and loopback hosts:

1. Analyze the bakery (before): score equals the Phase 1 expectation; the inspection map completes.
2. Preview: ask for a table; dry-run dialog; receipt says nothing was sent.
3. Sign in and claim the bakery (meta tag on the fixture; production uses the DNS record, see the runbook), so the owner's one-hour new-read rule applies.
4. Download the bundle; `tools/demo/install-bundle.mjs` copies `site/` into a temporary copy of `demo-sites/bakery/public` and merges the headers, exactly as the README tells an owner; restart the fixture in installed mode.
5. Analyze again with the test clock past the one-hour rule (`src/lib/crawl/jobs.ts:136-146`): score equals the after expectation (Phase 1 value plus the three agentic-web checks; INFERRED 71, confirmed by the test).
6. Publish; the badge SVG answers with the new score.
7. Installed assistant with free AI (Phase 3): booking with typed details; the fixture server receives one POST.
8. Harbor chat: consent, shared read, booking in the bakery window.
9. Privacy scan over every model request body of the run.

### 2. Runbook and shot list (owns new `docs/release/demo-runbook.md`)

- Shot list for a video under 2 minutes, matching the arc, with the line Juan says in each shot (his own voice; the rules ask for the entrant explaining, not AI generated), what is on screen, and the timing. No third-party marks on screen: only Retrofit, the bakery and the harbor demo.
- Production preparation in order, each marked "needs Juan's authorization": release of Retrofit through `docs/release/release-playbook.md` (with `FREE_AI_DEMO_ORIGINS` and `DEMO_BAKERY_ORIGIN` set in production); creating the bakery Vercel project with no git integration and adding its subdomain; deploying the bakery "before" state (`vercel deploy --prod` from `demo-sites/bakery`); DNS TXT claim for the bakery host; recording the "before" segments; installing the bundle and deploying the "after" state; waiting the one-hour rule before the new read; recording the rest.
- Pre-recording checks against production: `/api/version` commit, bakery score before and after, a real booking, the harbor call, the badge, `check_partner.mjs` on the bakery network.
- Reset: how to take the bakery back to "before" for a retake (redeploy the before state; the 24-hour cache, `src/lib/config.ts:135`, means a new before-read needs a new analysis after the cache expires or a fresh host).

### 3. Texts and records (owns `CHANGELOG.md`, `docs/research/score-tool-contract.md` if affected, `src/app/privacy/**`, `tests/site/legal-texts.test.ts`, `docs/technical-overview.md`, `docs/agents/devpost-spec-section.md`, `.rpi/release-profile.json` known issues)

- Changelog `[Unreleased]`: confirmed form actions, dry run in previews, shared reads (AS-M1 fixed), shared bookings for listed partners, free AI for Retrofit's demo sites.
- Privacy notice: what a publication keeps now includes form structure (no values); personal details typed in the dialog go only to the site; nothing typed in the dialog reaches the AI provider or Retrofit.
- Technical overview and the Devpost specification draft: site actions, confirmation, peer sharing, with evidence lines updated.
- Release profile: remove AS-M1 from accepted known issues once Phase 4's evidence is recorded.

## Verification

`python3 .rpi/scripts/rpi-verify.py` on the integrated candidate; `node tools/release/analyze-evidence.mjs <commit>`. Before any integration push, the shared local security review from the global instructions on the frozen candidate.

## Acceptance (Juan)

Watch the rehearsal (headed run), accept the shot list, then decide on each authorization in the runbook.
