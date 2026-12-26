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
