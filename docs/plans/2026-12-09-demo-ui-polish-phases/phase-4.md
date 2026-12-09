# Phase 4: rehearsal and v0.7.0 preparation

Plan: `docs/plans/2026-12-09-demo-ui-polish.md`. Entry: Phases 1 to 3 accepted; the same worktree and branch, then the local merge into `develop`.

## Goal

Prove that the restyle does not change the demo facts, show Juan the three screens at the recording size, and prepare v0.7.0 so each production step can be authorized by name.

## Changes (one owner)

### 1. Score unchanged (owns `e2e/demo-arc.spec.ts` additions only)

- `pnpm demo:rehearse` passes with its existing assertions unchanged. They are the oracle: the before score is 36 (`e2e/demo-arc.spec.ts:68`), the after score is 67 and the after outcomes equal the baseline outcomes with exactly the three install checks passing (`:119-120`). A restyle that added or removed a passing check fails here. If it fails, stop and report before any production step, because a reread could then change the published 71.
- New step in the same test, after publishing: open `/s/<host>/score` and check that `score-total` is 67, and snap `06b-score-view` (names `01` to `09` are taken; the docs cite `03`, `07`, `08` and `09`).

### 2. Recording-size screenshots (no repository files)

One headed or headless run that writes, at 3008 × 1692 with device scale 1: the score view, the installed assistant with an answer, the installed booking dialog, Harbor with the consent card, and Harbor's bakery window prompt, into `.local/design/demo-ui-polish/shots/recording-*.png`. Juan reviews them with the Phase 1 to 3 shots.

### 3. Release documents (owns `CHANGELOG.md`, a new release notes file named like `docs/release/2026-12-09-v0.6.0-notes.md` with the actual release date and `v0.7.0`, `docs/release/demo-runbook.md`, `docs/release/demo-recording-handoff.md`, `tools/release/required-tests.json`, `.rpi/release-profile.json`, `docs/release/release-playbook.md` "Present readiness")

- `CHANGELOG.md` `[Unreleased]` → `[0.7.0]` entries: Added (full-screen score view and its link), Changed (installed assistant design and fonts; widget layout on every surface; Harbor layout), Fixed (Harbor's consent card overflow and narrow chat). Name the cascade-layer browser floor (plan, Risks).
- Release notes: scope, the three new test files, accepted known issues carried from v0.6.0, rollback target v0.6.0 `dpl_BsMkQSMJk7vqydWWcp3JQTPK7Adr` (the current production deployment serving `792d46a`), and the effect of a rollback (the score view returns 404; Harbor returns to the old layout; installed bundles keep their own files).
- `required-tests.json`: add the titles of `e2e/score-view.spec.ts`, `e2e/widget-layout.spec.ts`, the new `e2e/bundle-install.spec.ts` cases and the new unit tests. Update only entries whose title a phase changed on purpose (none planned).
- Runbook and handoff: shot 0:49–1:01 shows `https://retrofit.thecreativetoken.com/s/demo-bakery.thecreativetoken.com/score`; record the reinstall steps below; keep every fixture fact (Rosa Demo, 2026-12-20 12:30, 40 to 71, Harbor's partner link).

### 4. External actions, each needing Juan's authorization by name

1. Release v0.7.0 by `docs/release/release-playbook.md` Wave A: local merge into `main`, full gate and analyzer on the merge commit, push review (`push-review.py`), push of `develop` and `main` (the production deployment), production evidence and analyzer, tag last.
2. Production check after deploy: `/s/demo-bakery.thecreativetoken.com/score` shows 71; Harbor serves `/site-assets/retrofit-widget.css` as `text/css`; the bakery's v0.6.0 `/assistant/` still works (it keeps its own files).
3. New bundle download from Juan's verified account (the same account that holds the claim; notes "Ownership claim").
4. Reinstall into a fresh copy of the v0.6.0 bakery (`retrofit-demo/bakery-after-v0.7.0/`) with `tools/demo/install-bundle.mjs`, listing Harbor's exact origin in `public/bridge/partners.json`; compare with `retrofit-demo/bakery-after/` (only `assistant/` files and the README differ).
5. Bakery redeploy with `vercel deploy --prod` from that copy; check `/assistant/`, the manifest, the network file, `bridge/partners.json` and one confirmed booking with the fictional details.
6. No reread: the published score stays 71 unless Juan asks for one. Step 1 of this phase is the evidence that a reread would give the same outcomes.

## Verification

`python3 .rpi/scripts/rpi-verify.py` on the committed integrated candidate on `develop`; `node tools/release/analyze-evidence.mjs <commit>` ACCEPTED; `pnpm demo:rehearse` passed. Record commands, results and the archive path in the notes file.

## Acceptance (Juan)

Accept the recording-size screenshots and the release documents. Then authorize the external actions one by one.
