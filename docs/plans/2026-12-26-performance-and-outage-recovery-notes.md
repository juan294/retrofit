# Performance and outage recovery implementation

Juan authorized uninterrupted local implementation of all eight phases of [2026-12-26-performance-and-outage-recovery.md](2026-12-26-performance-and-outage-recovery.md), integration into `develop` and removal of the task worktree. This work has no publication, hosted migration or external provider scope. The optional `.rpi/project/rpi-implement.md` was absent. No overrides applied.

The lead owns integration in `/Users/juan/code/retrofit-recovery-7704d1c` on `impl/performance-recovery-7704d1c` from `7704d1ca1d147a28ba7160799a90e47d5d2e8d75`. Each source tree below identifies the reviewed files before the handoff update. The commit that adds each entry includes the handoff. The local gate and analyzer must pass on that exact commit or its recorded repair before proceeding. Check the commit in the corresponding gate archive. Checkmarks track implementation.

Private evidence lives in the primary checkout under `.local/evidence/implementation-7704d1c/` by phase. The lead retains the original failures, commands, reviews, mutation and restored test output, dispatch records and gate archives through review. Disposable Supabase runs use only the managed `retrofit-gate` on desktop-linux, ports 54730 to 54739. Test suites own listeners on 3010 to 3015. Verify the receipt, containers, network, volume and listeners after each run. Remove task builds and cloned dependencies with the worktree. Keep shared services and previous evidence intact.

Each assignment has one owner. Contributors may read and edit only their allocated change set and return regression tests and findings. Reviewers read the actual diff and sources and return a verdict. Neither role starts services or publishes. The lead coordinates repairs, checks the combined source, runs the sequential gate and archives the exact assignments and evidence in each phase's `dispatch.json`.

## Deviations

- Phase 1 uses the existing profile timestamp for recovery and a partial KV owner index for session and recovery rows only. In the 10,000 unrelated row workload, one outer deletion statement with one live session plus an unlisted token went from 1,516 buffer hits to 1,315. Ten plus one went from 1,738 to 1,324. All sampled reads were cache hits. See `p1/db2.log` and `p1/db3.log`. These counts include the transaction. They do not measure each internal statement or establish a latency improvement. See `supabase/migrations/20261226100000_account_session.sql:3-4`.

## Decisions carried forward

Keep the previous dispositions and severities at `docs/release/2026-12-15-v0.7.1-notes.md:19-29`. R-1 awaits Phase 3 evidence. D3-send stays open against the unchanged runtime. No new issue has release acceptance. The revised recovery and cookie copy requires Juan's approval before publication under `src/lib/site/legal-texts.ts:1-6`. Drain old writers before enabling the migration. Never roll back to readers that grant ordinary access to pending deletions. Physical phones and production providers are outside the local evidence.

## Phase 1

- [x] D1 and deletion in D4, R5, A1 to A3. Reviewed tree `fb841285ff1b957e9e629f800d2d8261ab7edfea` from the implementation base.

`p1_database` prepared the transaction and race tests. `p1_forms` prepared the account forms, recovery wording, cookie return and browser flows. The lead integrated the adapters, checkout and cancellation, protected writes, fixtures and final repairs. Under the profile lock, ordinary grants end with account data. A pending owner must present the matching cookie or a fresh verified link to finish. The session, lease and customer are checked again before commit. Unknown results require a readback. See `src/lib/accounts/delete.ts:26-87` and `supabase/migrations/20261226100000_account_session.sql:139-209`.

The first failing POST left an unlisted session live in `p1/red.log`. Follow-up failures covered late provider returns, partial Auth deletion, malformed results, cross-account confirmation and paused writers. `review1` required lease checks, missed-event reconciliation, distinct confirmation for Finish, correct eviction and replacement, fixture timing, browser and access proof, and a current test inventory. The last counterexample in `p1/cap-red.log` evicted a valid session because an unreadable grant counted against the limit. The repair at `supabase/migrations/20261226100000_account_session.sql:189-192` passed `tests/db/session.db.test.ts:193-200`. The reviewer approved the repaired tree. Simplification reused the checkout lease and deletion order, removed obsolete cleanup and kept the normal read to one RPC.

The targeted runs passed 657 unit and 137 database tests. The earlier browser run passed 16 account and billing cases. An earlier database reset timed out. The managed runner verified removal and subsequent runs passed. `p1/mutation-final.log` shows an incorrect cookie clear failed the switched-account check at `tests/accounts/receipt.test.ts:58` and the restored source passed all three tests. Dispatch validation passed. Next run the complete local gate on this commit before Phase 2.

