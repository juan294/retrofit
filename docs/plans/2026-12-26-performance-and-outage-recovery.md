# Retrofit performance and outage recovery

26 December 2026 · Implementation plan for approval · [Audit](../research/2026-12-26-performance-and-outage-recovery.md) · [Assessment](../research/2026-12-26-performance-and-outage-recovery-assessment.md) · [Tool behavior and evaluations](2026-12-26-tools-recovery.md)

**Start with account deletion.** A retry can currently report success while a second session still resolves. Then keep outage pages out of scores and let visitors reopen reports without another scan. Those first three phases deliver independent user benefits before the larger retention and queue changes.

**Shared rule.** Advance visible state only on a confirmed, authorized result. Repeat a read on its existing identity within a deadline. Reconcile an uncertain write before another attempt. Make the smallest operation that must succeed together atomic in the database that already owns it.

## Execution order

The [eight audit findings](../research/2026-12-26-performance-and-outage-recovery.md#evidence-and-limits) use IDs R1 through R8. D1 through D6 identify the [engineering decisions](../research/2026-12-26-performance-and-outage-recovery-assessment.md#recommended-changes). Execute and accept one phase at a time. Shared session, Store, job, report and browser contracts make parallel integration inappropriate.

| Phase | Visible acceptance condition | Findings |
| --- | --- | --- |
| [1. Account deletion](2026-12-26-performance-and-outage-recovery-phases/phase-1.md) | Every old session fails after deletion. An interrupted owner can finish without ordinary account access. | R5, D1, D4 |
| [2. Homepage and scoring](2026-12-26-performance-and-outage-recovery-phases/phase-2.md) | A bakery outage produces a timed refusal. Recovery produces 62. The published copy survives. | R1, R3, D2, D6 |
| [3. Report and reconnect](2026-12-26-performance-and-outage-recovery-phases/phase-3.md) | An already copied report needs zero status requests. Transient errors resume on the same ID. | R2, D2, prior R-1 |
| [4. Long absence](2026-12-26-performance-and-outage-recovery-phases/phase-4.md) | A completed, unopened report works on day six. Public reuse still ends at 24 hours. | R6, D2 |
| [5. Chat and catalog](2026-12-26-performance-and-outage-recovery-phases/phase-5.md) | The visitor can recover chat independently. Large catalog reads yield whole records or a clear size refusal. | R2, R4, R7, D3. D3-send remains open. |
| [6. Interrupted writes](2026-12-26-performance-and-outage-recovery-phases/phase-6.md) | Malformed replies preserve form state. Checkout and installed forms never replay themselves. | R2, R5, R6, D4, D6 |
| [7. Counting and queue](2026-12-26-performance-and-outage-recovery-phases/phase-7.md) | A lost admission reply charges once. A lost claim recovers or visibly expires. Waiting requests use fewer reads. | R3, R6, D5, D6 |
| [8. Account work and claims](2026-12-26-performance-and-outage-recovery-phases/phase-8.md) | A healthy repeat lists all three eligible reports. Publication chooses the same winner. Daily checks count distinct days. | R4, R8, D5, D6 |

**Decisions included in approval.** The cookie retained after removal of account data authorizes only deletion recovery. An inactive profile marks progress until Auth removal, even if the cookie expires. This closes the current checkout path during an Auth failure. It changes existing tests. The seven-day promise covers confirmed new completions even if no browser returned. It requires storage for a private result independent of public reuse. Daily ownership eligibility means one UTC calendar day, which can be shorter than 24 hours after a late verification. The existing slower lapsed checks stay in place. A delayed deletion response clears only a matching revoked session on return. A short completion cookie proves that notice. Account forms opened before switching sessions require a refresh.

**Scope limits.** Preserve Next.js, PostgreSQL, the existing service client, browser runtime, current origins, public score contract, grants, consent, rate limits, site pacing and judge access. Use existing KV, queue and account records. No new service, table, background replay, service worker, new dependency, shared private cache or vendor edit. Do not retain prompts, keys, private responses or filled forms for offline use. The next likely change if duplicate chat sends persist belongs in the runtime's per-widget send entry at `public/runtime/ui.js:615-639`. It requires a compatible upstream revision. The current pin is `05165377aca457381bd41b5c05e7a26cd23e6d74` at `package.json:22-23`.

Leave the quota ledger, streaming, ZIP generator, record-ID allocation, private static-file optimization and general indexes unchanged. R7's saturated free path, R4's large-file reads and R8's maintenance queries lack measured production pressure. A 5× reduction in a specific request count cannot establish a 5× speedup for a page. An index, new table or service would need a reproduced workload the simpler approach cannot handle.

## Consumer sweep

The [search commands and file index](2026-12-26-performance-and-outage-recovery-phases/consumers.md) map direct references, writers, tests, fixtures, browser helpers and scripts to phases. The broader searches include type-only and read-only compatibility matches. Revisions after review add specific callers to the phase records, including the delayed sign-in redirect, profile locks and late host correction. Recheck new consumers on the implementation base. Source controls when the local graph is partial.

| Shared behavior | Readers and writers to prove separately |
| --- | --- |
| Session and profile | Phase 1 covers confirmation, pending link, switching, renewal, eviction, sign-out and deletion. Check the account, saved page, account POST operations, analysis, billing and webhook paths. Keep independent visitor ownership at `src/lib/analysis/owner.ts:42-65`. |
| Crawl, report and failure | Phases 2 to 4 cover direct and redirected crawls, worker failure, cache reuse, client status, agent score, guide, bridge, preview and install. The production resolver at `src/lib/analysis/record.ts:121-157` has four direct callers, `src/lib/api/status.ts:73`, `src/lib/api/saved-reports.ts:38`, `src/lib/preview/artifacts.ts:71` and `src/lib/publish/publish.ts:36`. Claims also read the record directly at `src/lib/claims/sources.ts:31-38`. |
| Stored copies and visibility | Phases 2, 3, 4 and 8 must independently assert private, saved and public HTML, JSON score, generated files, ZIP, badge, sitemap, v1 hints, transfer and revocation. Keep shared labels and older absent fields compatible. See `src/lib/publish/files.ts:68-87`, `src/lib/badge/handler.ts:6-35` and `src/lib/publish/sitemap.ts:4-14`. |
| Client and agent operations | Phases 5 and 6 own the free and judge setup paths, saved keys, every JSON form consumer, redirects, model, demo, peer, installed and hosted actions. Keep consent before contact and retain dry runs. The [tool contract](2026-12-26-tools-recovery.md) specifies score and catalog receipts. |
| Shared adapters | Phases 1, 4, 7 and 8 keep memory and Supabase behavior aligned. Update interfaces, runtime construction, fakes, counting, jitter, status telemetry, access tests and real-client contract checks at the first new method. See `src/lib/store/types.ts:19-63`, `src/lib/store/counting.ts:18-30`, `src/lib/server/runtime.ts:114-126`, `tests/helpers/server-deps.ts:108-139` and `src/app/api/analyze/[id]/route.ts:26`. |
| Queue and schedules | Phase 7 checks both API paths, owner status, worker completion, internal dispatch, admission, cleanup and old jobs. Phase 8 checks sign-in, daily and manual claim checks, source selection, refresh and removal. Preserve existing authentication, alerting and schedule. |

## Stuck states and recovery

| State | What the person or caller can do | Required proof |
| --- | --- | --- |
| Interrupted deletion or sign-in | Reopen the account. Finish the confirmed pending deletion, check the sign-in email or request a fresh link. If the stage cannot be proved, show the support contact. | Two sessions, dropped redirects, prior and new account, replayed link and provider failure. No false success. |
| Site unreachable, denied or queued | Wait until the stated time, correct the address or use an explicit new analysis after terminal expiry. Agents receive the same distinction. | No error score, premature contact or duplicate worker. The next eligible attempt recovers. |
| Lost page, status or start | Retry the same URL or Resume the same ID. A lost first ID or owner cookie can require an explicit new start. | Open content survives an outage. A complete offline reload needs connectivity. Ownership failure never serves cached private data. |
| Missing result after a long absence | Open a registered completion before expiry. For a lost legacy result, explain the gap and offer a fresh read. | Test unopened, joined, expired and wrong-owner records separately. |
| Chat, model, consent or partner unavailable | Retry setup, choose a key if appropriate, reopen a blocked confirmation or cancel. Check the destination after uncertain delivery. | Recover without rescanning. No automatic chargeable turn or POST. D3-send remains separately visible. |
| Uncertain account, form or payment change | Keep safe inputs. Recheck the relevant account entry or provider state. A lost one-time secret needs an explicit restart or revoke. Restart a failed authorized download. | Verify actual mail, rows, archive, payments, reservations and recipients in fixtures. Navigation alone proves no effect. |
| Interrupted attachment, claim or publication | Sign in again, save a known owned report, reselect a corrected host or check the current publication. Deferred checks are eligible on a later run. | No transfer from another visitor, hidden newer entry, duplicate daily failure or stale public visibility. |

## Measurement protocol

Use the [audit workload](../research/2026-12-26-performance-and-outage-recovery.md#evidence-and-limits) with a fresh baseline and candidate from named commits, one machine and one workload at a time. Record versions, build identity, fixture inputs, warmups, raw samples without visitor data, counts, failures and nearest-rank p50 and p95. Use the same scripted order on both builds. Repeat an inconclusive comparison before deciding. Never count failures as faster results. Keep correctness fixes when a speculative speed change fails, remove the failed change and record the disposition.

- **Browser.** Use the production build and local free-session fixture as in [R2](../research/2026-12-26-performance-and-outage-recovery.md#r2-reopening-and-reconnecting). Run at least 30 visits per build per condition on mobile Chromium, 390 × 844 touch, no CPU throttle, 300 ms latency, 125,000 bytes/s down and 62,500 up. Compare disabled cache and fresh contexts primed once. No request interception in timing runs. Record navigation to visible score, usable input, intent to input, first deterministic answer, transferred bytes, status reads and completion rate. Separately repeat under 4× CPU slowdown, a burst of dropped requests, a stalled body, backgrounding and 30 seconds offline. For a claimed improvement require a lower median on the named path, no higher p95 or failure rate and zero added duplicate effects. Keep manual hardware evidence separate.
- **Database.** Use [R4](../research/2026-12-26-performance-and-outage-recovery.md#local-supabase-measurements) on both adapters with 1, 10 and 50 copies, including the 1,000-product, 285,549-byte snapshot. Include mixed sizes, legacy snapshots, expired and unresolved work, concurrent writers and lost replies. Warm once, then use at least 30 measured operations per variant with fresh state for each first mutation. Exclude setup. Count client fetches, internal statements, logical bytes, peak overlap, memory, lock waits and wall time separately. Use local plans with buffers on disposable synthetic data only. Compare full publish and source lookup separately.
- **Count targets.** 57 to 9 publish calls, 103 to 13 attachment calls if grouping qualifies, 101 to 16 queued job reads, 51 to at most 9 contested checkout attempts, 16 to 8 robots lookups. Each ratio applies only to the fixture in its phase. Time-based count targets use simulated time and zero RPC cost. Also test real local and delayed calls. Preserve small workloads and user-visible outcomes. Report a miss as a miss.

## Verification and acceptance

**Automated, per phase.** After authorization take a local worktree or temporary branch from accepted `develop`. The lead owns local integration. Assign one implementation owner for the phase. Revalidate source and the actual installed Next.js guide before code changes. Start with the phase's failing example and its preservation case. Use an independent expected value and prove the test catches a wrong result before changing production behavior. Run targeted checks, independent review, repair and simplify. Commit the candidate before the gate. Retain the first failure and aggregate subsequent results. Rerun affected checks and the complete gate on the exact final commit.

```sh
python3 .rpi/scripts/rpi-verify.py
node tools/release/analyze-evidence.mjs "$(git rev-parse HEAD)"
```

Run sequentially in the isolated candidate. Require clean whitespace, RPI installation, evidence start, vendor, agent and peer checks, typecheck, lint, unit, coverage, disposable database, build, performance, browser and evidence seal per `.rpi/policy.json:1-126`. Require matching evidence and analyzer success. Preserve 80% statements and 70% branches for `src/lib` at `vitest.config.mts:9-15`. A missing required check, invalidated build, unreviewed finding or cleanup failure blocks acceptance. Integrate reviewed work locally only under the repository procedure. Stop after each phase for acceptance unless Juan explicitly authorizes continuation.

**Database and local resources.** Read the [resource contract](../development/resource-lifecycle.md) and installed rules before allocation. Reserve one gate at a time. Inspect port ownership, workdir, daemon, evidence owner, receipt and consumers. Never clear another checkout's `.local/evidence/current/`. Use only the managed disposable `retrofit-gate` through `pnpm test:db`. Verify teardown, no inherited services stopped and evidence retained under the task owner. Keep forward SQL scoped. Use invoker functions with empty search path and qualified names. Preserve the existing definer-only Auth cleanup boundary for Phase 1. Update compatibility probes for the new storage features at `src/lib/accounts/supabase.ts:508-522` while preserving the bounded health check and anonymous availability at `src/lib/api/health.ts:18-38`. Do not issue production mutations to test readiness. Recheck grants and row access independently for anonymous, authenticated and service roles. Verify old records, concurrent versions and safe rollback before relying on new writers. No remote migration or provider operation.

**Manual and external boundaries.** Automate browser behavior, fault injection, fake providers, DNS and SQL races. Only physical device evidence needs real mobile hardware and native browsers. Check focus, reconnect and background restoration there before claiming real-device coverage. Record unavailable devices as gaps. No live model, hosted run, third-party site, paid operation, release, push or deployment is included.

## Handoff

Juan authorized a plan following the accepted audit. The lead owns the plan, integration record and review dispositions. The planning checkout was `/Users/juan/code/retrofit` on `develop` at `1b3170ba897d318d61ce6c44f2ac22f458600755`. Its only changes from audited `e741457743fe2e2675042609cf4cf1e35fa41a69` were the two audit documents. The local plan commit is identifiable by this file's introduction. No implementation candidate exists. The optional project overlays `.rpi/project/rpi-plan.md` and `.rpi/project/rpi-tool-design.md` were absent. No overrides applied.

The [audit checks](../research/2026-12-26-performance-and-outage-recovery.md#evidence-and-limits) belong to the previous application revision. Local Node 24.24.0, pnpm 12.15.0, Next.js 16.4.6, Chromium 159.0.8154.6 and PostgreSQL 17.12 were observed there. Use them as a comparison record only. Neither those results nor any release evidence verifies future code. This planning task started no services or database, allocated no runtime resources and changed no application files. The audit lead retains the earlier ignored evidence for baseline review under the [audit handoff](../research/2026-12-26-performance-and-outage-recovery.md#handoff).

**Prior IDs.** Preserve the dispositions at `docs/release/2026-12-15-v0.7.1-notes.md:19-29`. R-1 is a Phase 3 target pending proof. PE-M1, BE-L3, Owner's refused new read, R-2 through R-6 and R-8 retain their prior scope and severity. No new finding is accepted as a known release issue.

**Planning checks.** Local Graphify provided partial orientation. The production caller verifier and direct reads identified the four resolver consumers above. Two independent read-only reviews covered database session races and browser integration feasibility. Each had one reviewer, no owned files or services, local code and tests only, ending with source-backed counterexamples. The database review changed the retry authority and cutover checks in Phase 1. The browser review separated D3-send from first-party activation, confirmed a registration point for catalog results and traced both live form checks. The lead checked these decisions against the implementation.

**Adversarial review.** After the first draft one independent reviewer challenged the plan against local sources and tests, then checked the repairs. Both passes were read-only, with no edits, services, network or test runs. The reviewer stopped at ranked counterexamples. The lead verified the affected paths and chose the following dispositions. They are changes to the specification. Implementation proof is still required.

| Review ID | Decision and verification point |
| --- | --- |
| A1 | Accept. Phases 1 and 6 reject stale forms server-side. Check a delayed deletion response against the current session on return. |
| A2 | Accept. Phase 1 serializes billing, protects account writes after authorization and prevents host correction from recreating a list. Phase 4 retains the guard. |
| A3 | Accept. Phase 1 separates the pending profile from the expiring retry grant. Test an Auth failure across expiry. |
| A4 | Accept. Phase 2 rejects a known outage before another analysis, checks both free counters and distinguishes a lost acknowledgement from a missed refund. |
| A5 | Accept. Phase 4 compares the displayed host with the authorized source. Only the server chooses the host. |
| A6 | Accept. Phase 5 and evaluation V5 require a fresh page for a known same-URL snapshot change. A remount alone does not establish freshness. |

**Document checks.** The lead checked the 11 Markdown files for linked phases, matching headings, local links, source ranges, test selectors and whitespace. The first pass found a blank line at a citation boundary and inconsistent proof headings. Both were corrected. The search index includes first matches for compatibility review. A valid location alone does not establish runtime behavior.

**Next boundary.** Plan approval is required before `rpi-implement`. Start Phase 1 with the two-session regression. Append each accepted phase's owner, base, candidate, worktree, evidence location, automated and manual outcomes, review findings by ID, deviations, cleanup and remaining risks here or in its linked phase record. Recheck local edits and refs on resume. No publication authority follows from acceptance.
