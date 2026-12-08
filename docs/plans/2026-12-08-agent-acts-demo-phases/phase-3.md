# Phase 3: free AI for Retrofit's demo origins

Plan: `docs/plans/2026-12-08-agent-acts-demo.md`. Entry: Phase 2 accepted (Phase 3's code does not depend on Phase 2, but the bundle change touches `src/lib/bundle/assistant.ts` after it). `[batch-eligible]` with Phase 2 only if Juan authorizes parallel phases; default is sequential.

## Goal

The installed assistant on Retrofit-owned demo sites (the bakery, the harbor chat) uses Retrofit's free AI with no key, under the public pool's caps. Every other origin keeps today's behavior.

## Facts this rests on (VERIFIED 2026-12-08)

- The free path is same-origin only: `isSameOrigin` refuses at `src/lib/inference/session.ts:146,204` and `src/lib/inference/proxy.ts:219`, with the text "Open Retrofit at its own address to use the free AI." (`session.ts:37`).
- Sessions ride a `SameSite=Strict` HttpOnly cookie (`session.ts:67-68`). The vendored runtime calls the router with `Authorization: Bearer <key>` (`public/runtime/llm.js:118`) and default fetch credentials, so a cross-origin runtime would not send the cookie.

## Changes (owns `src/lib/config.ts`, `src/lib/inference/{session,proxy}.ts`, `src/app/api/inference/**`, `src/lib/generate/network.ts` router choice, `src/lib/bundle/assistant.ts`, tests under `tests/inference/**`, `tests/config*.test.ts`)

- Config `FREE_AI_DEMO_ORIGINS`: a list of exact `https://` origins under `thecreativetoken.com` plus the loopback test origins in test builds; parsed and validated at build like the other variables (a malformed value fails the build, `CHANGELOG.md` 0.3.0). Default empty, so production behavior is unchanged until Juan sets it.
- Session endpoint: for an allow-listed `Origin`, answer CORS (exact origin, no credentials) and return `{pool:"public", token, expiresAt}` in the body instead of a cookie. The token is the same signed session claim the cookie carries, with the origin bound into it.
- Chat and models endpoints: accept `Authorization: Bearer rf.<token>` from an allow-listed `Origin` whose claim matches, with the same reservation, caps, overrun hold and per-network limits as the cookie path; answer CORS for that origin only. A bearer token from any other origin, or a cookie from a demo origin, is refused.
- Generator: for the bundle target, when the site's origin is allow-listed, `llm_router.base_url` is Retrofit's `/api/inference/v1` (absolute) and `byok_router` stays Otari, so a visitor can still bring a key.
- `assistant/site.js`: when the manifest's router is Retrofit's free path, fetch a token before boot and pass `byokKey: "rf.<token>"`; on 403 or a cap answer, boot without a key so the runtime's settings panel shows, and put the free path's text in the status line.

```
@ handleSession(request) -> 200 token | 403
ctx: config.freeAiDemoOrigins, signer, Store
do:
  1. validate Origin: same origin -> existing cookie path; allow-listed -> token path; else -> 403
  2. lookup or create the session record (public pool, new sid)
  3. compute a signed claim {sid, pool, exp, origin}
  4. emit JSON token + CORS for that exact origin
fx: Store session record (existing shape)
risk: token in page JavaScript is readable by that origin's scripts; bounded by pool caps and expiry
```

## Tests (write first)

- `tests/inference/session.test.ts`: allow-listed origin gets a token and CORS; other origins 403 with the existing text; same-origin path unchanged (cookie, no token).
- `tests/inference/proxy.test.ts`: bearer token from its own origin passes and reserves; from another origin 403; expired token 401 with the existing text; caps and overrun hold apply (count increments shared with the cookie path).
- `tests/config-free.test.ts`: the variable parses, rejects `http://` and non-`thecreativetoken.com` hosts in production builds.
- `tests/generate/network.test.ts`: bundle router for an allow-listed host vs another host.
- `e2e/bundle-install.spec.ts`: with the loopback origin allow-listed in the test build, the installed assistant answers with no key through the mock upstream; with the list empty, the key panel shows as today.

## Security review

Before acceptance, an independent review of this phase's diff covers: origin binding of the token, CORS scope, cap sharing, that no key or token reaches logs or evidence (`AGENTS.md` product constraint), and that judge pools are untouched. Record the review and dispositions in the notes.

## Verification

`python3 .rpi/scripts/rpi-verify.py`.
