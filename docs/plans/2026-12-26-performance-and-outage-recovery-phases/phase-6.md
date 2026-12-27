# Phase 6. Recover interrupted submissions without replaying them

**Outcome.** The visitor can tell whether a request was refused, confirmed or still uncertain. A broken response cannot erase input, rotate a secret or trigger a duplicate delivery. Depends on Phase 5. Implements D4 and the checkout part of D6.

## First proof and ownership

Deliver truncated JSON with HTTP 200 at `src/components/post.ts:12-45`. Today `src/components/NotifyForm.tsx:33-38` clears the address. Require an unconfirmed outcome, unchanged form and one POST. A valid signup must still clear it. At the payment gateway return a valid checkout, commit the lease release and throw instead of acknowledging it. Require the same valid URL and one open session. Compare with a rejected URL and a provider failure. See [R6](../../research/2026-12-26-performance-and-outage-recovery.md#r6-lost-acknowledgements-and-delayed-writes).

Keep the existing helper and one-at-a-time controls. The helper owns transport and parsing. Each caller owns its small success check and recovery text. Validate error shapes before merging state. Use no new schema framework. Keep redirects and starts on their own protocols.

```text
@ submit(current action, target, validated input) -> confirmed, refused or unknown
do:
  1. Capture the target and current mounted account. Block repeat submit. Keep non-secret input in the open form only.
  2. Bound fetch and body parsing with the same abort signal. Use 30 seconds for ordinary JSON and 45 seconds for claim checks, publish and billing. For analysis starts give the full counting sequence a single 45-second deadline. Dispose timers and ignore stale answers.
  3. Require the operation's status and fields below. A documented rejection can offer a specific correction. Only confirmed success updates the corresponding UI or clears its input.
  4. On malformed success, transport error, deadline or ambiguous server failure, say the result could not be confirmed. Refresh the authorized state once when it exists. If unavailable, keep a visible Check again or reopen link.
  5. Re-enable an action only after the outcome is resolved or the user explicitly chooses the operation-specific recovery. Respect limits and confirmation again.
fail: no replay on reconnect, tab focus, timeout, remount or an unknown receipt. A client timeout cannot cancel an already committed action.
```

| Operation and authoritative response | Reconciliation after interruption |
| --- | --- |
| Start, 200 with a valid analysis ID at `src/components/analysis/request.ts:46-85` | Preserve the URL at `src/components/UrlForm.tsx:26-46`. Navigate once only on proof. A lost first cookie or ID may leave an inaccessible report. Explain that explicitly before another start. Preserve only the bounded confirmed counting exception from Phase 3. |
| Sign-in, 200 with `sent: true` at `src/lib/api/sign-in.ts:166-191`. Notify, 200 with `ok: true` at `src/lib/api/notify.ts:43-61` | Keep the current email in `src/components/SignInForm.tsx:39` or the notification form. Check mail first for sign-in. A link can arrive after intent storage failed. For notify explain signup is unconfirmed and allow deliberate resubmission. Never promise notification mail or a consent update. |
| Judge pool at `src/components/JudgeForm.tsx:11-20` and `src/components/judge.ts:10-14` | Validate `judge` before resetting. Recheck session status without sending the code again. Retain the visitor key's separate browser-only test. |
| Save, 200 with ID and matching account report path at `src/lib/api/saved-reports.ts:33-47` | Keep `src/components/analysis/SaveReportButton.tsx:18-31` usable. Show the authorized saved reports list. Match an existing copy by the server's deduplication rule. Explicit save may return it again. |
| Claim create 201, restart 200 with matching view and token. Check 200 with matching view. Remove 200 with `removed: true` at `src/lib/api/claims.ts:58-126` | Refresh the account panel at `src/components/claims/ClaimsSection.tsx:48-87`. Clear potentially superseded secret text. An unrecoverable token needs an explicit Start over on that claim. Keep a verified or superseded refusal terminal. |
| Publish or refresh 200 with matching site, remove 200 with explicit null at `src/lib/api/publish.ts:63-98` | Refresh the same claim's publication and check the public reader. A known failed refresh can include an unchanged site. Keep it visible. Respect cached badge age. |
| Create key 201 with key and view, revoke 200 with the route's confirmation message at `src/lib/api/api-keys.ts:29-43` | Reopen the key list at `src/components/billing/ApiKeysSection.tsx:37`. Identify by ID, time and hint. If ambiguous require owner selection. Revoke a lost key explicitly before replacement. Never reconstruct or persist plaintext. |
| Checkout or portal 200 with approved URL at `src/lib/api/billing.ts:34-53` | Validate again before navigation at `src/components/billing/BillingButton.tsx:27`. Reconcile subscription, existing open sessions and account first. A return URL alone proves no purchase. |

Keep verification, sign-out, deletion and unsubscribe as native navigations at `src/components/ConfirmSignInForm.tsx:14`, `src/app/account/page.tsx:93`, `src/app/account/page.tsx:132` and `src/app/unsubscribe/page.tsx:23`. Provide the destination and recovery instruction before submission where a lost redirect leaves no page. Reopen the account, check the session, request a fresh consumed link, resume Phase 1 or reuse the unsubscribe link as appropriate. For a lost ZIP, use the authorized fresh download at `src/components/analysis/InstallPanel.tsx:24-29`. A partial file cannot count as success.

**Account switch.** Reuse the Phase 1 expected-session value for saved reports and authenticated account forms. Render it with the account at `src/app/account/page.tsx:101-123` and `src/app/r/[id]/page.tsx:15-38`. For the pricing checkout derive it from the request cookie only when a paid upgrade is displayed at `src/app/pricing/page.tsx:61`. Give a signed-out visitor the current sign-in flow. Preserve native sign-out and its best-effort server revocation. Compare the submitted value against the authenticated session before mutations at `src/lib/api/account-post.ts:42-44` and `src/lib/api/saved-reports.ts:33-47`. On missing or changed context require reopening the page with no write. Update request builders at `tests/helpers/server-deps.ts:263-272` and `tests/api/score-keys.test.ts:27-30` and browser fixtures explicitly. Test account A to B in the same browser, including the empty creation body at `src/components/billing/ApiKeysSection.tsx:42-47`, stale save, checkout, confirmation and portal. A response destined for an earlier mount must not install a token in another account's page.

## Two special cases

```text
@ checkout(account, price) -> approved URL, busy or refused
do:
  1. From entry to lease acquisition allow five seconds including RPCs. Try at elapsed 0, 100, 300, 700, 1500, 2500, 3500, 4500 and 5000 ms at most. Skip missed slots. One attempt when free.
  2. A late acquisition never opens checkout. Release that token if known, otherwise let its 60-second lease expire. Never release another owner's token.
  3. Check live billing and existing sessions. Open once. Validate the returned URL before preserving it.
  4. Release in bounded cleanup. Record a redacted cleanup failure without masking either a valid URL or the original refusal. Retain the expiry fallback.
fail: unknown provider result -> account reconciliation and an explicit new request only.

@ installedForm(action, arguments, consent) -> cancelled, unavailable, changed, receipt or unknown
do:
  1. Keep the two separate five-second live checks, before review and before send. A failed fetch, timeout or unreadable response means unable to check. A proven mismatch means changed. Either makes zero POSTs.
  2. Require fresh review after failure. Consume one approval and send once under the eight-second limit. A receipt proves site response only.
  3. On uncertain delivery retain the existing in-memory refusal where available. Tell both local and partner callers to check the destination. Do not retry after cancellation, window loss or a missing receipt.
```

Own `src/lib/billing/checkout.ts:45-88` and preserve `src/lib/billing/stripe.ts:151-177` and `src/lib/api/billing-webhook.ts:73-93`. Own `public/site-assets/form-dialog.js:196-227`, `public/site-assets/form-submit.js:227-250`, `public/site-assets/form-submit.js:318-354`, `public/site-assets/site-actions.js:16-41` and `public/site-assets/write-window.js:30-46`. Preserve the dry run for hosted forms, allowable origins and private fields. A new window cannot assume an old in-memory guard survived.

## Automated proof

Run `pnpm exec vitest run --project unit tests/site tests/analysis tests/accounts tests/api tests/claims tests/publish tests/billing tests/agent`. For every row simulate pre-commit loss, post-commit loss, wrong target, malformed success, delayed body, abort and a correct retry. Assert authoritative rows, recipient counts and visible next steps. Repeat using `e2e/account.spec.ts:1`, `e2e/billing.spec.ts:1`, `e2e/claims.spec.ts:1`, `e2e/publish.spec.ts:1`, `e2e/form-actions.spec.ts:104-123` and `e2e/partner-booking.spec.ts:62-88`. Verify two tabs, session switch, lost one-time secrets, duplicate and late webhooks, blocked windows, closed popups and interrupted ZIP followed by a valid archive.

For a continuously held checkout lease require at most nine attempts versus 51 under zero RPC cost. With nonzero latency enforce the elapsed limit and measure busy refusals over identical staggered unlock times. Test simultaneous opens against local Supabase with fixture payments. No second payable session, added busy refusal in the matched contention test or late provider call is acceptable. If backoff misses that bar keep the elapsed cap and correct cleanup without claiming the lower attempt count.

**Stop.** Record the candidate, first failures, repairs and results in the [plan handoff](../2026-12-26-performance-and-outage-recovery.md#handoff). Complete the [common gate](../2026-12-26-performance-and-outage-recovery.md#verification-and-acceptance) and stop for phase acceptance.