Phase 1 passed all 15 local checks at `7bdbfd84244829b911160be9ce9d63076a4178a3`. The analyzer accepted 2620 unit, 137 database, 3 performance and 236 Chromium tests. Coverage was 93.52% statements and 87.73% branches. The lead verified disposal and archived the reports under `p1/gate-7bdbfd8/`.

## Phase 2

- [x] D2 and D6 for homepage reads, R1, the outage part of R3 and A4. Reviewed tree `345bac1148d79379b48b03e313122e2beab1d5fb` from `7bdbfd8`.

The original seven-origin handler returned 13 for a 503. It also issued another ID during the known wait. See `p2/red.log`. `p2_fetch` stopped after headers on a failed home and used one robots record for permission and pacing. The lead used the existing versioned origin alias and failed job to hold the wait. `p2_ui` bound the deadline to the submitted origin and updated the recovery text and browser tests for both callers. The lead checked private copies at the common reader before any new save, publish or installation. An error on another page or an absent home record leaves a legacy copy usable.

In `tests/api/homepage.test.ts:11-54`, the nine-second repeat made zero further site reads. Two explicit retries at ten seconds made one new home request and both returned 62. The menu failure still scored 56. The clean bakery at `tests/fetch/crawl.test.ts:80-94` used eight robots reads instead of 16 with all nine GETs and eight 1,250 ms gaps intact. The saved report, public score, files and badge survived a failed owner refresh at `e2e/publish.spec.ts:25-67`. At `tests/billing/free-limit.test.ts:92-121` a lost acknowledgement preserved one original use in each counter. A decrement that never committed left two uses and a log. The code never guesses by decrementing again.

The first browser proof matched the Next.js announcer as a second alert. The corrected test locates the actual recovery message. The isolated mutation applied the home check to every page. Both joined and direct preservation cases failed and passed after restoration. The simplification pass shared address normalization, the deadline timer and the existing provisional refund. No additional cache or scheduler.

### Review and deviations

`review2` found incomplete or contradictory success and running replies, late cancellation, missing clock checks, misleading legacy 503 advice and ambiguous instructions after a rejected key. The lead reproduced the failures in `p2/review-red.log`, `review-red2.log`, `clock-red.log` and `count-red.log`. The repaired action checks the 16 rows, summary fields, count consistency, minimum coverage and running header, and discards late results. Shared fixtures include the old shop report. A legacy outage has no recorded retry header. `src/lib/crawl/jobs.ts:129-139` uses the 120 second fallback from the original ready time. It never extends on a read. Sign-in and anonymous access remain separate caller decisions. The public guide text for 502 changed in `docs/research/score-tool-contract.md:183`. No new actions or runtime edits.

The reviewer approved the repaired source tree and dispatch validation passed. The lead verified 767 targeted tests, typecheck, lint and the isolated preservation failure in `p2/mutation3.log`. Seven browser scenarios passed before the final consistency check. The complete gate must verify the combined commit before Phase 3.

Phase 2 passed all 15 local checks at `22383891c3e4eb010102204f82feab57ffcf81ff`. The analyzer accepted 2662 unit, 137 database, 3 performance and 243 Chromium tests. Coverage was 93.57% statements and 87.92% branches. The lead verified disposal and archived the reports under `p2/gate-2238389/`.

## Phase 3

- [x] D2 and R2, including R-1 for the private report. Reviewed tree `868927b1cf9690c788ad20dd33ece44aebcab5f5` from `2238389`.

The baseline returned progress without scripts and stopped on a parsed 503. See `p3/red.log`, `p3-watch-red.log` and `p3/count-red.log`. The lead shared the result formatter and copy check between the page and status reader. The page still checks ownership first. It sends a limited set of report fields, with no snapshot. An unreadable expiry now fails the read. The status route still drives pending work. `p3_watch` added a single cancellable read, a bounded wait and same-ID Resume. `p3_browser` covered the first response, account and visitor access, interruptions, sign-in, free use and hydration in two time zones.

The simplification pass kept the existing start controller, retry deadline, report, score table and failure texts. The isolated change that let copied results bypass expiry produced ready instead of expired at `tests/analysis/result.test.ts:28-30`. Restoration passed. On the final source, 600 focused unit tests, 104 browser cases, typecheck, lint and build passed. The saturated queue proof at `tests/perf/analyze-load.test.ts:124-151` passed alongside the 20-viewer load test. Its first run recorded 18.3 ms p95, at most two reads and three foreground operations. The large synthetic copy was 285,549 bytes. After one warmup, 30 synchronous copy and bundle eligibility checks had a median of 0.172 ms and p95 of 0.636 ms. This excludes storage and page rendering. See `p3/timingFinal.log`.

