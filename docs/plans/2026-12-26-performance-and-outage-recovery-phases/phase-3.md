# Phase 3. Reopen a report and resume on its own URL

**Outcome.** An authorized visitor can see a copied score on first paint. A slow or lost status response can be retried on the same analysis. Depends on Phase 2, which defines definitive failures and wait times. Implements the return visit and interruption part of D2.

## First proof

At the HTTP page boundary create a copied, live bakery analysis. With scripts disabled require 62 and the correct unofficial label in the returned report, with no status request. The current page sends progress. A different browser with no account, an unknown ID and a malformed ID must still see the same missing page without the host or score. Pair with a still-running job. Inject a single parsed 503 into the first poll, then a confirmed ready result. Assert one start total, one ID and one completed report. [R2](../../research/2026-12-26-performance-and-outage-recovery.md#r2-reopening-and-reconnecting) distinguishes this failure from a fetch exception.

## Scope and order

Own `src/app/r/[id]/page.tsx:15-38` and a new sibling error boundary as in `src/app/s/[host]/error.tsx:8-16`. Preserve `src/lib/analysis/owner.ts:54-60` and the private caching behavior at `src/proxy.ts:32-48`. Share a server-only result formatter with `src/lib/api/status.ts:12-39` and `src/lib/api/status.ts:61-81`. Use `src/lib/analysis/record.ts:121-157` and `src/lib/analysis/record.ts:180-196`. A copied report requires no additional Store read. Do not start a self-fetch from the page.

```text
@ open(id, cookies) -> ready props, polling view, missing page or retry page
do:
  1. Read the owner and record together. Preserve the missing-page branch. A throwing read reaches same-URL retry, with no private details in the error.
  2. Check expiry before using a copied snapshot. For a complete eligible copy produce the same report and installation eligibility as the full status response. Send only the existing client fields, ID, origin and save permission. Phase 6 adds the expected-session value to authorized save controls.
  3. Render the report immediately. Start no poll. Use the same UTC date on server and first client paint, then localize. Keep generation failure separate from the score.
  4. For unresolved work render progress. Keep owner-only dispatch on status reads. For an expired record show expiry only.
fail: the request never reaches a server -> the browser can reopen this URL once connected. Do not claim a cached offline reload.

@ watch(id, mount, signal) -> confirmed progress, report, final state or Resume
do:
  1. With one visible page and no outstanding request, fetch the same ID with include=result and no-store. Start a ten-second deadline covering the body. Ignore responses after disposal or ID change.
  2. For a valid running answer record the step and reset the transport budget. Keep the existing 1, 2 and 5 second progress cadence. Never follow a ready result with a second fetch.
  3. For ready require a compatible report and valid bundle flag. For failed or expired stop. For a missing or unauthorized ID stop and remove private actions. Do not retry a permanent client error.
  4. For timeout, offline, malformed JSON or result, 408, 429 or 5xx keep confirmed progress. Retry after 1, 2, 5, 5 and 5 seconds. Clamp each attempt to the remaining 30 seconds from the first failure. Honor any later server wait even on manual resume.
  5. Pause requests while hidden. Visibility and online events can wake one due read only. Cancel timers and body reads on disposal. Use one timer across simultaneous wake events. A confirmed terminal answer wins over a late read.
  6. At budget exhaustion expose Resume on this ID. A user gesture starts a new bounded read budget. A valid long server wait sets a visible time and wakes the control when due.
fail: no automatic start from a read exception, a corrupt response or an unknown outcome.
```

Replace the two-fetch logic in `src/components/analysis/AnalysisView.tsx:62-137` and simplify `src/components/analysis/poll.ts:1-22`. Reuse the status live region and keep the preview, install and save controls in `src/components/analysis/AnalysisView.tsx:142-166`. A generation refusal hides installation. A genuine null score remains a report if the contract allows it. Retain the Phase 2 timer for a stopped job. Use the latest failure, including one returned by a manual retry. Recalculate on wake, guard long timers and clear stale ones. Restrict the three-attempt exception to an explicit, structurally valid counting refusal with a positive bounded delay in `src/components/analysis/AnalysisView.tsx:169-204` and `src/components/analysis/request.ts:46-85`. Otherwise only an explicit Analyze again starts a new ID. Phase 6 covers a missing start reply.

## Automated proof

- Run `pnpm exec vitest run --project unit tests/analysis tests/api/analyze.test.ts tests/accounts tests/preview tests/publish`. Test a stalled body, late success, two visibility events, hidden retry deadline, a 1.6-second wait, an incomplete result, 404, 429 with a long wait, robots refusal, expiry and unmount. If a valid response never arrives, assert a working Resume control within budget. Include a lost first page read followed by a successful reset.
- Extend `e2e/analyze.spec.ts:1`, `e2e/analyze-blocked.spec.ts:1`, `e2e/score-view.spec.ts:1` and `e2e/privacy.spec.ts:1`. At 30 seconds offline allow explicit Resume. Inspect requests and server counters. Expect no second start, new origin GET or extra free use. Test anonymous and attached ownership, deletion, account switch, v1 fields, large reports, a denied bundle and a blocked preview. Compare first HTML, hydrated report, compact and full status, saved report, public report, score endpoint and badge separately. Check two time zones, one announcement per transition and no hydration warning.
- Retain the compact 2,048-byte limit and the 10-analysis, 20-viewer test in `tests/perf/analyze-load.test.ts:55-60`, `tests/perf/analyze-load.test.ts:82-119` and `tests/perf/analyze-load.test.ts:124-153`. Preserve up to two reads, three foreground operations on that anonymous path, one idle dispatch operation and p95 below 250 ms. Include a saturated queue followed by a copied revisit. Confirm queued workers still advance through worker completion and running polls without depending on completed visits.
- Use the [matched browser protocol](../2026-12-26-performance-and-outage-recovery.md#measurement-protocol). Require zero status reads for a copied revisit, at most one per tick for pending work, and lower cold and primed score medians with no worse tail. Measure page bytes, first byte and generation time. If server-side bundle evaluation erases the gain, retain same-ID recovery and measure a separate late eligibility check before accepting a new request on the ready path.

**Stop.** Record the candidate, first failures, repairs and results in the [plan handoff](../2026-12-26-performance-and-outage-recovery.md#handoff). Complete the [common gate](../2026-12-26-performance-and-outage-recovery.md#verification-and-acceptance) and stop for phase acceptance.
