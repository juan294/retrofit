# Phase 2: confirmed form actions

Plan: `docs/plans/2026-12-08-agent-acts-demo.md`. Entry: Phase 1 accepted; its commit integrated on `develop`.

## Goal

A generated agent can fill a site's form and, after the visitor confirms, submit it. In the installed bundle the submission is real and same-origin. In the preview (`/p/<id>`) and the published page (`/s/<host>`) the same dialog runs as a dry run and nothing is sent. Personal fields are typed in the dialog and never reach the model or Retrofit's servers.

## Step 0: tool contract (before code)

Run `rpi-tool-design` against the bakery fixture's real initial state (Phase 1) and write `docs/research/form-action-tool-contract.md`, in the shape of `docs/research/score-tool-contract.md`: tool names by effect, descriptions, argument schemas, the receipts for every outcome, and clean and vague role-play transcripts (for example "table for two tomorrow at seven", "can you book us in", "send them a message saying we're late"). Read `.rpi/rules/webmcp.md` and the upstream `skills/agentify-website/references/site_actions.md` at `a631ef9` (saved in the notes). The contract is the oracle for the generator tests below; Juan reviews it with the phase.

Naming rule from the contract draft: booking -> `request_booking`, order -> `place_order`, contact -> `send_message`, signup -> `sign_up`, other -> `submit_<slug of heading>`; a second form of a kind gets `_2`. At most 6 form actions per site (the free router allows 16 tools, `src/lib/config.ts:366`).

## Changes

### 1. Generated form data (owns `src/lib/generate/forms.ts`, `src/lib/generate/network.ts`, `src/lib/generate/agent-json.ts`, `tests/generate/**`)

- `formActions(snapshot)` builds `site-forms.json`: for each eligible form, the action name, kind, page URL, action URL, method, enctype, the agent fields as a JSON schema (allowed keywords only, `public/runtime/actions.js:70-83`; `enum` from options; `maxLength`, `minimum`, `maximum` from the form, looser never stricter; every field with a `description`), the personal fields (name, label, type, autocomplete, required, maxLength), the hidden field names, and a field signature (sorted visible names) used to detect a changed form.
- `generateNetwork` lists the form action names in `actions.agentTools` after the two reads, sets `actions.module` to `./site-actions.js`, and rewrites the `site_guide` instructions: what each action does, that the visitor confirms and types their own details in the dialog, never to ask for name, email, phone or address in chat, and the grounding rules for `cancelled`, `unknown` (never retry; say it may have gone through), `ok: false` (pass on the reason and the page link) and `dryRun` (say it was a preview and nothing was sent). "I can't do this for you here" stays only for tasks with no action.
- `agentJsonFiles` writes `site-forms.json` next to `site-content.json`. The network still passes `validateNetwork` and the organizers' `build_network.mjs --check` oracle (`tests/generate/oracle.test.ts`).

### 2. Retrofit's site actions module (owns new `public/site-assets/site-actions.js`, `public/site-assets/form-dialog.js`, `public/site-assets/form-dialog.css`, `tests/agent/site-actions.test.ts`)

Retrofit-written browser modules, not vendored. `site-actions.js` imports `registerActions` from `./content-actions.js` (unchanged) and registers one `irreversible`, `local-only` action per entry of `./site-forms.json`. Its mode comes from where it runs: `installed` when its URL's origin equals the form's action origin, otherwise `dryRun`.

```
@ execute(args, ctx) -> receipt          (one per form action)
ctx: fetch, DOMParser, pendingPersonal (set by the dialog), ctx.signal
pre: args passed the schema; the runtime confirmed this exact call
do:
  1. lookup the dialog's personal values for this action (consumed once; absent -> refuse)
  2. br dryRun -> return {ok:true, dryRun:true, wouldSend: field labels, message}
  3. fetch the live page; parse; find the form by action and field signature; read fresh hidden values
  4. compute the body (agent args + personal values + hidden values) in the form's enctype
  5. write POST same-origin with ctx.signal; parse the answer page's title, h1 and first paragraph
  6. emit {ok, status, summary, pageUrl, businessOutcome:"unverified"}
br: live form missing or signature changed -> {ok:false, reason:"This form changed ..."}; status >= 400 -> {ok:false, reason:"The site answered <status> ...", summary}
fail: network error or abort after the POST starts -> throw (runtime reports unknown); record unknown for the repeat guard
risk: personal values must never appear in the returned receipt
```