### Review and deviations

`review3` blocked a fourth automatic start across report IDs, an early start despite a longer server wait, malformed timestamps, contradictory transitions, an unavailable Retry after a timed limit and an invalid expiry check. The lead reproduced all four POSTs at `e2e/analyze.spec.ts:260-281`. Only the latest successful start in this tab can use the action's remaining allowance. A new explicit action gets its own three attempts. A later review caught immediate Retry for an untimed daily limit. The repair at `src/components/analysis/AnalysisView.tsx:162-174` requires a valid time for a limit. The reviewer approved the updated tree. The first legacy fixture import lacked the JSON attribute. The repaired browser run passed. All attempts are retained under `p3/`.

The 30-second disconnection uses real Chromium offline mode with a controlled browser clock. The large v1 browser refusal is injected. The matching server eligibility test uses the real formatter. A cold browser without a connection still needs the network to reopen the URL. Compare the exact build with `p3/baseline.ndjson` after the gate and before Phase 4.

Phase 3 passed all 15 local checks at `e61ba062bf587bc921e884e63494e8b9f4311efd`. The analyzer accepted 2687 unit, 137 database, 3 performance and 254 Chromium tests. Coverage was 93.59% statements and 87.94% branches. The lead verified disposal and archived the reports under `p3/gate-e61ba06/`. Its status p95 was 49.1 ms for 260 requests.

### Matched return visits

Both production builds used the same archived script, 390 × 844 Chromium 159, 300 ms latency, 125,000 bytes/s down and 62,500 up. Each row has 30 independent contexts after one warmup, with one earlier visit per primed context. Values are median / nearest-rank p95 in ms. All 120 visits returned 62 and the fixture answer. Neither build repeated a start.

| Build and cache | Visible score | Usable input | Scroll to input | Answer from navigation | Median transferred bytes | Status reads |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `2238389` cold | 3559 / 3602 | 10055 / 10135 | 6500 / 6594 | 11958 / 12042 | 445853 | 2 |
| `e61ba06` cold | 349 / 1144 | 9712 / 9744 | 9347 / 9399 | 11611 / 11649 | 451902 | 0 |
| `2238389` primed | 1007 / 1024 | 7171 / 7205 | 6167 / 6201 | 9073 / 9105 | 35960 | 2 |
| `e61ba06` primed | 337 / 353 | 6704 / 6772 | 6366 / 6429 | 8604 / 8669 | 37924 | 0 |

Cold score median improved 10.2× and primed 3.0×. The median first byte stayed at 301 and 300 ms. Median HTML grew from 4,383 to 8,399 bytes. Earlier scrolling increased the wait from intent to input. Phase 5 must address that separately. The three slower-CPU repeats per condition also completed with zero candidate status requests. See `p3/summary-baseline-candidate.json` and both raw NDJSON files. These measurements cover the local synthetic report only.

## Phase 4

- [x] D2 and R6 for unopened private results. Reviewed tree `5671fd9e74c78fa88d45f74127985579c02d62a3` from `e61ba06`.

Two owners started 137 ms apart. Only the first opened the result. The original build lost the second result on day six and the first database check found no pending demand. See `p4/red.log` and `p4/dbRed.log`. The repaired path stores a single expiration per job and retains one outcome only when needed. The public alias and shared cache stay independent. The public score handler recrawled the site and a new visitor received the new read. Both existing owners kept 62 and the original timestamp. Their deadlines remained 137 ms apart. The wrong browser still received 404.

The lead owns the worker, memory Store, registration, recovery and browser fixtures. `p4_db` added the migration, checks and adapter. The local database run passed 151 tests. The plan with 10,000 unrelated KV rows used one lookup for a live job and two on a public miss. Counts were four and eight buffer hits with no physical reads. For one shared job with 1, 10 and 50 pending analyses, the completion wrote one companion, no waiting analysis and one 69-byte test snapshot. See `p4/db1.log`. The memory tests at `tests/analysis/retention.test.ts:122-153` use the 285,549-byte payload on both shared and distinct jobs. They verify the retained payload count and absence of account and visitor fields.

`p4_claims` covered first reads for save, installation, preview, publication and host selection. All six initial cases failed. A stale selection issued a token for the typed host. Now the server resolves the owned source, rejects a mismatch before charging a change and offers a fresh choice. An expired analysis no longer masks a saved source. A test of the hourly limit previously landed at the analysis expiry. It now tests the last millisecond before reset and the reset itself, with an independent expiry case. The first targeted Chromium run passed 41 cases. Uncached fixtures keep pending-state tests meaningful now that an existing completed job is copied at registration.

