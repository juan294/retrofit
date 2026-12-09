# Phase 2: shared widget stylesheet and Harbor

Plan: `docs/plans/2026-12-09-demo-ui-polish.md`. Entry: Phase 1 accepted; the same worktree and branch.

## Goal

One Retrofit-owned stylesheet fixes and themes the vendored chat widget on every Retrofit surface (E1). Harbor's consent card stays inside its border at every width, and Harbor's chat uses the available width (E2, E3, D1). The hosted app looks the same as before.

## Changes

### 1. The stylesheet (one owner, first; owns new `public/site-assets/retrofit-widget.css`, `src/lib/generate/site-assets.ts`)

Classes go on the runtime mount (the element passed to `boot`). Every colour is a Field Inspection token with its value as the fallback, as in `public/site-assets/form-dialog.css:8-12`, so the file works without the app's `:root`. The file holds no URL and no host name (`tests/bundle/files.test.ts:56`).

- `.rf-widget` (layout and wrapping; all surfaces):
  - Composed layout as a grid on `[data-ns-layout="composed"]`, `container: rf-widget / inline-size`: header row, then chat, then agents, then settings. `@container rf-widget (min-width: 60rem)`: chat and agents side by side, `minmax(0, 1fr) minmax(16rem, 22rem)`.
  - Chat slot height `var(--rf-chat-height, clamp(28rem, 72dvh, 64rem))`.
  - `.ns-msg`: `max-width: min(85%, 72ch)`, `overflow-wrap: break-word`.
  - `.ns-consent` and `.ns-action-window`: `box-sizing: border-box; max-width: min(100%, 44rem)` (the extra class wins over `.ns-msg`, `ui.js:230`).
  - `.ns-consent-sub`: `overflow-wrap: anywhere` (the domain wraps only when it cannot fit, and never past the edge).
  - `.ns-consent-actions`: `flex-wrap: wrap`; its buttons `white-space: nowrap; flex: 0 0 auto; min-height: 44px`.
  - `.ns-header`: `flex-wrap: wrap`; `.ns-title`: `overflow-wrap: anywhere`; input bar controls and `.ns-devtoggle`: `min-height: 44px`; `.rf-icon` sizing (moved from `globals.css:389-403`).
- `.rf-widget-fi` (theme; hosted app and installed assistant): the `--ns-*` mapping now at `src/app/globals.css:368-386` (font, fg, bg, border, muted, panelbg, primary, accent, user-bg, user-fg, msgbg, radius 0), and the radius, consent border and ghost button rules at `globals.css:1129-1160`. Primary stays the ink, never the accent (Field Inspection D5).
- `.rf-quiet-badge` (D2, E6): `.ns-llmbadge:not(.error, .mock) { display: none }`.
- Add `retrofit-widget.css` to the shared asset names in `site-assets.ts` with a comment naming its three consumers.

```
@ cascade on a mount with rf-widget [rf-widget-fi] [rf-quiet-badge]
ctx: runtime BASE_CSS injected at mount (ui.js:324-327), page styles
pre: classes set before boot; no vendored file changes
do:
  1. compute structure from .rf-widget (two-class selectors beat the runtime's one-class rules)
  2. compute theme from .rf-widget-fi custom properties (inherited by the runtime's var() reads)
  3. emit hidden badge only for states without a problem
risk: an id rule on the mount (vendored template #agent-app) beats these; Phase 3 layers the template
```

### 2. Hosted app on the stylesheet `[batch-eligible]` (owns `src/app/layout.tsx`, `src/app/globals.css`, `src/components/preview/Preview.tsx`, `tests/site/design-tokens.test.ts`)

- Import `../../public/site-assets/retrofit-widget.css` in `src/app/layout.tsx` before `./globals.css`, so page rules that remain in `globals.css` still win on equal specificity. Check the global-CSS import rules in `node_modules/next/dist/docs/` first. If Next refuses a stylesheet outside `src/`, stop and record the adjustment in the notes before choosing another delivery.
- Add `rf-widget rf-widget-fi` to the mount `div` (`Preview.tsx:127-138`). `.runtime-surface` keeps only its frame: border, background, padding, font size (`globals.css:368-386` minus the `--ns-*` lines), and the `.fi-agent-frame` override (`globals.css:1124-1127`).
- Delete the moved rules from `globals.css`. The hosted model badge and Developer button do not change (no `rf-quiet-badge`).
- `tests/site/design-tokens.test.ts:136-145` reads the `.rf-widget-fi` block of `retrofit-widget.css` in place of `.runtime-surface`. The assertions and the title stay. Add one case: every hex colour in `retrofit-widget.css` is one of the six Field Inspection tokens.

