# Changelog

All notable changes to Retrofit are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.8.0] - 2026-12-27

This release has six database migrations and its own [deployment order](docs/release/2026-12-27-v0.8.0-notes.md#deployment-order).

### Added

- A report that finishes after the visitor leaves stays available to that visitor for seven days.
- An owner whose account deletion was interrupted by the sign-in provider can finish it from the same browser or with a new sign-in link. The privacy notice describes the cookie and the data this needs.
- The agent panel has its own Retry when the chat cannot start. The analysis page can resume an interrupted read of the same report.

### Changed

- A site whose home page answers 429 or a 5xx error is no longer scored. The score API and the score action return `unavailable` (503) with `retryAt` and `retryAfterSeconds`. A home page that answers another error returns `crawl_error` (502). Both error codes existed before. An unsaved report of such a page shows the failure in place of its score.
- A finished report that was already opened loads without status requests, and the chat on a report accepts input sooner.
- Large catalogs return whole records to the assistant, or ask for a narrower question.
- Daily ownership checks run once per UTC day, which can be less than 24 hours after a late verification.
- Account forms opened before a change of account must be refreshed before they change anything.

### Fixed

- Deleting an account ends every one of its sessions. Before, a second session could stay signed in.
- Forms keep the visitor's input after a lost or malformed reply, and ask them to check the result before they send again.
- A lost reply no longer counts an analysis twice or loses its place in the queue.
- Signing in recovers analyses that an interrupted sign-in left out of the account's list.

## [0.7.1] - 2026-12-15

### Changed

- Retrofit extracts product records faster on pages where many variants share a name. Each variant keeps the same record ID and position in the list.

### Fixed

- The Harbor tours guide is told to ask Larch & Loaf Bakery about its opening hours, address, menu and prices, and whenever the visitor asks it to ask or contact the bakery. Before, it often gave only a link to the bakery's page for these questions. The instructions tell the guide to leave the visitor's personal details out of every request.

## [0.7.0] - 2026-12-09

### Added

- Published reports link to a full-screen score at `/s/<host>/score`. It shows the verified host, stored score, checks passed and date. Anyone can open it and return to the full report.

### Changed

- Installed assistants use the Field Inspection layout and include Archivo and IBM Plex Mono with their licenses. The agent chat uses the available width on phones, tablets and recording displays. The Developer trace stays available, and the installed assistant and Harbor show the model badge only when it needs attention.
- The hosted preview, installed assistant and Harbor share responsive widget styles. Harbor keeps its own colors and serif headings. The installed template uses CSS import layers, supported from Chrome 99, Firefox 97 and Safari 15.4. [Browser compatibility](https://caniuse.com/mdn-css_at-rules_import_layer)

### Fixed

- Harbor gives the chat room beside the tours. Long partner domains wrap inside consent cards, and each action button keeps its label on one line.

## [0.6.0] - 2026-12-09

### Added

- Assistants can fill eligible website forms for bookings, orders, messages and sign-ups. Visitors review the request and enter personal details in a separate dialog. On an installed assistant, confirmation sends the form directly to the website. Private previews and published Retrofit pages run the same dialog as a dry run.
- Installed assistants can offer confirmed forms to partner sites their owner lists. The request opens a confirmation window on the form owner's site.
- Retrofit-owned demo origins on an allow-list can use Retrofit's free AI within the public limits. The Harbor tours demo can ask Larch & Loaf Bakery for information and open its booking window after consent.

### Changed

- The privacy notice explains that a publication keeps the field names, labels, choices and rules of eligible forms. It also explains that details typed in the confirmation dialog go only to the website that owns the form, and that a demo site keeps its short-lived free AI token in the current browser tab.
- Each allow-listed demo origin has its own hourly limit for new free AI sessions per network. Model calls still share the public pool's limits.
- The free AI model list (`/api/inference/v1/models`) now answers only Retrofit's own pages, requests with no browser origin and allow-listed demo origins. Other browser origins get 403, as the session and chat endpoints already did.

### Fixed

- Published and installed assistants now share their public content search and structured records with peer agents (AS-M1).

## [0.5.0] - 2026-11-29

### Added

- The analysis screen builds an inspection map from the checks and pages Retrofit has observed. It keeps the active step visible on short phone screens and respects reduced-motion settings.

### Changed

- Completed the Field Inspection design across Retrofit, including the homepage, analysis and reports, sign-in and accounts, published pages, pricing, and judges.
- Reports show points by category and let visitors open check evidence with the keyboard. On phones, the preview and download remain within reach.
- Published-site badges use the Field Inspection colors and a 44 px design. Existing badge URLs, accessible labels and scores are compatible.
- Preview chat starts with Retrofit's free AI. Visitors who want to use their own model or provider account can open Advanced for key handling, provider billing and short-lived test-key guidance.
- The shared footer replaces the large wordmark with a compact copyright notice.

### Fixed

- The homepage describes what the assistant can do today. It answers questions from the site and helps visitors find the right page.
- The Developer control meets the 44 px touch target, and the homepage footer stays in place while chat starts.
- A failed free-chat startup releases the empty chat space and keeps Advanced available.
- The “Inspected” label fits inside the report stamp on desktop and phones, including with fallback fonts.

## [0.4.0] - 2026-11-28

### Changed

- New analyses use `score/v2`. Retrofit reads body text outside navigation when the main section is thin, checks the page language tag and reads the sitemap declared in robots.txt. It recognizes the person or organization that runs the site and skips the offers check for a personal site without offers. Task links count in English, Spanish, French, German, Portuguese and Italian. Email and phone links count in any language, and links to the same address contribute all their labels up to the text limit.
- A site whose home page Retrofit cannot read as HTML gets a report with no score. New analyses read the site again when the cached score uses v1. Saved reports, published reports and their badges keep their original score.

Clients that read the score API should accept both `score/v1` and `score/v2`. Reload an open Retrofit tab to use the updated client.

## [0.3.1] - 2026-11-28

### Added

- A Retrofit icon (a teal R on the ink square) for the browser tab, bookmarks and home screens: `favicon.ico`, `icon.svg`, an Apple touch icon, a web app manifest with 192 px, 512 px and maskable icons, and the paper colour as the browser theme colour. `node tools/brand/build-icons.mjs` renders every file from `src/app/icon.svg`.

### Changed

- While Retrofit analyzes a site, the analysis page shows a full-screen animated waveform.

## [0.3.0] - 2026-11-28

### Added

- `/pricing` with "notify me", `/privacy` and `/terms`, and unsubscribe.
- Accounts: sign-in by email link (no password), saved reports, sign-out and account deletion. A link opened in another browser names its address before it signs in.
- Ownership claims by meta tag or DNS record, rechecked daily.
- Publishing: the verified owner of a site can publish its report and agent at `/s/<host>`, and embed a badge. A verified owner gets a new read of the site an hour after the last one.
- Billing in Stripe test mode, plans, a free-analysis limit and API keys for the score API. Checkout, plans and the limits start only at `BILLING_START` (2027-01-20T00:00:00Z); before that Retrofit stays open and free, and any account can create API keys. Signed-in Free accounts keep the free AI.
- Navigation to the plans and the account on every page.
- `/api/health` names the account data, and the production evidence checks it and sends a sign-in email.
- The Field Inspection look, first part: new colours, the Archivo and IBM Plex Mono fonts served from Retrofit's own origin, one page shell and footer, and one notice pattern.

### Changed

- Judge access lasts through judging after one entry of the code, with daily call limits per session (200) and per network (1,000).
- The preview agent and the downloaded assistant show Retrofit line icons in place of the runtime's emoji; new bundles include `assistant/runtime-icons.js`.
- Retrofit has one light theme; a dark system setting no longer changes it.
- A production build with a missing or malformed variable fails instead of taking the site down.
- Every per-network limit counts an IPv6 /64 as one network.

### Fixed

- The judge form and the address form no longer submit before the page is ready.
- A failing step of the daily cleanup no longer stops the others; failures reach the owner.

### Known issues

- S3: a partner site that calls a published or installed agent gets no tools (AS-M1).
- S3: the new public pages have no shared cache, rate limit or performance budget (PE-M1).
- S3: a notify signup keeps the first caller's consent; a later signup or re-subscribe reports success without an effect (BE-L3). No notice email is sent yet.
- S4: when the daily site limit refuses a verified owner's new read, the older read is shown without a reason.
- Scope: the Field Inspection look covers the shared shell, the fonts and the colours; the report, the agent panel and the account pages get the full design in later releases.

## [0.2.0] - 2026-11-22

### Added

- Analysis owners can download a ZIP with the browser assistant, saved public pages and hosting instructions. After installation, visitors can ask questions on the site's own `/assistant/` page using their chosen AI provider.
- The results and home pages offer installation help by email. Inquiries from a result include the site and its score.
- Partner sites that call `retrofit_guide` can score a site: Retrofit's action bridge now shares the read action `score_site` with every caller origin.

### Fixed

- `/judges` names the key panel by its on-page label instead of the hidden AI settings.

## [0.1.0] - 2026-11-20

First public release, live at https://retrofit.thecreativetoken.com.

### Added

- Site score (`score/v1`): 16 checks, 100 points, in six areas (agentic web 30, structured data 23, readable content 18, discoverability 16, actionability 9, security 4).
- Private preview agent: an agent network generated from the site and run in the browser with the organizers' agentic-web runtime, labelled unofficial.
- Free model path: a server proxy to Otari with a worst-case cost reservation per request, separate capped keys for the public and judge pools, session and visitor limits, an overrun hold and a daily credit check.
- Bring your own key for Otari, Google AI Studio, Groq, OpenAI, Anthropic and OpenRouter; the key stays in the browser.
- Retrofit's own `agent-manifest.json`, in-browser agent network, consent before contacting another site, and a conformance page with the demo partner site `demo-harbor.thecreativetoken.com`.
- Judge access at `/judges` until 2027-01-18.
- Safe third-party fetching: robots rules, caching, per-site pacing and an SSRF guard.

### Known issues

- S3: a visitor's EU Otari key is sent to Otari's US host and gets HTTP 421; the free path is not affected.
- S4: some vendored runtime text is below WCAG AA contrast; the runtime's action review dialog is untested in dark mode.

[0.8.0]: docs/release/2026-12-27-v0.8.0-notes.md
[0.7.1]: docs/release/2026-12-15-v0.7.1-notes.md
[0.7.0]: docs/release/2026-12-09-v0.7.0-notes.md
[0.6.0]: https://github.com/juan294/retrofit/releases/tag/v0.6.0
[0.5.0]: https://github.com/juan294/retrofit/releases/tag/v0.5.0
[0.4.0]: https://github.com/juan294/retrofit/releases/tag/v0.4.0
[0.3.1]: https://github.com/juan294/retrofit/releases/tag/v0.3.1
[0.3.0]: https://github.com/juan294/retrofit/releases/tag/v0.3.0
[0.2.0]: https://github.com/juan294/retrofit/releases/tag/v0.2.0
[0.1.0]: https://github.com/juan294/retrofit/releases/tag/v0.1.0