### Review and deviations

Sign-in won the race to upgrade an old record at `tests/analysis/retention.test.ts:76-87`. Registration now retries once against the actual winner. `review4` identified a lost account on an intermediate joined write, a second terminal mutation when reconciliation failed, an expiry crossed during host correction and a missing public-score proof. The first three failed at `tests/analysis/retention.test.ts:155-207` before repair. The final resolver skips intermediate writes for one-shot readers. Status still takes one hop. A commit error cannot become a crawl failure. Clock checks after waiting preserve expiry. The simplification pass reused the existing version, worker lease and cleanup mechanism. No recipient lists, new tables or periodic tasks.

The browser fixture shifts application time only. For the independent expiry proof the service used 2 seconds of cache, 61 seconds of stale allowance and 3 seconds of queue allowance. Chromium waited 68 real seconds after completion, moved the application clock to day six and read the private report, with no second crawl. Compare `p4/day6Final.log` with `p4/day6-final-harness/`. The clock and lifetime overrides are local to the proof.

**Cutover.** Before enabling registration, install `supabase/migrations/20261226110000_private_results.sql:1-203` and compatible readers, quiesce admissions and drain old dispatchers and workers. A health probe cannot fence an older worker that writes the job alone. On rollback retain compatible reads and completion through the last registered expiry. Old unopened results whose job has already expired cannot be reconstructed. No hosted change was made.

The reviewer approved the repaired tree. The final targeted run passed 941 unit cases, typecheck, lint, build and the real expiry run. Disabling companion reads in an isolated copy returned a failed report on day six. The same test passed on restoration. The next step is the exact gate before Phase 5.

### Phase 4 gate repair

The first gate at `1ccc633` failed the free-use suite and its coverage rerun, then two browser cases. The analyzer rejected that evidence. The failed write still targeted the former generic Store methods. The repair at `tests/billing/free-limit.test.ts:182-218` exercises both a rejected registration and a lost reply after commit. The latter uses exactly one of five starts. A cached report also bypassed the injected v1 answer and the bakery recording's progress screen. The legacy case now has its own origin. The bakery test starts after the cache interval and preserves the subsequent one-hour owner refresh. No production code changed. The 965 focused unit cases, four selected browser cases, typecheck, lint and restored mutation passed. `review4` approved the combined tree `d48dccfdffcf737eab290e3c804e5ed748f38f56`. Keep the initial failure and run the complete gate again.

### Phase 4 second gate repair

The second run at `fe8f118` passed the 2,717 unit cases. A late list writer could win the same profile lock the test assumed deletion held. The privacy suite also lost a browser context before its final test ran. A separate disposable run exposed a one-millisecond host clock assumption. The gate and both first failures remain under `p4/gate2-fe8f118/` and `p4/dbFix.log`.

The lead ordered the writers both ways in `tests/db/session.db.test.ts:101-166`, used the database clock at `tests/db/private-results.db.test.ts:186-189` and awaited explicit context shutdown in `e2e/privacy.spec.ts:52-66`. The cause of the setup failure is unconfirmed. The original privacy tests passed nine repeats across three cases, then the revised cases passed 12 of 12. All 152 database tests, 965 focused unit cases, typecheck, lint and restored mutation passed. The day-six result still failed with the companion lookup disabled. `review4` approved tree `6eb826a5be4f217c06c722cc62c36542ceb4095c`. Production files remain unchanged since the initial Phase 4 commit. Rerun the complete gate before chat work.

Phase 4 passed all 15 local checks at `ba322fdea17cc0b6b61bd4538bd108a036352442`. The analyzer accepted 2717 unit, 152 database, 3 performance and 256 Chromium tests. Coverage was 93.52% statements and 87.6% branches. The lead verified disposal and archived the reports under `p4/gate3-ba322fd/`.

## Phase 5

- [x] Recover chat without redoing the score. Return whole catalog records or explain the refusal. Keep D3-send open.

Base `ba322fdea17cc0b6b61bd4538bd108a036352442`. The lead owns startup, publication changes, proxy text and integration. `p5_catalog` owns the catalog and its fixtures. `p5_browser` prepared the browser faults and the isolated send probe. The lead ran the tests. `review5` approved tree `0cb22a108c384beebfc54ed2818bdaf9c8432b6d` after two rounds of repairs.

