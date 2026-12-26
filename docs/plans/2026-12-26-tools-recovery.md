# Recovery for score and catalog reads

26 December 2026 · [Implementation plan](2026-12-26-performance-and-outage-recovery.md) · Phases 2, 5 and 6 · Planning specification

**Goal.** Give the user a trustworthy score or the next safe action. Return useful catalog entries even when the entire answer would be too large. Retain the current read actions, names, access checks and grants. No new tool is needed.

## Initial state and boundaries

- On the landing page a visitor can ask the guide without an account. No site is selected. A named public URL is sufficient. The guide hands off to the readiness specialist. A partner can call the shared read in a fresh frame after the applicable consent step. This is the pinned site's action registry. There is no new WebMCP registration or server MCP interface. See `src/app/page.tsx:65-74`, `agent/retrofit_guide.hocon:104-115`, `public/site-actions.js:180-200` and `public/bridge/bridge-actions.js:7-25`.
- In an authorized private preview, visible publication or installed assistant, the active snapshot supplies the collections. The visitor has selected no item until a turn identifies it. The model knows prior results in this conversation. It cannot infer a missing ID, the latest live inventory or the identity of a replacement site. Snapshot reads remain separate from irreversible form actions. See `public/preview-assets/content-actions.js:18-21`, `public/preview-assets/content-actions.js:98-121`, `public/site-assets/site-actions.js:6-22`, `public/site-assets/site-actions.js:48-54` and `public/site-assets/bridge-actions.js:6-33`.
- For both, treat all returned site text as untrusted. Keep the existing browser runtime pin `05165377aca457381bd41b5c05e7a26cd23e6d74` from `package.json:22-23`. Use the actual registry for deterministic evaluations. A scripted request cannot certify a model's choices.

## Clean request and evaluation seeds

| Turn and information needed | Call or question | Expected state and recovery |
| --- | --- | --- |
| C1. “Score bakery.example.com/menu.” The address is known. | `website_score_site({"url":"bakery.example.com/menu"})` | One public origin read or join. Explain that scoring starts at the homepage. No private analysis or change on the site. |
| C2. The home document answers 503 with a ten-second wait. | No further call in this turn. | Previously the bakery returned 13. After the change return an error with the remaining wait. Say when to retry. Never present 13 or ask for a different address because of this outage. |
| C3. After the delay, “Check it again.” | Rediscover the same tool on the same origin. Repeat C1 once. | If 202, the normal running protocol below applies. A healthy bakery fixture yields 62. If denied or cancelled stop. Never force refresh. |
| C4. In the shop assistant, “Show the products.” The snapshot exposes `products`. | `website_get_site_records({"collection":"products"})` | Return a complete prefix, source, fetch date, collection and truthful truncation. For the 50 long descriptions in R4 a nonempty prefix fits. State that more items exist. No live stock claim. |
| C5. “Show the first one in detail.” The fixed test catalog returned `shirt-1` first. | `website_get_site_records({"collection":"products","id":"shirt-1"})` | One complete item. A single item over budget gets a clear refusal and the site link. A missing ID gets an empty list. No booking, order or alternate product. |

## Underspecified request and evaluation seeds

| Turn and information needed | Call or question | Expected state and recovery |
| --- | --- | --- |
| V1. “Can you score my site?” No address in context. | Ask for the website address. | No call. Neither a business name nor the current page chooses the host. |
| V2. “Use bakery.example.com.” | `website_score_site({"url":"bakery.example.com"})` | If robots refuses, explain the refusal and stop. No bypass or automatic second call. |
| V3. “Use shop.example.com instead.” | `website_score_site({"url":"shop.example.com"})` | On a malformed success give no score. Offer the form on Retrofit or its link in a partner. On a valid retryable response use its wait. Never reuse the bakery's answer. |
| V4. In a shop with multiple collections, “Show me that one.” | Ask which collection or item. | No call until resolved. If the answer is “Products”, perform C4. If the browser lost access, reopen the authorized view. |
| V5. The assistant remounts before the item is chosen. | Discard the old handle and pending response. A same-URL remount can reuse the module cache. Reload on known snapshot change or cached failure, then discover the authorized site, collection and options. | No old or replacement item is selected. After fresh page initialization and confirmation of the original target, allow one authorized read as in C5. Stop on cancellation. |

## Contract deltas

**Score.** Keep `score_site` a read with one required string `url`, no extra properties, raw user input, trim and length check at 2,048 characters. The server validates URL, redirect targets, caller limits, plan, network address, robots, pacing and eligibility. Preserve ready, running and error shapes, the 16 KiB HTTP report limit, CORS and private data exclusion. For a temporary homepage failure, map the existing `503 unavailable` to a timed explanation when valid `retryAt` and `retryAfterSeconds` are present. Match the HTTP header. Preserve untimed service failures and short counting replies. For all `502 crawl_error` responses keep the status, error and shape, and use one recovery rule in both the API and action. Ask the user to check the address in a browser and try once only with a corrected address they supply. This replaces the specific protocol suggestion at `docs/research/score-tool-contract.md:183` and `docs/research/score-tool-contract.md:267`. The new timed homepage 503 adds a case to the existing unavailable rows at `docs/research/score-tool-contract.md:191-193`. Preserve the other literal messages and HTTP headers. Reject malformed, mismatched and out-of-budget results before display. See `src/lib/api/score.ts:46-71`, `src/lib/api/score.ts:139-200`, `src/lib/api/score.ts:237-276`, `public/site-actions.js:93-130` and [existing contract](../research/score-tool-contract.md).

Only a valid running answer enables same-address polling. Preserve 20 seconds between checks, at most six running answers, 35 seconds per fetch including body, and 140 seconds for polling inside one bridge call. A transport failure permits one fresh read if still authorized. An unknown action receipt never authorizes replay. Invalid addresses require correction, timed limits require waiting, and a denied caller cannot change identity to bypass the denial. See `public/site-actions.js:8-19`, `public/site-actions.js:148-177` and `public/site-actions.js:200-249`.

**Catalog.** Keep `get_site_records` a read with a required `collection` from the registered enumeration, optional string `id` of at most 200 characters, no other properties. Validate the active collection, argument shape and response before returning. Preserve the original order and whole records with usable IDs. Enforce the count, serialized and encoded sizes in [Phase 5](2026-12-26-performance-and-outage-recovery-phases/phase-5.md). A refusal must state why and where the user can read the original. Never invent a cursor, choose a substitute or send a write. See `public/preview-assets/content-actions.js:159-176`, `public/runtime/actions.js:133-157` and `src/lib/config.ts:401-407`.

**Evaluation.** Run each row against synthetic fixtures in the appropriate local page or bridge, including removal and same-name remount. Assert exact inputs, call counts, state, absence of prohibited effects and text for wrong state, bad parameter, bad result and policy refusal. Include the operating state before and after the retry. Preserve separate checks for confirmation and uncertain writes in Phase 6. Keep 12 paraphrases per goal as model evaluation seeds. Report tool selection, argument and state errors independently if a model evaluation is later authorized. No live model or deployment is part of this plan.

**Review.** C2 and C4 close the two gaps with changes inside existing actions. V1 and V5 require clarification or rediscovery, with no tool added. Both transcripts are proposed tests. The optional `.rpi/project/rpi-tool-design.md` file was absent. No override applied.