`form-dialog.js` exports `reviewFormAction(items, forms, mode)`, the confirm hook: for a single item that is one of this module's actions on this origin, it opens Retrofit's dialog (title and sentence per kind, the agent's values as labelled lines, inputs for the personal fields with `autocomplete`, `required` and `maxLength`, a confirm button named after the action, "Don't send"); in dry-run mode the title and confirm button say "Preview only: nothing will be sent". On confirm it stores the personal values for that action and resolves true. It refuses (throws, so the runtime runs nothing and tells the agent) when the same action and arguments ended `unknown` earlier in this page, and when one of its actions is bundled with other items (pattern from `tools/agentic-web/templates/site.js` `review`). Anything else goes to the runtime's default review. The dialog is a native `<dialog>` with focus trap, Escape as decline, 44 px targets and Field Inspection colors in `form-dialog.css`.

### 3. Wiring (owns `src/components/preview/Preview.tsx`, `src/lib/preview/artifacts.ts`, `src/lib/preview/fetch-guard.ts`, `src/lib/publish/{files,assets}.ts`, `src/lib/bundle/{assets,assistant,files}.ts`, `next.config.ts`, `src/proxy.ts`)

- Preview and published page: after boot (`Preview.tsx:155` area), import `/site-assets/form-dialog.js` and set `handle.engine.onActionConfirm` to the hook with the default review as fallback; restore on unmount. Serve `site-actions.js`, `site-forms.json` and the dialog files from `/p/<id>/` and `/s/<host>/` (exact-name lists in `artifacts.ts:27-47` and `publish/files.ts:31-40`, assets in `publish/assets.ts`, tracing in `next.config.ts`). The fetch guard keeps blocking every other origin; dry run needs no network.
- Bundle: add the three `site-assets` files and `site-forms.json` to `site/` (`bundle/assets.ts:18-25`, `bundle/files.ts:28-46`); `assistant/site.js` (`bundle/assistant.ts:38-46`) sets the hook after boot and greets with what the assistant can do, from the action list; the assistant page text drops "Follow the source links to order, book or pay" when the site has actions.

## Tests (write first)

- `tests/generate/forms.test.ts`: the bakery snapshot gives `request_booking`, `send_message`, `sign_up` with the contract's schemas; personal fields never in any schema; a 7th eligible form is left out with a note; ineligible forms absent.
- `tests/generate/network.test.ts`: `agentTools` order, `actions.module`, instructions contain the grounding rules and no "can't do this" for booking; `validateNetwork` and the oracle pass.
- `tests/agent/site-actions.test.ts` (vendored `ActionRegistry`, fetch stubbed at the network boundary, as `tests/agent/bridge-actions.test.ts`): each action registers as `irreversible` and `local-only`; `websiteToolRefusal` offers it only with a confirm callback; dry run sends nothing; installed mode posts the expected body with fresh hidden values; changed signature refuses; 422 returns `ok:false` with the reason; abort throws and the repeat guard then refuses the same call; personal values never in a receipt.
- `e2e/form-actions.spec.ts` with `e2e/support/mock-router.ts` scripting `website_request_booking`:
  - preview of the bakery fixture: the dialog shows the agent's values and the personal inputs, "Preview only" wording, confirm, receipt `dryRun`, no request to 3012;
  - installed bundle served by `tools/demo/bakery-server.mjs --installed` (the `e2e/bundle-install.spec.ts` pattern): confirm with typed name and email, the fixture server receives one POST with those values, the chat shows the reference; decline sends nothing; a changed fixture form refuses; a 422 is reported; a hanging endpoint gives `unknown` and a repeat is refused;
  - privacy: every captured model request body (mock router) is scanned for the typed name, email and phone; none appears.
- Update the consumer-sweep tests in the plan (`content-actions` and "can't do this" lists).

## Verification

`python3 .rpi/scripts/rpi-verify.py`. Run `/simplify` on the phase diff before the gate.

## Acceptance (Juan)

Review `docs/research/form-action-tool-contract.md` and the dialog in the preview and in the installed fixture.