**Reproduction and repair.** The original run missed the recovery buttons, returned an unknown receipt and produced a 79,971-byte tool message. Five malformed fixtures also failed early. The corrected fixtures against the original production sources are in `p5/redCatalogFixed.log`. The first repair let a session expire during a later retry, left a retained catalog action live and missed a null collection. The 115-minute retry also needed a cookie valid through the next renewal. See `p5/r1Red.log` and `p5/r2Red.log`. Session and model requests now overlap only for same-origin free access. Each has ten seconds through body read. A failed renewal keeps the conversation. Retry reuses only current setup at `src/components/preview/useFreeSession.ts:39-110`.

The hosted widget now invalidates its catalog entry on retirement and drops a boot that exceeds 30 seconds. A failed inventory can retry. A cached import or content failure requires a full reload. On a new boot at the same public address the manifest carries the refresh date at `src/lib/publish/files.ts:77`. A known change requires a fresh document before choosing an item at `src/components/preview/Preview.tsx:29-41,140-191`. No polling for remote changes. Chromium read a real framed catalog and looked up its first ID at `e2e/publish.spec.ts:257-305`.

**Measured decision.** Remove the home visibility delay. With the panel 2,939 pixels below the top, it prevented all runtime reads and free starts before intent, but delayed input. After a five-second pause the cold intent p95 rose from 2,508 to 3,969 ms. The primed p95 rose from 29 to 3,644 ms. First answer p95 rose from 9,284 to 10,729 ms cold and from 6,785 to 10,414 ms primed. Each condition had 30 successful visits. The local trial was `2cfeb22a512c94fb4aa78f8f364a44b97ec66695`. The archived diff and samples are in `p5/lazy.diff` and `p5/lazy.ndjson`. Keep the home panel eager.

**Limits.** The tool budget at `public/site-assets/catalog.js:1-17,54-70` reserves 200 worst-case escaped characters for each ID. The provider call ID is unavailable to the registry and has no corresponding maximum. The real runner with a simulated 5,000-character ID exceeds the 32 KiB estimate. The full 98,304-byte proxy cap still applies. Two ordinary tool results fit. The longer history gets the narrower-question refusal without replay at `tests/agent/catalog.test.ts:150-189`. No live model evaluation. When the lead forced false truncation in the isolated copy, ten assertions failed and all ten passed on restoration.

**D3-send remains open.** With an 800 ms lookup, double Enter, rapid clicks and mixed input each yielded two bubbles and two attempted completions. A subsequent deliberate turn and steering worked. See `p5/sendProbe.log` and `p5/send-probe/`. A fix needs the preflight boundary in the upstream runtime. Pin `05165377aca457381bd41b5c05e7a26cd23e6d74` remains unchanged. This first-party phase gives no release acceptance for the defect.

The 59 focused browser cases passed before the final expiry correction. The revised 21 startup and free-path cases passed with all 707 focused unit tests, typecheck, lint and build. Run the exact gate and compare the retained version against the same mobile workload before Phase 6.

### Phase 5 gate repair

The first gate at `35726eb` passed 270 browser cases and failed the alert text at `e2e/field-inspection.spec.ts:280`. The recovery button added two words. Extending the exact text check and checking the phone target revealed a 32.09-pixel button against a 44-pixel minimum. The lead used the shared button for both recovery actions at `src/components/preview/AgentPanel.tsx:59` and `src/components/preview/Preview.tsx:282-284`. Keep the original trace and `p5/phoneRed.log`. All 22 focused browser cases, 707 unit cases, restored mutation, typecheck, lint and build passed. `review5` approved tree `15fc55e9b3d77144e8762edeb723ce974f325fd4`. Rerun the full gate before timing.

Phase 5 passed all 15 local checks at `b99df22e3999ddf822d2b53e1bdf28b8dda31bfe`. The analyzer accepted 2753 unit, 152 database, 3 performance and 271 Chromium tests. Coverage was 93.52% statements and 87.61% branches. The lead verified disposal and archived the reports under `p5/gate2-b99df22/`.

**Matched timing.** Compared `ba322fd` and `b99df22` under the Phase 3 profile. Both completed all 180 main visits and 18 additional 4× CPU visits per build. Each row gives median and p95 in milliseconds from navigation, across 30 visits per condition. See `p5/summary-baseline-candidate.json` with transfer sizes, counts and raw samples beside it. Home intent was immediate scroll to the panel, or after five seconds with it well below the fold. No CPU slowdown on these rows.

