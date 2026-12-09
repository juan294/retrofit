# Phase 4: sites that call each other

Plan: `docs/plans/2026-12-08-agent-acts-demo.md`. Entry: Phases 2 and 3 accepted and integrated.

## Goal

A partner's agent gets the retrofitted site's shared reads (AS-M1), and, for partners the owner lists, a shared booking that opens a window on the owner's site where the visitor checks the request and types their details. The harbor demo becomes a working chat site that links to the bakery.

## Facts this rests on (VERIFIED 2026-12-08)

- The generated bridge manifest names no module (`src/lib/generate/agent-json.ts:12-13`), so the bridge shares nothing; a peer then gets "No actions exposed to this caller" (`public/runtime/action-transport.js:163`).
- Retrofit's own bridge shares `score_site` with `callerOrigins: ["*"]` (`public/bridge/bridge-actions.js:22-25`); the pattern to copy, with its test `tests/agent/bridge-actions.test.ts`.
- A shared write runs in a window on the owner's origin and may confirm there (`action-transport.js:215-223`); template `tools/agentic-web/templates/bridge/write-window.js`. Upstream rule (`linking.md` at `a631ef9`, "Share writes"): exact `callerOrigins`, never `"*"`; arguments only what the agent knows; return a reference, never what the visitor typed.
- The harbor peer is served by host routing with a no-script CSP (`src/lib/peer/files.ts:9-10,59-66`, `src/lib/peer/host.ts:9`).

## Changes

### 1. Shared reads (AS-M1) `[batch-eligible]` (owns new `public/site-assets/bridge-actions.js`, `src/lib/generate/agent-json.ts`, `src/lib/publish/{files,assets}.ts`, `src/lib/bundle/assets.ts`, `tests/publish/files.test.ts`, `tests/agent/site-bridge.test.ts`)

`site-assets/bridge-actions.js` imports `registerActions` from `../content-actions.js` through a facade that adds `availability: "bridge"` and `callerOrigins: ["*"]` (the reads return only what the public pages show). `bridgeManifest` takes a flag: `/s/<host>` and the bundle name the module; `/p/` previews keep the empty bridge. Served paths and the proxy matcher for `bridge/<file>` (`src/proxy.ts:48`) cover the new file.

### 2. Shared booking window (owns new `public/site-assets/write-window.js`, `public/site-assets/bridge-partners.js`, the bundle's `bridge/partners.json`, `tests/agent/write-window.test.ts`)

- `bridge/partners.json` in the bundle: `{"bookingPartners": []}` by default. The bundle README says how to list a partner's exact origin. Installed bundles only: the published page cannot submit to the site, so `/s/<host>` shares reads only.
- `bridge-actions.js` (top-level await reads `partners.json`; the runtime awaits the module, `action-transport.js:20-21`) registers, for each eligible booking, order or contact form and when the list is not empty, a `bridge`-availability, `irreversible` action with `confirmsInWindow: true`, `callerOrigins` = the listed origins, and the agent-field schema from `site-forms.json`.

```
@ WriteWindow.start(args, ctx) -> {ok, reference?, summary} | {ok:false, reason}
ctx: the bridge's window on the owner origin; site-forms.json; fetch
pre: ctx.callerOrigin is listed; args passed the schema
do:
  1. validate against the live form (same signature check as Phase 2); refuse with the reason
  2. render the window: site name, what will be sent, personal inputs, confirm and Cancel
  3. on confirm, write the same-origin POST (Phase 2 submit function, shared code)
  4. emit only reference, kind and summary; never typed values
br: Cancel -> {ok:false, reason:"The visitor cancelled. Nothing was booked."}
fail: POST error after start -> throw (unknown)
```

The submit, signature and parsing functions move to one module that `site-actions.js` and `write-window.js` both import.

### 3. Harbor demo chat page (owns `peers/demo-harbor/**`, `src/lib/peer/{files,host,rewrites}.ts`, `src/proxy.ts` peer branch, `next.config.ts` tracing, `e2e/bridge.spec.ts`, `e2e/conformance.spec.ts`)

- `peers/demo-harbor/public/index.html` gets a chat section that boots the vendored runtime from the harbor host (serve `runtime/**` and Retrofit's `site-assets/runtime-icons.js` under that host; peer CSP gains `script-src 'self'` for that page only and keeps `connect-src` to Retrofit's free router and the bakery origin).
- `harbor_tours` network: a link tool to the bakery network (`https://<bakery host>/<bakery network>`), `allowed_peers` adds the bakery origin, instructions mention lunch or coffee after a tour. The bakery host is a build constant `DEMO_BAKERY_ORIGIN` (loopback in tests).
- The conformance fixtures (`harbor_invalid`, `harbor_loop`) and Retrofit's own call to `harbor_tours` keep passing.

## Tests (write first)

- `tests/agent/site-bridge.test.ts`: both reads shared with `"*"`; with an empty partner list no write; with the harbor origin listed, the booking is offered to harbor and refused to another origin (`websiteToolRefusal`).
- `tests/agent/write-window.test.ts`: refusal before the window; returned object never contains typed values; cancel text.
- `tests/publish/files.test.ts`, `e2e/publish.spec.ts:71-72,212-247`: published bridge now shares reads (`check_partner.mjs` prints "Its bridge loads ..."), frame still unreadable; `/p/` bridge still empty.
- `e2e/partner-booking.spec.ts` (loopback harbor host and bakery on 3012 with the installed bundle, mock router): harbor chat asks the bakery; consent card names the bakery origin; shared read answers; booking opens the bakery window; typed name and email reach only the bakery server; harbor's model requests never contain them; cancel path; popup-blocked path shows the Open button.

## Verification

`python3 .rpi/scripts/rpi-verify.py`; `node tools/agentic-web/scripts/check_partner.mjs` against the local published and installed bakery networks (record the output in the notes).
