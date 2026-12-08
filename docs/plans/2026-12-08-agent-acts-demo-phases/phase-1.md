# Phase 1: the demo bakery site and form capture

Plan: `docs/plans/2026-12-08-agent-acts-demo.md`. Entry: `develop` at or after `621f5e7`, clean; a worktree under `retrofit-worktrees/agent-acts`.

## Goal

A realistic fictional bakery site exists in the repository and runs locally, and Retrofit's crawl keeps enough about its forms to build actions from them in Phase 2. No visitor-visible behavior changes in this phase, and every score stays the same.

## Changes

### 1. Bakery site, before state `[batch-eligible]` (owns `demo-sites/bakery/**`, `tools/demo/**`)

- `demo-sites/bakery/public/`: one home page and a menu page, written as a plain small-business site with no agent files. Business name "Larch & Loaf Bakery" (fictional; no trademark search was done; Juan may rename it before deploy, which changes text only). Content: hours, address in a fictional town, menu with prices, a "Book a table" form (date, time select, party size, seating select, name, email, phone, note), a contact form (name, email, message) and a newsletter form (email). Every input has a label; `<html lang="en">`; title and description; a link to `/book` and a `mailto:`. No JSON-LD, no `robots.txt`, no `sitemap.xml`, no `llms.txt`, no `agent-manifest.json`.
- `demo-sites/bakery/api/book.mjs` and `api/contact.mjs`: stateless handlers shared by the Vercel function wrappers (`api/*.js`) and the local server. They validate like a real site (date not in the past, party 1-12, time from the select, email shape), answer a urlencoded POST with an HTML confirmation page "Request received, reference LL-<6 chars>", and answer a refusal with HTTP 422 and the form's error text. They store nothing and send no email; the confirmation page says "Demo site: no booking is made and nothing is stored."
- `tools/demo/bakery-server.mjs`: a Node `http` server for tests on `127.0.0.1:3012` (the port the resource contract reserves for the merchant spike; update its row in `docs/development/resource-lifecycle.md` to "demo bakery fixture, started and stopped by the tests that use it"). Options: `--installed <dir>` serves an extracted bundle `site/` folder over the public files, with the bundle's CORS rules.
- `demo-sites/bakery/vercel.json` and `README.md`: static output, functions under `api/`, no git integration (deploys come from `vercel deploy --prod` in Phase 5, so no Preview deployment is ever created).

### 2. Form extraction (owns `src/lib/fetch/extract.ts`, `src/lib/snapshot/types.ts`, `tests/fetch/extract.test.ts`, `tests/snapshot/**`)

Extend `FormExtract` (`src/lib/snapshot/types.ts:41-52`) and `extractForms` (`src/lib/fetch/extract.ts:205-248`) with: `enctype`, `submitLabel`, `heading` (the nearest preceding heading or the form's `aria-label`), `hasInlineHandler` (an `onsubmit` attribute), and per input `required`, `options` (for `select` and radio groups: value and label, at most 50), `min`, `max`, `maxLength`, `autocomplete`, `placeholder`. `textarea` and `select` are inputs with `type` `textarea` and `select`. Hidden inputs keep their name and `hidden: true` but never their value. Limits stay 50 forms and 100 inputs per form (`types.ts:15-16`). Parsing of stored `snapshot/v1` JSON accepts records without the new fields.

```
@ extractForms(doc, pageUrl) -> FormExtract[]
pre: doc parsed from fetched HTML; treated as data
do:
  1. parse each form: method, absolute action (page URL when empty), enctype, heading, submit label
  2. parse inputs, textareas, selects, radio groups with labels and constraints
  3. compute hasInlineHandler from the onsubmit attribute
  4. emit at most 50 forms, 100 inputs each, hidden values dropped
risk: act.form-labels must read the same visible inputs as before
```

### 3. Form classifier (owns new `src/lib/forms/classify.ts`, `tests/forms/classify.test.ts`)

```
@ classifyForm(form, siteOrigin) -> {eligible, kind, reason?, agentFields, personalFields}
pre: form from the snapshot; siteOrigin is the analyzed origin
do:
  1. validate: POST, action on siteOrigin, enctype urlencoded or multipart, no password or file input, no inline handler
  2. compute kind from heading, submit label, action path and field names: booking, order, contact, signup, other (six languages, task-words.ts style)
  3. compute personal fields: type email or tel, autocomplete name/email/tel/address-*/postal-code, or name/label words (name, email, phone, address) in six languages
  4. emit agentFields = visible non-personal fields; hidden fields stay out of both lists
br: GET forms -> ineligible "search or look-up form"; no visible field -> ineligible
fail: any rule fails -> eligible false with one plain reason
```

Kinds and words are a table in the module, tested case by case (each kind in English and Spanish at least; each ineligibility reason once). A form with only personal fields (newsletter) is eligible: the agent passes no arguments and the dialog asks for the email.

### 4. Forms in the agent snapshot (owns `src/lib/snapshot/types.ts` `agentSnapshot`, `tests/publish/stored.test.ts`, `tests/helpers/agent-snapshot.ts`)

`agentSnapshot()` (`types.ts:182-190`) keeps `forms` for eligible forms only, each with its page URL, so publications and bundles can build actions. The consumer sweep in the plan lists every reader; `MAX_PUBLISHED_SNAPSHOT_BYTES` (2 MiB, `src/lib/accounts/data.ts:435`) is unchanged and a test confirms a 12-page snapshot with 50 forms stays under it.

## Tests (write first)

- `tests/fetch/extract.test.ts`: a form with every new field; hidden value never stored; `act.form-labels` result unchanged for the existing fixtures.
- `tests/forms/classify.test.ts`: the bakery's three forms (booking, contact, signup) eligible with the expected agent and personal fields; each ineligibility reason; Spanish booking form.
- `tests/score/score.test.ts` still matches `tests/fixtures/expected-scores.json` unchanged (no score change).
- New `tests/demo/bakery.test.ts`: the handlers accept a valid booking, refuse each rule with 422 and the page's text, and keep nothing between calls.
- New hand-computed score expectation for the bakery's before state in `tests/fixtures/expected-scores.json` with a `note` naming the rules: expected 40 (passed 39 of 97 checked points; INFERRED from the score/v2 table, to be confirmed by the test before acceptance; if the test disagrees, record the computed value and the reason in the notes before changing the expectation).

## Verification

`python3 .rpi/scripts/rpi-verify.py` on the committed phase candidate. Resource: the bakery fixture server on 3012 is started and stopped by the tests that use it; record any manual run's pid and stop it.

## Acceptance (Juan)

Open the bakery locally (`node tools/demo/bakery-server.mjs`) and accept its look, name and content for the video.