| Condition | Usable input before | Usable input after | First answer before | First answer after |
| --- | ---: | ---: | ---: | ---: |
| Report, cold | 9,574 / 9,587 | 9,006 / 9,039 | 11,473 / 11,558 | 10,902 / 10,934 |
| Report, primed | 6,558 / 6,756 | 6,001 / 6,035 | 8,458 / 8,665 | 7,897 / 7,931 |
| Home, immediate, cold | 7,859 / 7,898 | 6,839 / 6,873 | 9,260 / 9,308 | 8,236 / 8,265 |
| Home, immediate, primed | 4,989 / 5,054 | 3,991 / 4,020 | 6,389 / 6,453 | 5,387 / 5,412 |
| Home, delayed, cold | 7,840 / 7,888 | 6,891 / 6,941 | 9,236 / 9,284 | 8,288 / 8,335 |
| Home, delayed, primed | 5,368 / 5,388 | 5,368 / 5,387 | 6,763 / 6,785 | 6,761 / 6,784 |

Keep the overlap. Report input after intent improved from 8,444 / 9,245 to 7,875 / 7,908 ms cold and 6,223 / 6,408 to 5,665 / 5,698 ms primed. Median cold transfer increased by 3,154 bytes. There were zero analysis status requests. The cold score changed from 1,130 / 1,133 to 1,131 / 1,135 ms. The isolated repeat on two fresh builds, ending at the score before any free or runtime request, gave 1,468 / 1,489 and 1,465 / 1,490 ms respectively (`p5/summary-scoreBase-scoreCurrent.json`). The 1 to 3 ms changes are inconclusive. The primed score was 334 / 383 then 333 / 337 ms. No claim of faster scoring from Phase 5.

## Phase 6

- [x] Keep input after lost answers, check the account before action and recover with no automatic duplicate delivery.

Base `b99df22e3999ddf822d2b53e1bdf28b8dda31bfe`. The lead owns the browser, session rendering, report check and integration. `p6_identity` owns the endpoint checks and first switch cases. `p6_boundaries` owns checkout waits and installed forms. The lead ran the tests and repaired the browser fixtures.

**First failures.** A truncated signup erased the email and consent. The original form tests also accepted malformed IDs and lost track of delivery. Two tabs could create a key (201) and open checkout (200) under a different account. See `p6/red.log`, `p6/redUI.log`, `p6/checkoutRed.log`, `p6/identityRed.log` and `p6/switchRed.log`. Installed form failures looked like changes to the site. Late acquisitions and hanging releases failed the time budget. See `p6/boundaryRed.log` and `p6/boundaryUiRed.log`. The two-client database test already passed on the old behavior and remains a preservation case.

**Recovery.** Each form checks its own status and receipt. Abort and parsing share the deadline at `src/components/post.ts:34-54`. Each analysis start has 45 seconds in total, including counting waits at `src/components/analysis/request.ts:61-107`. An interrupted start can still leave an inaccessible report. The account session on the page must match before a write at `src/lib/api/account-post.ts:23-30`. A changed session replaces local secrets at `src/components/AccountForms.tsx:7-12`. An uncertain save gets one authorized read by host and read time at `src/lib/api/saved-reports.ts:12-39`. The account page refreshes on uncertain claim, key or publication answers. Only the owner can request a new token or select a key to revoke. Native form navigation and fresh ZIP downloads stay explicit. A closed window or lost response still requires checking with the destination.

**Checkout.** A continuously held lease took 9 acquisition requests instead of 51 with zero RPC latency. The final probe reserves the latest measured round trip within five seconds. With nonzero latency an attempt started at five seconds cannot finish within the budget. The 13 unlock times at 0, 40, 180 and 650 ms constant latency matched the old refusal counts at `tests/billing/checkout-lease.test.ts:129-159`. This does not predict variable provider latency. A late token can release only its own lease. A lost release cannot replace the original result. Two Supabase clients and a fixture payment left one payable session at `tests/db/checkout.db.test.ts:15-51`.

### Review and deviations

The first build caught a return type in late release. Static render tests needed the existing router stub. A preservation test caught a timed home-page refusal being presented as uncertain. The first longer warning also put Cancel outside the small popup. Shorter wording restored both buttons. A request aborted during account replacement was already closed to Playwright. Delay the parsed answer in the browser to exercise delivery after unmount at `e2e/account-switch.spec.ts:56-103`. See `p6/preserveRed.log`, `p6/browser3.log` and `p6/browser4.log`.