### 3. Harbor `[batch-eligible]` (owns `peers/demo-harbor/public/index.html`, `src/lib/peer/assets.ts`, `src/lib/peer/files.ts`, `tests/routes/peer-host.test.ts`)

- Markup: `#harbor-app` gets `class="rf-widget rf-quiet-badge"` and an empty `<div data-ns-slot="agents"></div>` after the chat slot (E2). The ids `harbor-app`, `harbor-status` and `harbor-partner-prompt`, the four tours and the script tag stay (`harbor-chat.js:7-9`, `tests/peer/networks.test.ts:212-218`, `tests/routes/peer-host.test.ts:92-104`). Add `<link rel="stylesheet" href="/site-assets/retrofit-widget.css">` before the inline style.
- Layout (Harbor's own look, D1): `main` width `min(100% - clamp(2rem, 6vw, 8rem), 150rem)`; `.harbor-layout` becomes `minmax(16rem, 28rem) minmax(0, 1fr)` from 64rem, one column below it with the assistant first (as today at `index.html:35-38`). Remove the dead `#harbor-app.ns-composed-app` height rule (`index.html:28`) in favour of `--rf-chat-height`. Harbor keeps its `--ns-*` colours (`index.html:27`) and its consent colours (`:30`); the consent ghost button gets Harbor's border colour so Decline keeps 4.5:1.
- Serving: add `["/site-assets/retrofit-widget.css", "public/site-assets/retrofit-widget.css"]` to `PEER_SHARED_ASSETS` (`src/lib/peer/assets.ts:4-9`; tracing follows from `next.config.ts:22-25`), and `[".css", "text/css; charset=utf-8"]` to the type map (`src/lib/peer/files.ts:57-60`). The CSP stays (`files.ts:51` already allows `style-src 'self'`).

## Tests (write first)

- `tests/routes/peer-host.test.ts`: Harbor serves `/site-assets/retrofit-widget.css` as `text/css` with `nosniff`, byte-equal to the source; the page names the stylesheet and the agents slot; the shared asset list case (`:186-199`) includes the new entry.
- New `tests/generate/site-assets.test.ts` (no existing test reads `FORM_ASSETS`; `grep -rln FORM_ASSETS tests` is empty): every listed shared asset name, the new one included, names an existing file under `public/site-assets/`.
- New `e2e/widget-layout.spec.ts`, one helper `cardContains(card)` (every button's box and the `.ns-consent-sub` box lie inside the card's box; `sub.scrollWidth <= sub.clientWidth`):
  - Harbor, at 320 × 640, 390 × 844, 768 × 1024, 1440 × 900 and 3008 × 1692, through `e2e/support/partner-bakery.ts` (`openHarbor`, `askHarbor`): the consent card contains its three buttons and the full domain; each button label is on one line (button height under 2.2 times its line height); no sideways scroll. At 3008 × 1692, the `.ns-chat` box is at least 55% of the viewport width, the empty space beside `main` is at most 10% of the width on each side, and the chat is at least 55% of the viewport height. The runtime uses the composed layout (`#harbor-app[data-ns-layout="composed"]`).
  - Harbor's bakery window prompt (`.ns-action-window`) passes `cardContains` at 390 and 3008.
  - Hosted conformance page (the `spec6.spec.ts` consent path) passes `cardContains` at 390 and 3008.
  - Harbor with `**/retrofit-widget.css` aborted: the status says connected and the consent card's Allow button is clickable.
  - Harbor's model badge is not visible after a scripted reply.
- Unchanged and passing: `e2e/preview-theme.spec.ts`, `e2e/field-inspection.spec.ts` (runtime panel contrast and the hosted Developer button at `:164`, `:491`), `e2e/phone-width.spec.ts`, `e2e/partner-booking.spec.ts`, `e2e/spec6.spec.ts`, `e2e/demo-arc.spec.ts`.

## Verification

`python3 .rpi/scripts/rpi-verify.py` on the committed candidate; analyzer ACCEPTED. Screenshots of Harbor with the consent card open at 390 × 844, 1440 × 900 and 3008 × 1692, and of the hosted report's agent panel at 1440 and 3008, into `.local/design/demo-ui-polish/shots/`. Batch units: at most two worktrees under `.local/worktrees/`, removed after the local merge; only the integration owner runs Playwright.

## Acceptance (Juan)

Accept Harbor's layout and consent card from the screenshots, and confirm the hosted report's agent panel looks as before.
