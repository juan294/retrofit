# Phase 3: the installed assistant in the Field Inspection design

Plan: `docs/plans/2026-12-09-demo-ui-polish.md`. Entry: Phase 2 accepted; the same worktree and branch.

## Goal

The `/assistant/` page that the bundle installs on an owner's site looks like the rest of Retrofit (Juan: "as if every screen belongs to the same application, system and service"), works on any owner's site, uses the available width up to 3008 × 1692, and never shows a provider or model name (D2).

## Changes (one owner)

### 1. Bundle files (owns `src/lib/bundle/assets.ts`, `src/lib/bundle/readme.ts`, `next.config.ts`, `tools/demo/bakery-server.mjs`)

New entries, all inside the reserved `assistant/` folder (E5; `tools/demo/install-bundle.mjs:6` unchanged):

| Bundle path | Source |
| --- | --- |
| `assistant/retrofit-widget.css` | `public/site-assets/retrofit-widget.css` (Phase 2) |
| `assistant/retrofit-assistant.css` | new `public/site-assets/retrofit-assistant.css` |
| `assistant/fonts/archivo-latin-wdth-normal.woff2` | `node_modules/@fontsource-variable/archivo/files/` |
| `assistant/fonts/ibm-plex-mono-latin-{400,500,600}-normal.woff2` | `node_modules/@fontsource/ibm-plex-mono/files/` |
| `assistant/fonts/archivo-LICENSE.txt`, `assistant/fonts/ibm-plex-mono-LICENSE.txt` | each package's `LICENSE` |

- Read the font paths from one list shared with `src/app/fonts.ts` comments, so the two stay on the same files.
- `next.config.ts:19`: add the six `node_modules` files to `/p/**` (the bundle download route reads them at run time).
- `readme.ts`: one sentence after `:40`: the fonts in `site/assistant/fonts/` use the SIL Open Font License 1.1, with the licence files beside them.
- `bakery-server.mjs:14-15`: add `[".woff2", "font/woff2"]`.

### 2. The page (owns `src/lib/bundle/assistant.ts`, new `public/site-assets/retrofit-assistant.css`)

`assistantHtml` (`src/lib/bundle/assistant.ts:4-34`) keeps `lang`, the viewport, the title, `site.js` as a module, `#assistant`, `#assistant-status` (`role="status"`), `#agent-app` and its four slots, the host, the date and both existing sentences (`tests/bundle/files.test.ts:85-89`, `e2e/bundle-install.spec.ts`, `e2e/demo-arc.spec.ts:141-142`). Changes:

- Head: only `<link rel="stylesheet" href="retrofit-assistant.css">` and `<link rel="stylesheet" href="retrofit-widget.css">`. The inline `<style>` goes; its `.rf-icon` rule is in the widget file (Phase 2).
- `#agent-app` gets `class="rf-widget rf-widget-fi rf-quiet-badge"`.
- Structure: a hazard stripe; a header row with the mono label "Assistant · built with Retrofit" (plain text, no link, so the bundle names no Retrofit URL; `files.test.ts:56`); the `h1` "Ask <host>" in the display face; the two intro paragraphs and the status line in a paper notice panel; then the widget in a 3 px ink frame with the 8 px hard shadow.

`retrofit-assistant.css`:

```
@ retrofit-assistant.css
ctx: vendored assistant.css (pinned), retrofit-widget.css, fonts in ./fonts/
pre: page is standalone (/assistant/index.html); no owner stylesheet loads here
do:
  1. write @import url("assistant.css") layer(template) first (E4: id rules lose to unlayered rules)
  2. write @font-face for Archivo (weight 100 900, stretch 62% 125%) and Plex Mono 400/500/600, font-display swap
  3. write tokens on :root (--fi-* six colours, --fi-font-body, --fi-font-mono) so the widget theme resolves them
  4. write page layout: main inline size min(100% - 2 * clamp(20px, 4cqw, 56px), 160rem); container page
  5. write --rf-chat-height: clamp(28rem, 100dvh - 18rem, 72rem) so the chat fills the window under the intro
risk: browsers without cascade layers apply the template unlayered (plan, Risks)
```

- Display headings: `overflow-wrap: break-word`; the host in the `h1`: `overflow-wrap: anywhere` (a long host wraps); buttons `white-space: nowrap` (Field Inspection wrap rule).
- Focus: `outline: 4px solid` ink, 3 px offset. Motion stops under `prefers-reduced-motion: reduce`. Six colours only.
- The form dialog keeps its own stylesheet; it now picks up `--fi-font-body` from `:root` (`public/site-assets/form-dialog.css:12,23`), so the dialog uses Archivo on the installed page.

### 3. Header behaviour (D2)

The model badge shows only "API key required", mock and error states (`rf-quiet-badge`). "Developer" is a quiet mono secondary button: transparent fill, 3 px ink border, 44 px, at the end of the header row. The breadcrumb stays hidden unless developer mode is on (runtime rule, `ui.js:221`).

## Tests (write first)

- `tests/bundle/files.test.ts`: new rows (`:32-37` pattern) compare `assistant/retrofit-widget.css`, `assistant/retrofit-assistant.css`, the four fonts and two licences byte for byte with their sources; the HTML links both stylesheets, has no `<style>` element, and sets the three classes on `#agent-app`; the README names the font licence. Existing titles stay.
- `tests/bundle/next-tracing.test.ts` (new): every non-`public/` source that `bundleAssets()` reads is matched by an `outputFileTracingIncludes["/p/**"]` entry.
- `tests/tools/demo-install.test.ts`: passes unchanged (fonts stay under `assistant/`).
- `e2e/bundle-install.spec.ts` gains cases (existing titles stay):
  - fonts load from the bundle's origin (`document.fonts.check('900 62% 16px Archivo')` true after `document.fonts.ready`), and every request stays on that origin (CSP fixture);
  - at 390 × 844, 1440 × 900 and 3008 × 1692: no sideways scroll; at 3008 × 1692 `#agent-app` is at least 80% of the viewport width, `.ns-chat` at least 60% and at least 50% of the viewport height;
  - the computed `--ns-primary` on `#agent-app` is the ink (the template's `#2563eb` lost, E4);
  - an origin outside the demo allow-list shows "API key required" in `.ns-llmbadge`; after a scripted reply no `.ns-llmbadge` is visible and no model name is in the page text;
  - "Developer" is at least 44 px high, toggles its `.on` class and `data-dev`, and the agents panel returns on the second click;
  - with `**/*.woff2` aborted: no sideways scroll at 320 and 3008, and `#ns-input` is visible;
  - with `**/retrofit-widget.css` and `**/retrofit-assistant.css` aborted: the assistant still connects and sends a message;
  - text contrast of the header, intro, status, bubbles and Developer button is at least 4.5:1.
- `e2e/demo-arc.spec.ts` and `e2e/form-actions.spec.ts` pass unchanged (the dialog and the real booking).

## Verification

`python3 .rpi/scripts/rpi-verify.py` on the committed candidate; analyzer ACCEPTED; `pnpm vendor:verify`. Screenshots of the installed fixture bakery's `/assistant/` at 390 × 844, 1440 × 900 and 3008 × 1692, before and after a scripted answer and with the booking dialog open, into `.local/design/demo-ui-polish/shots/assistant-*.png`. Resources: the bakery fixture on 3012 is started and stopped by the tests that use it (`docs/development/resource-lifecycle.md`).

## Acceptance (Juan)

Accept the installed assistant from the screenshots as "A+" and part of the same product.