**Independent review.** Reproduced all five findings on tree `980b917` in `p6/reviewRed.log` and `p6/reviewUiRed.log`. R6.1 compares active key IDs before and after the write. R6.2 keeps the 45-second deadline across report navigation at `src/components/analysis/start-controller.ts:55-85`. R6.3 asks the visitor to check mail and confirms list membership only. R6.4 leaves a probe after a slow first rejection. R6.5 adds an explicit link when the reconciliation read also fails at `src/app/account/page.tsx:80`. Reproduced the two remaining issues on `63c027c` in `p6/mixedRed.log` and `p6/keysRed.log`. During the refresh no revoke can clear the lock. After the refresh, only an affected ID can clear it. A known key stays available even if another tab creates it at the same time. See `src/components/billing/ApiKeysSection.tsx:29-86,119-124`. The final probe accounts for a change from 40 to 80 ms. The mixed cases at `tests/billing/checkout-lease.test.ts:162-192` cover specific changes, with no promise for all network schedules.

The last review caught an early busy response after a 2,600 ms first rejection. Four late unlocks reproduced it in `p6/slowRed.log`. One repair missed a steady 650 ms trip in `p6/green4.log`. A stall longer than the widest gap now leaves the next probe intact at `src/lib/billing/checkout.ts:67-98`. `review6` approved the revised tree `53b355c5dd568c54934dcf59ae46da5ba6808679`.

**Simplification and proof.** Reuse the same session binding, ID checks and report input on both sides. Keep the two separate installed checks. Share transport and avoid new state stores. Successful saves make no extra read. The focused run passed 1,288 unit cases, typecheck and lint. The 30 Chromium cases passed before the final timing change. The two-client database test also passed before the last adjustment. Removing the session comparison on a private copy broke six cases at `tests/api/account-session.test.ts:19`. All seven passed after restoration. See `p6/green5.log`, `p6/browser6.log`, `p6/db4.log`, `p6/mutation.log` and `p6/dispatch.json`. Require the clean gate on the commit before Phase 7.

### Phase 6 gate repair

The gate at `9432269` passed 290 Chromium cases. One expected the old definitive save failure. The analyzer also detected two changed unit test names. The lead retained the trace in `p6/gate-9432269/` and verified the uncertainty message, link and layout at `e2e/phone-width.spec.ts:65-74`. Vitest truncated a variable title in the actual JSON report. Use literal names and share the assertions at `tests/agent/write-window.test.ts:196-214`. Rename the fixture helper that lint treated as a hook. The two exact titles now match the required inventory. No gate or inventory edits. Both phone cases passed, as did 1,288 focused unit cases, lint, typecheck and the restored mutation. See `p6/requiredRed.log`, `p6/requiredFinal.log`, `p6/phoneGreen.log`, `p6/lint9.log`, `p6/lint10.log` and `p6/green8.log`. `review6` approved the revised test tree `49a767fffae988354f3b141cc719da28ef94f1e4`. Rerun the clean gate on this repair.

Phase 6 passed all 15 local checks at `b1ad3b549cc7e98f943af914268df71d590ebe24`. The analyzer accepted 2820 unit, 153 database, 3 performance and 291 Chromium tests. Coverage was 93.53% statements and 87.64% branches. The lead verified disposal and archived the reports under `p6/gate2-b1ad3b5/`.

## Phase 7

- [x] D5, D6, R3 and R6 for distinct limits, confirmed queue entries and score waiting.

The lead integrated from `b1ad3b549cc7e98f943af914268df71d590ebe24` in the same worktree. `p7_sql` owned SQL and the independent-client tests. `p7_score` owned the public deadline and polling cases. The lead owned admission, Store methods, the worker, integration repairs, verification and evidence. See `p7/dispatch.json`.

**Initial failures.** The previous increment could commit and lose its answer. A repeat at 10,001 ms then failed at limit one. A failed queue insert left a visible alias. A dropped claim lost the queue entry. All six regressions failed at the base. Missing functions and an unverified readiness check also failed. See `p7/red.log`, `p7/dbRed.log`, `p7/healthRed.log` and `p7/scoreRed.log`.

**Decision.** Commit the approved marker with the counter. Keep denied increments. Resolve ownership outside the transaction and compare the old alias inside. Publish the job, original queue age and alias with its daily count. Check the original ID and current alias after an interrupted reply. Never issue a second admission from the error handler. See `src/lib/analysis/capacity.ts:24-66`, `src/lib/fetch/limits.ts:103-132` and `supabase/migrations/20261226120000_crawl_admission.sql:7-119`.

A crawl reservation retains the original row. Only a live, matching slot can exchange it for a crawling job with a lease. A lost start reply requires a read of both owners and the job version. A late claim cannot start work. A lost claim needs another normal dispatch after expiry and before the original queue deadline. No background wakeup is guaranteed. Preserve the generic queue. See `src/lib/crawl/worker.ts:34-54` and `tests/db/admission.db.test.ts:227-453`. Deploy the forward migration and compatible readers first. Drain old creators and dispatchers before activation. Do not mix consuming dispatchers with stamped rows on rollback. Let unproven old work expire.

