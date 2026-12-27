# Phase 8. Repair account lists and reduce work on large accounts

**Outcome.** An interrupted sign-in can recover its reports. Publishing picks the same source with fewer full reads when the measurement justifies it. Daily ownership checks no longer skip every other day on an exact clock. Depends on Phase 7. Implements the account portion of D5 and rechecks in D6. Keep these changes in separate reviewable commits within the phase.

## Attach every proven record

First repeat [R4](../../research/2026-12-26-performance-and-outage-recovery.md#r4-large-accounts-and-snapshots) with three anonymous analyses and a failed middle read. Inspect ownership and the actual account list separately. Today two become attached with zero listed, then three with one listed. Require two and two after settlement, then three and three after a healthy sign-in. An unrelated visitor must gain nothing. The Phase 1 account preconditions still apply to this phase and its timed fixtures.

Own `src/lib/api/confirm.ts:94-109`, `src/lib/analysis/owner.ts:68-100`, `src/lib/analysis/account-list.ts:19-41` and the existing account page. Keep sign-in independent of attachment failure. Preserve the existing account association and compare-and-set conflict handling against Phase 4.

```text
@ attach(visitor, account, indexed IDs) -> new count and recoverable omissions
do:
  1. Read the bounded visitor index. For each existing ID verify the original visitor, stored lifetime and current account. Ignore foreign or missing records.
  2. Attach only unbound records. Retry version loss up to the existing three attempts. Collect each result independently, including already attached records for this account.
  3. Merge once into the current account list with its version check. Preserve order and corrected host for existing entries. Append genuinely new attachments in visitor order. Fill free older positions with missing existing attachments, never evicting current entries for repair.
  4. Count only new attachments. Report a partial pass without identifiers. A later sign-in repeats the bounded pass. If the original index was lost, a visitor can reopen a known owned ID and explicitly save or attach it after confirming the account.
fail: no scanning private keys, transfer to a second account or renewal of analysis lifetime. Recheck Phase 1 deletion before committing an account index.
```

Cap the list at 50 and offer ten recent choices. Preserve `src/lib/claims/sources.ts:17-38` and Phase 4 final-host checks. Test concurrent new entries, an evicted older record, list write failure, a missing visitor index, no-op repeat, independent browser ownership, expiry notices and account change. If an explicit save exists without attachment, retain that proven save path instead of adding a new control.

**Conditional grouping.** First measure the repaired version with bounded concurrency of five against the current parallel pass. The 50-record baseline peaked at 50 concurrent calls. Keep the concurrency limit only if it preserves time to sign in or materially reduces measured contention without increasing timeouts. Do not ship grouped database attachment without evidence that large passes matter. If warranted, compare one transaction per group of five returning just the necessary entry fields and per-ID disposition. No client-supplied owner or expiry. Test rollback of one group and recovery of the rest. The estimate is 103 to 13 calls for 50, with one index read, ten groups and two list operations. Count any added coordination or retries separately.

## Select the publish source

Start with two account list labels that disagree with the actual redirect host and two identical fetched times. Freeze the expected ID and report independently in a fixture. Reproduce the 57-call path at 50 copied candidates. Compare the current five-at-a-time scan with a local full-value batch and a narrow projection. Own `src/lib/publish/publish.ts:19-56`, `src/lib/api/publish.ts:42-76` and a server-only bounded Store operation. Keep the publication transaction's claim and freshness checks and generation fallback intact.

```text
@ select(account, host, current time) -> eligible analysis or none
do:
  1. Read the existing list and publication summaries. Preserve order and expiry filtering. Zero or one live candidate takes the original path.
  2. For several, read at most 50 matching records in one call. Check account in storage. Return ID, version, expiry, copy completeness, actual final host and fetched time. Exclude content and private identifiers from the response.
  3. Apply the same host normalization, Phase 2 eligibility, greatest valid fetched time and first tie in application code. Use the existing resolver for incomplete, legacy, joined or ambiguous candidates before ranking.
  4. Fetch the winner with account authorization again. Recheck version, expiry, host, timestamp, usable snapshot and score. On drift or incomplete projection use the original bounded scan once. Never publish from the projection itself.
fail: uncertain source or claim -> preserve the current publication. No cached authorization and no separate summary writer.
```

Treat an unknown home-status field according to Phase 2 compatibility. Include an eligibility indicator in the projection where needed. Keep the same answer when a join, owner refresh, attachment or publication races this call. Test actual page, claim panel, public files, badge, sitemap, public report, score, removal and later transfer. Existing saved copies remain independent. Compare real application calls and SQL work. The five warm 50-record source reads had a median of 145.4 ms. That is a reference point, never a substitute for the matched baseline. At 50 copied reports require one full winner and at most nine calls for a normal first publish versus 57. At ten compare 17 to nine. At one keep eight. Report any change to the reference session costs from Phase 1. Drop the optimization on slower p95, more failures, higher peak memory or inconsistent selection. Do not ship both trial paths.

## Align daily eligibility

[The R8 experiment](../../research/2026-12-26-performance-and-outage-recovery.md#r8-database-operations-and-scheduled-recovery) found checks on days 2, 4 and 6. Honor the daily checks at `src/lib/site/legal-texts.ts:104`. For the existing 04:41 UTC invocation at `vercel.json:19` use one UTC calendar day for ordinary eligibility. This can check a recently verified claim on the next UTC date in less than 24 hours. Never turn three invocations in one day into three failures. Keep the slower lapsed interval and the actual hosted schedule unchanged.

```text
@ recheck(run start UTC) -> counts, oldest observed due age and deferred work
do:
  1. Use the UTC date boundary for the ordinary cutoff in both adapters. Preserve the slow-lapsed age and weekly rule. Select 51, start at most 50 with four workers inside 40 seconds.
  2. For each scheduled result recheck claim, token, status and last counted check under the existing lock before applying a pass or failure. Discard a superseded result, a later check or another result for this date. Keep the host-transfer lock order.
  3. A deferred attempt affects order only. A failed manual check on a verified claim never counts. Record actual completion separately from eligibility. Lapse on the third distinct consecutive counted failure, restore on a pass.
  4. Keep counts of completed, deferred, overflow and record errors. Report overflow as a lower bound. Measure the actual oldest unchecked age across the entire synthetic due set, separately from the ordered sample.
fail: preserve daily alerting and existing visibility if reads or recording fail. Later invocations reconsider unrecorded work.
```

Own `src/lib/claims/recheck.ts:38-76`, `src/lib/claims/verify.ts:139-148`, `src/lib/api/claims-recheck.ts:10-26`, `src/lib/accounts/supabase.ts:390-396` and `src/lib/accounts/memory.ts:398-416`. Use a forward migration for the locked scheduled result check. Preserve the partial index and counted versus displayed timestamps at `supabase/migrations/20261125070000_claim_attempts.sql:19-34` and `supabase/migrations/20261125080000_claim_checks.sql:42-55`. Include concurrent invocations, a check crossing midnight, long-lapsed records, token replacement, manual success during a failed lookup, DNS and meta deferral and 51 or more due rows. Show that a missed invocation cannot create fictitious failures. A backlog can still delay coverage.

## Automated proof

Run `pnpm exec vitest run --project unit tests/accounts tests/claims tests/publish tests/store tests/ops` and `pnpm test:db`. Extend `tests/claims/recheck.test.ts:52-63`, `tests/publish/publish.test.ts:101-145` and both adapter contracts. Use the [matched database protocol](../2026-12-26-performance-and-outage-recovery.md#measurement-protocol) before retaining either optimization. Exercise `e2e/account.spec.ts:1`, `e2e/claims.spec.ts:1`, `e2e/publish.spec.ts:1` and `e2e/score-view.spec.ts:1`. Validate the first and third failed days and the first pass through every public reader. Record separate dispositions for list correctness, grouping, shortlist and daily eligibility in the local handoff.

**Stop.** Record the candidate, first failures, repairs and results in the [plan handoff](../2026-12-26-performance-and-outage-recovery.md#handoff). Complete the [common gate](../2026-12-26-performance-and-outage-recovery.md#verification-and-acceptance) and stop for phase acceptance.
