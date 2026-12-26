# Phase 4. Keep completed private analyses available for seven days

**Outcome.** An owner who never polled can first open a completed report on day six. Other visitors still need a fresh scan when public reuse ends. Depends on Phase 3 and its reader checks. Implements the long-absence part of D2.

## Prove the missing result first

Run the two-analysis experiment from [R6](../../research/2026-12-26-performance-and-outage-recovery.md#r6-lost-acknowledgements-and-delayed-writes) through actual start and completion. Register two owners before completion, collect only one result, advance 86,610 seconds plus 1 ms. The unopened analysis currently becomes stale. Inspect the records **before any poll**, remove access to the shared job by advancing its TTL and require both owners to get the same 62 and original fetch time. A new public caller must perform a new crawl. Check the independent expiry of each analysis to the millisecond.

## Keep one result for waiting analyses

The privacy contract is at `src/lib/site/legal-texts.ts:63-65`. Reuse existing expiring KV storage. A longer alias would change public reuse. Copying at the end into every waiting analysis would require an unbounded recipient list and writes on the worker's deadline. Instead record the latest private expiry for the job and at most one result for all still-authorized private readers. Keep the existing per-analysis copy on read. This costs up to one additional retained snapshot for a job with private demand, even if everyone opened it immediately.

Own `src/lib/analysis/run.ts:91-111`, `src/lib/analysis/record.ts:51-88`, `src/lib/analysis/record.ts:121-157`, `src/lib/crawl/jobs.ts:50-85` and `src/lib/crawl/worker.ts:35-78`. Add narrow operations to the existing Store adapters, with one forward migration. Keep `src/lib/crawl/jobs.ts:124-145` and public alias expiry independent. Use the same job lock for registration and terminal transition. Store no visitor, key, email or account list in the companion value. Never derive authorization from a job ID.

```text
@ register(analysis, job) -> stored private analysis or confirmed failure
do:
  1. Lock and revalidate the job and any joined destination in stable ID order. Bound resolution to the existing three hops. On a changed chain retry from the original once, then fail visibly.
  2. If ready, copy snapshot, score and original ready time into the new analysis now. If queued or crawling, point the analysis at the resolved job and extend its private demand to max(previous, analysis.expiresAt).
  3. Insert the analysis in that transaction. Preserve the existing expiry notice lifetime. A known failed job carries its original failure, never invented content. Do not follow a public alias after registration. Do not acknowledge an inaccessible record.
fail: on a lost reply check the preallocated private ID and owner before continuing. Never create a second ID inside this retry.

@ finish(job, version, lease, result or destination) -> committed, superseded or unconfirmed
do:
  1. Lock relevant jobs and companion keys in stable order. Recheck versions, live lease token, final status and destination. Reject cycles and excessive depth.
  2. For a join, pass the waiting expiry to the destination and retain a short private pointer for the source until its own demand ends. If the destination is ready, save the result under the destination key now.
  3. For ready, commit the job and its private result together when demand is still live. The private payload is snapshot, score and ready time. Never extend from a later read. Skip private storage entirely on a public-only job.
  4. A definitive failure stores no successful result. Release the worker normally. After a lost commit response inspect the job version and committed outcome before deciding whether any repeat is safe.
fail: rollback cannot leave a ready job missing its promised result. A lost acknowledgement must never overwrite ready with failed.

@ recover(owned analysis, now) -> view or expired
do:
  1. Recheck ownership and analysis expiry. Prefer the existing private copy.
  2. For an uncopied analysis use one private Store call to read the live job or, if absent, its unexpired companion. Follow one joined hop per status response. Bound the total joins.
  3. Reuse the versioned copy path. Concurrent attachment wins its account field. Keep the original creation time, ready time and expiry. Update the account host in place on a ready read. Keep Phase 1's update-only rule after deletion.
fail: no recoverable data -> explain that the previous result is unavailable and offer a new analysis. Never infer a score from an alias that now points elsewhere.
```

Use a pointer only for an outstanding demand that predates a join. Back it with the same expiry at each hop. A later registration follows the chain before attaching. Track depth on the private record across polls. Recheck joins that extend a chain after registration. Reject an overlong join before reporting completion. Keep the old job TTL and cleanup contract. The companion expires at the last private expiry, without the extra seven days for notices. Test that neither public scoring nor creation of a new private analysis can use it after shared expiry.

## Automated proof and migration checks

- Update `src/lib/api/status.ts:61-81`, `src/lib/api/saved-reports.ts:33-47`, `src/lib/preview/artifacts.ts:64-95` and `src/lib/publish/publish.ts:30-45` through the authorized resolver. Resolve joined ready work within the existing hop bound for non-polling readers. Test direct save, install, preview and publication as the **first** read on distinct records. Assert payload, score version, redirects and no new crawl. A list label is advisory. For `src/lib/claims/sources.ts:31-38` resolve completed work before creating a claim. Pass the displayed host as an optional expectation from `src/components/claims/ClaimsSection.tsx:83-87`. At `src/lib/api/claims.ts:58-76` compare that hint to the authorized source. It can only veto the choice. If different, return conflict before consuming a change or issuing a token, refresh the corrected label and require reselection. Supply the actual host separately from translated text in `src/lib/claims/sources.ts:40-59`. If the label update fails, expose reopen or save the report as a stable claim source. Preserve older callers that provide only a source. Preserve the existing pre-score host case and saved-report source in `tests/claims/sources.test.ts:55-68`. Do not load snapshots to build the choices.
- Run `pnpm exec vitest run --project unit tests/analysis tests/crawl tests/claims tests/accounts tests/publish tests/preview tests/api tests/store`. Include expired versus missing, owner versus stranger, aliases replaced by refresh, cached ready starts, a join into a public job, joins both sides of completion, lease loss, copies racing attachment, v1, failure and retry. Exercise 1, 10 and 50 analyses on one job and on distinct jobs. Count terminal writes, bytes retained, cleanup and foreground work independently. One waiting job may write at most one extra result regardless of visitor count.
- Use `pnpm test:db` for controlled concurrent starts, completion, joins, expiry, attachment, lost responses and rollback. Validate a real cleanup pass, grants and plans. Update instrumentation in `src/lib/store/counting.ts:18-30` so the new lookup counts as a read. Record its internal database accesses separately. Keep the Phase 3 load budgets, including a real join. Repeat the browser return test after expiring the job.
- Install compatible readers and migrations before relying on new writers. Existing copied records work unchanged. Bring a legacy pending record into the same flow when an authorized reader finds a live job. An unopened old record without registration may already have lost its job. Do not promise retroactive recovery or run a broad scan. Keep compatible reads until the last registered analysis expires if writers are reverted. A public TTL change, extra permission or missing private result on a confirmed new completion blocks acceptance.

**Stop.** Record the candidate, first failures, repairs and results in the [plan handoff](../2026-12-26-performance-and-outage-recovery.md#handoff). Complete the [common gate](../2026-12-26-performance-and-outage-recovery.md#verification-and-acceptance) and stop for phase acceptance.