| Full queue, eight slots held | Job reads | Total Store operations through settlement | Elapsed | Response |
| --- | ---: | ---: | ---: | --- |
| Base, zero call time | 101 | 113 | 25 s | 202, retry in 20 s |
| Candidate, zero call time | 16 | 21 | 25 s | 202, retry in 20 s |
| Candidate, 80 ms job reads | 16 | 21 | 25 s | 202, retry in 20 s |

These are single deterministic traces per condition. They show 6.31× fewer job reads and 5.38× fewer operations for the zero-cost comparison. There is no reduction in that caller's wait. Active reads stay 250 ms apart. A queued transition can add 1.75 s to first detection. The four active and near-deadline fixtures returned 200 at 500, 1,250, 1,999 and 1,000 ms. Joins at zero and 40 ms per read returned the expected score or refusal at 250 and 330 ms. See `tests/api/score-wait.test.ts:68-164`.

### Review and deviations

The new admission point invalidated two fault injectors. Move them to that transaction, preserving free-place recovery. Retain the old pending marker fixtures, including an exhausted day. One-millisecond tests now use a controlled clock. The initial type check required a polling result type. A further repeat with a stalled dispatch returned 503 despite confirmed queue state. Keep the last proven state on timeout. A ready repeat now uses its one confirmed read. See `p7/unit1.log`, `p7/type1.log`, `p7/repeatRed.log` and `src/lib/api/score.ts:217-272`.

**R7.1 to R7.5.** The independent reviewer blocked `caa9194`. Eight handler and timing tests failed in `p7/reviewRed.log`. Two RPC calls and the role test lacked the absolute deadline argument. A competing transaction showed that a full queue locked a job without a free slot in `p7/dbReviewRed.log`.

| Finding | Disposition |
| --- | --- |
| R7.1. A dropped second claim hid an existing private ID and refunded both free counters. | Keep the confirmed ID and charges. Observe dispatch failure in the background. Continue public polling at `src/lib/analysis/run.ts:103-112` and `src/lib/api/score.ts:226-242`. |
| R7.2. Delivery after 600 ms could start another 500 ms budget. | Carry the absolute cutoff through memory and SQL. Check the bucket again after lock waits. See `tests/db/admission.db.test.ts:139-156`. |
| R7.3. The first heartbeat could fall after a short lease expired. | Renew both tokens before contact on a delayed reply with too little time left. Test both direct and recovered answers in `tests/analysis/admission.test.ts:209-236`. |
| R7.4. A claim could lock the job before the slot. | Lock queue, slot, job and job lease in order. Skip locked prior reservations. Roll back provisional slots on skips at `supabase/migrations/20261226120000_crawl_admission.sql:123-203`. The order of job then job lease matches the terminal writer. |
| R7.5. Authorization could restart the invocation budget. | Measure before the owner lookup. Only dispatch on success at `src/lib/api/status.ts:49-61`. |

On `6f60b4b`, a single wall-clock run on each build with eight held slots gave 101 reads and 113 operations in 25,004 ms at the base, then 16 reads and 21 operations in 25,002 ms. Both returned 202 with a 20-second wait. See `p7/real2.log`. These local handler measurements include timer overhead. A zero-cost queued repeat also fits 16 reads, with 20 total operations and no new admission.

**R7.6 and R7.7.** Review of that repair found a clock mismatch in the memory fixture and a late active check. Both failed in `p7/offsetRed.log`. Share the fixture server clock with its Store at `src/lib/server/runtime.ts:117`. Keep the initial active check after dispatch. The 500 ms repeat with 200 ms dispatch and 80 ms reads finds the score at 360 ms in `tests/api/score-wait.test.ts:323-346`.

**Simplification and verification.** The worker takes only a confirmed reservation. Remove the split writer, the redundant ready read and the duplicate start path. Reuse the existing queue, job lease, clock, terminal writer and public response mapper. No new scheduler. `review7` approved source tree `b55f4c1a70bfa27b6448e513f68d040c5c3e7f5f`. The repaired SQL passed 171 database tests. The last fixture change passed typecheck, lint, 956 focused tests, the build and four offset browser tests. The earlier score and bridge run passed eight. Omitting the counted marker on a private copy changed an admitted repeat into a refusal. Restoring it passed. See `p7/db3.log`, `p7/green3.log`, `p7/browser3.log`, `p7/offsetBrowser.log`, `p7/mutation.log` and `p7/dispatch.json`. Require the clean gate on the commit before Phase 8.
