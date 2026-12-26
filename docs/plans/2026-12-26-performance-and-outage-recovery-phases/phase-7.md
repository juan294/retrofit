# Phase 7. Count once, recover queued work and reduce waiting reads

**Outcome.** An admitted repeat survives a lost acknowledgement. A visitor can see a queued scan start or expire. A stalled public score request checks less often. Depends on Phase 6 and the terminal writer from Phase 4. Implements the counter and queue parts of D5 and queued polling in D6.

## First proofs

1. Reproduce [R6](../../research/2026-12-26-performance-and-outage-recovery.md#r6-lost-acknowledgements-and-delayed-writes) with limit one. Commit the increment and drop its acknowledgement. At 10,001 ms the same marker must still pass with count one. A distinct marker must be refused and increase the denied count as today.
2. Repeat [R3](../../research/2026-12-26-performance-and-outage-recovery.md#r3-score-api-and-queue). Fail insertion and separately drop a committed claim reply. Inspect queue, job, slot and worker-start counters before asking again. In the first case no new alias may point to absent work. In the second no worker may begin before the lease ends. Prove a subsequent dispatcher starts exactly one eligible worker or reports expiry.
3. Hold all eight slots. With zero-cost calls and the default 25-second wait the current handler reads the job 101 times. Require at most 16 while it remains queued and a 202 with a 20-second wait. Preserve immediate ready and active completion.

## Transaction boundaries

Own `src/lib/fetch/limits.ts:88-157`, `src/lib/fetch/limits.ts:167-178`, `src/lib/billing/daily-sites.ts:23-28`, `src/lib/analysis/capacity.ts:38-56`, `src/lib/crawl/jobs.ts:175-206` and the existing Store adapters. Add forward functions using the same fixed windows and queue as `supabase/migrations/20261115120000_store.sql:189-213` and `supabase/migrations/20261115130000_claim_with_lease.sql:25-68`. Keep the general queue contract intact for other consumers. Test each transaction independently before changing the next caller.

```text
@ countOnce(marker, window, limit, endsAt, deadline) -> admitted, refused or undecided
do:
  1. Lock marker then counter. Bound lock and statement waits by the smaller of one second and remaining caller time. Recheck window after waiting.
  2. A live counted marker admits immediately. A legacy pending marker permits bounded observation only. Return undecided if its owner has not finished.
  3. Increment the existing window exactly once for this attempt. On admission persist the counted marker to the same window end in this transaction. On refusal commit the denied increment with no marker.
  4. A lost answer never authorizes work on its own. Read back the same marker, or answer undecided. A repeat uses that same origin, principal and window while valid.
fail: no late admission from an expired window. Recompute the caller's bucket before a fresh attempt. Never merge per-attempt and distinct-site limits.

@ admit(origin, expected alias, proposed job, owner decision, deadline) -> existing, queued or refused
do:
  1. Resolve the reusable job and owner policy as now. Return a live reusable job without charging another global slot. Return the Phase 2 timed refusal separately from a successful start, including when a conflicting writer wins.
  2. For a new job lock the origin alias and verify its expected version or absence before spending the global allowance. On conflict return to resolution within the existing five attempts.
  3. In this transaction count the origin for the UTC day. Preserve the previous ready alias on a refused owner refresh. On any other refusal publish no job or alias. Keep the existing daily-limit or counting response.
  4. On admission insert the job, queue row with original expiry and alias together. Commit before dispatch. The queue row is proof of admission. Never reconstruct it from queued status alone.
fail: on a lost response check the original candidate ID and current alias. Join only proven work. No repeat increment or second enqueue from an exception.
```

This removes the new-writer interval in which a joiner could observe a job before its count. A new job becomes visible only after insertion. Keep direct client, account, free-analysis and API-key limits in their current order at `src/lib/analysis/run.ts:58-111` and `src/lib/api/score.ts:163-199`. A legacy pending marker with an unknown old increment cannot establish historical admission. Drain old creators before claiming the guarantee. Preserve old job and marker reads through their TTLs. No retrospective recount.

## Survive a lost claim answer

Keep `src/lib/analysis/capacity.ts:76-137`, `src/lib/crawl/worker.ts:35-78`, `src/lib/api/dispatch.ts:6-15` and the Phase 4 commit order aligned. A consumed queue row cannot distinguish a lost answer from an active owner. Retain the existing crawl queue row with nullable slot key and token until the worker has actually transitioned the job. No new queue or sweeper. Limit this behavior to the crawl-specific claim.

```text
@ dispatch(invocation) -> number of scheduled workers
do:
  1. Check remaining function time. In one call select the oldest live eligible item, skipping locked rows and claims whose exact slot token is still live. Recheck ownership under lock.
  2. Reserve a free slot and stamp that row with its slot and token. Preserve sequence and original queue expiry. An idle or full round still costs one operation.
  3. Before any site contact, in one transaction verify the row and live slot token, job version, queued state and age. Acquire the job lease, enter crawling and remove the row together.
  4. On a lost claim, let the next normal dispatch reclaim the retained row only after the recorded owner is gone. A delayed worker with a superseded token must stop. On a lost start acknowledgement read back ownership before any contact.
  5. Once crawling, keep the current heartbeat, progress, stale rule and worker completion dispatch. A crashed active job follows the stale path. Do not silently run it again.
fail: no later dispatch or the original queue age passes -> show queue expiry on read and allow an explicit new start. A requestless system has no promised wake time.
```

Use a consistent lock order for queue, slot, job lease and job row. Test renewal against reclamation. Preserve the 60-second invocation limit and ten-second margin. Keep the original queue age at 120 seconds and stale check after lease expiry and more than 90 seconds of inactivity in `src/lib/crawl/jobs.ts:88-120`. An old dispatcher could consume a stamped row. Install compatible readers first and drain old dispatchers before activation or rollback. Pending unproven legacy work can expire. Never bypass admission to rescue it.

## Wait for a public score

Use the invocation start for the overall budget at `src/lib/api/score.ts:139-142` and `src/lib/api/score.ts:208-229`. Include admission, sleeps and I/O. Bound outstanding reads, including response parsing. An expired request with no confirmed job returns unavailable. A live running job gets the existing 202. Preserve the single immediate read for zero-wait fixtures.

For queued work read immediately, then after 250, 500 and 1,000 ms, then every 2,000 ms with the last sleep clamped to the remaining budget. In the zero-cost case the last reads are at 23.75 and 25 seconds. Skip missed slots. As soon as crawling is observed use 250 ms again. Never wait beyond the caller budget for the final check. Leave the browser loop and the [35-second action and bridge contract](../2026-12-26-tools-recovery.md) unchanged. A transition just after a queued check can cost up to 1.75 extra seconds on aligned clocks. Reject slower active polling.

## Automated proof

- Run `pnpm exec vitest run --project unit tests/fetch/limits.test.ts tests/analysis tests/crawl tests/store tests/api tests/billing tests/agent`. Include concurrent duplicates at the cap, midnight, old pending and counted markers, other origins and callers, owner refusal, lost writes and delayed callbacks. Check the fresh count path in one adapter call versus three. A later unproven rejection cannot be described as a known clean rollback.
- Run `pnpm test:db` with independent clients. Inspect committed rows under fault, contention, old and new consumers, no-slot and no-item rounds, queue cleanup, reversed delivery and a dead worker. Require exactly one contact sequence, no idle slot leak after expiry and no dispatch from an unauthorized private status or internal request. Preserve the general arrival dispatch at `src/lib/api/analyze.ts:35-38` and `src/lib/api/score.ts:139-142`, even for early returns. Preserve the existing generic Store tests, update the crawl counters, and retain all Phase 3 load budgets.
- Test long-queued, immediately active, joined, failed and near-deadline completions with zero and injected RPC cost. Compare first-ready times, 202 rate, job reads, total operations through settlement and actual elapsed time separately. The 113 to 28 estimate assumes unchanged surrounding work. Record the real total with the new transactions. Use the actual API, guide and bridge in `e2e/score-api.spec.ts:1` and `e2e/bridge.spec.ts:1`. No extra crawl, changed CORS, score, wait header or account charge.

**Stop.** Record the candidate, first failures, repairs and results in the [plan handoff](../2026-12-26-performance-and-outage-recovery.md#handoff). Complete the [common gate](../2026-12-26-performance-and-outage-recovery.md#verification-and-acceptance) and stop for phase acceptance.
