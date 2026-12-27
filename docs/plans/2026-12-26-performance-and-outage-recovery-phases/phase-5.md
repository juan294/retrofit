# Phase 5. Start chat sooner and keep catalog reads usable

**Outcome.** An open report survives a failed chat start. The user can retry chat there and get whole catalog entries without an oversized receipt. Depends on Phase 4. Implements the first-party parts of D3. The separate send defect below remains open until its own criterion passes.

## Start with the failures

Use [R2](../../research/2026-12-26-performance-and-outage-recovery.md#r2-reopening-and-reconnecting) to return one model-list 503. Focus and visibility currently renew the session without restarting the failed model read. Require one deliberate retry to restore input on the same report. Preserve one live widget after rapid navigation, key changes and remounts. At the action registry, use [R4](../../research/2026-12-26-performance-and-outage-recovery.md#preview-and-cpu-costs) to reproduce an unknown result on 50 descriptions of 1,400 characters. Require a successful receipt with at least one usable ID and true truncation. Preserve the small complete catalog, the 50-record limit and retrieval by ID.

## First-party startup

Own `src/app/page.tsx:65-74`, `src/components/preview/AgentPanel.tsx:27-65`, `src/components/preview/useOwnKey.ts:19-30`, `src/components/preview/useFreeSession.ts:20-76` and `src/components/preview/Preview.tsx:108-163`. Only the free, same-origin model list is independent of session creation under `src/lib/inference/proxy.ts:411-421`. Keep the existing guard, mounted single owner and cleanup at `src/components/preview/Preview.tsx:195-215`. Keep the normal second manifest read. Extending the named-network override at `src/lib/peer/conformance.ts:76-88` would affect other mounts.

```text
@ startChat(origin, access, mount) -> usable input, retry or reload
do:
  1. On home show an accessible control. Start on visibility within one viewport, focus, pointer intent or activation, whichever comes first. Start immediately on visible chat or absent observer support. Keep the report path eager.
  2. Restore saved key state first. Start one local runtime import. On the eligible free path overlap session and models. Give each fetch ten seconds through body parsing. Validate the session pool and a nonempty model ID.
  3. Preserve judge-specific refusal even if models fail first. Allow only the current mount and provider to install a result. Cancel obsolete requests. Do not boot from a stale successful session on a later retry.
  4. Apply the current manifest and peer policy before site actions or runtime boot. Preserve approval and provider selection. Block third-party contact until consent. Keep installed demo authorization before its protected model lookup.
  5. On success attach one renewal timer. Coalesce visibility and scheduled renewal. Preserve the live inference object on renewal. Keep the report and existing conversation visible during a renewal failure.
fail: failed session or models -> offer Retry chat. Retry only missing setup when the remaining state is current. No automatic turn.
fail: failed module import, retained content rejection or stalled boot -> retire this mount and offer Reload this page. Warn that unsent text can be lost. Never reload automatically.
```

Budget the setup wait separately from an actual answer. At 30 seconds without an active widget show the reload option and invalidate late completion. A failed cached content promise can survive a remount in `public/preview-assets/content-actions.js:38-56`. The same module URL can also retain a previous successful snapshot. A remount is insufficient to adopt a changed same-URL publication. Invalidate the old handle on a known change, require a full reload and recheck visibility before the next selection. Do not claim automatic detection of remote edits. Test both cases separately from a retryable inventory failure. Keep the judge path free, an installed assistant independent of a Retrofit session, and a public agent on its existing own-key policy.

## Catalog receipts

At `public/site-assets/site-actions.js:48-54` and `public/site-assets/bridge-actions.js:6-14` wrap only registration of `get_site_records`. Share one first-party module through `src/lib/generate/site-assets.ts:2-7`. Preserve the definition, schema, execution context, effects, grants and bridge origin policy. Keep the private bridge empty. Check relative import paths, server file tracing and archive membership through `src/lib/preview/artifacts.ts:42-45`, `src/lib/publish/assets.ts:10-15`, `src/lib/bundle/assets.ts:22-24` and `tests/agent/form-fixtures.ts:76-87`. No changes inside vendored modules.

```text
@ boundRecords(original result, request context) -> original, complete prefix or explicit size refusal
do:
  1. Validate source, collection, date, records and matching requested ID. Preserve an empty match. Never change record fields or IDs.
  2. Cap at 50. Measure serialized result and wrapped receipt against 65,536 JavaScript code units. Also budget 32 KiB for the UTF-8 encoded, JSON-escaped tool message including its envelope. Include bridge wrapping and reserve the maximum allowed identifier widths.
  3. Fit the largest ordered prefix of whole records that meets both limits. Preserve prior truncation and set it when any record was omitted. Check the final encoding again.
  4. If the first or individually requested record cannot fit, return a compact explanation and validated site link. Never skip to another record.
fail: a full conversation can still exceed the separate free request cap. Preserve that server refusal, explain how to ask a narrower question in a new chat and do not replay the turn.
```

The 32 KiB allocation is a proposed starting limit for one message. The registry cannot see all history or parallel tool results. Exercise the actual next request against the 98,304-byte cap at `src/lib/inference/proxy.ts:258-270`. Include escaping, emoji, multiple tools and long context. Use the real registry at `public/runtime/actions.js:133-157` and the actual tool-message shape at `public/runtime/runner.js:366-378` and `public/runtime/runner.js:596-606`. Run the [catalog evaluations](../2026-12-26-tools-recovery.md) in preview, published, installed and bridged contexts.

## Duplicate sends, D3-send

**Open dependency.** Reproduce [R7](../../research/2026-12-26-performance-and-outage-recovery.md#r7-chat-and-model-capacity) with an 800 ms lookup, double Enter, rapid clicks and mixed input against intercepted completions. The pinned control awaits preflight before marking a turn active at `public/runtime/ui.js:615-639` and `public/runtime/ui.js:667-685`. Its public API at `public/runtime/index.js:69-74` and `public/runtime/index.js:112-119` supplies no reliable pair of preflight events. Avoid keyboard interception, DOM observation or a timed lock that also blocks intentional steering.

Keep a local characterization probe and report the observed count. The required remedy belongs at the per-widget send entry, before the first await. A compatible runtime must release preflight on rejection, cancellation, disposal or transfer to the live turn. Require one bubble and one attempted completion, a working next send after failure, and preserved steering at `public/runtime/ui.js:1238-1260` and `public/runtime/ui.js:1321-1339`. Review a new upstream pin separately under the vendor workflow before adopting it. No local vendor patch or external request. Independent work may proceed after explicit first-party phase acceptance. Do not claim D3-send closed or accept it for release by implication.

## Automated proof

Run `pnpm exec vitest run --project unit tests/preview tests/inference tests/agent tests/generate tests/publish tests/bundle tests/vendor`. Exercise a stored key, judge activation in another tab, rapid provider changes, failed setup and policy denial. Extend `e2e/free-path.spec.ts:1`, `e2e/key-panel.spec.ts:1`, `e2e/judges.spec.ts:1`, `e2e/provider-switch.spec.ts:1`, `e2e/bundle-install.spec.ts:1` and `e2e/partner-booking.spec.ts:1` with local sources only. Require zero unauthorized contacts and no key in Retrofit requests or evidence.

Use the [matched protocol](../2026-12-26-performance-and-outage-recovery.md#measurement-protocol). Measure home with chat far below the fold and already visible. Before intent on the distant panel require zero runtime transfers and free starts. Check activation by keyboard. Reject lazy loading if intent-to-usable or first-answer tails regress. For the report require lower cold and primed input medians, unchanged or better tails, and no slower score. Keep recovery if a timing optimization fails and remove the failed optimization.

**Stop.** Record the candidate, first failures, repairs and results in the [plan handoff](../2026-12-26-performance-and-outage-recovery.md#handoff). Complete the [common gate](../2026-12-26-performance-and-outage-recovery.md#verification-and-acceptance) and stop for phase acceptance.
