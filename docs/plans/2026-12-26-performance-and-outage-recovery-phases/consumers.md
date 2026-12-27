# Consumer sweep evidence

[Plan and decisions](../2026-12-26-performance-and-outage-recovery.md#consumer-sweep) · 26 December 2026 · `1b3170ba897d318d61ce6c44f2ac22f458600755`

These searches locate direct references and compatibility checks. Each section gives the expression and the first matching line per tracked file. An import, comment, test or string match is a lead. The phase documents identify the actual code to change and the independent checks. Repeated paths belong to every indicated coverage boundary. Rerun after changing types or moving code. Keep the unchanged legacy fixtures and their original assertions alongside fixes.

## Reproduction

Run at the repository root with each expression below as `term`. Retain the first match per file with a TypeScript, JavaScript, SQL, HOCON, HTML or CSS extension, including module and JSX variants. Use the second command only for the final browser and script search. The source verifier on the private resolver also ran separately.

```sh
git -C /Users/juan/code/retrofit grep -nI -E "$term" -- src tests e2e e2e-prod public tools agent peers supabase demo-sites '*.ts' '*.mts' '*.mjs' ':(exclude)public/runtime/**' ':(exclude)tools/agentic-web/**' ':(exclude)**/*.json' ':(exclude)**/*.snap' ':(exclude)**/*.lock'
git -C /Users/juan/code/retrofit grep -nI -E "$term" -- e2e e2e-prod tools peers tests/helpers ':(exclude)tools/agentic-web/**'
bash /Users/juan/code/archy/scripts/graphify-ctl.sh callers --project-path /Users/juan/code/retrofit --file src/lib/analysis/record.ts --symbol readAnalysisView --scope production
```

**Interpretation.** Use tests, fixtures, demo peers and local browser helpers as compatibility consumers. Test real behavior through their entry points. Historical migrations document earlier storage and grants. Add forward migrations only. Vendored assets are immutable. Production probes and release, recovery, vendor and infrastructure scripts are read-only compatibility checks. Do not execute hosted checks, change publication evidence or edit scripts to accommodate a failed assertion. Unrelated matches in text and generic type uses require no feature change. The final two sweeps show additional files only, to avoid duplicating the eight lists.

## 1. Account deletion and session access

[Phase 1](phase-1.md) · 44 matched files

```text
createAccountSession|readAccountByToken|readAccount\(|endAccountSession|endLastAccountSession|beginAccountDeletion|abandonAccountDeletion|deleteAccountData|delete_account_data|deleteAccount\(|handleAccountDelete|ensureProfile|account-session:|account-sessions:|account-deleting:|account=deleted|delete=failed|/api/account/delete
```

**Application**

`src/app/account/page.tsx:23`, `src/app/account/reports/[id]/page.tsx:9`, `src/app/api/account/delete/route.ts:1`, `src/app/sign-in/page.tsx:13`, `src/lib/accounts/data.ts:293`, `src/lib/accounts/delete.ts:5`, `src/lib/accounts/memory.ts:232`, `src/lib/accounts/session.ts:53`, `src/lib/accounts/supabase.ts:286`, `src/lib/analysis/owner.ts:1`, `src/lib/api/account-delete.ts:15`, `src/lib/api/account-post.ts:42`, `src/lib/api/analyze.ts:47`, `src/lib/api/billing-webhook.ts:31`, `src/lib/api/confirm.ts:2`, `src/lib/api/sign-out.ts:1`, `src/lib/site/sign-in-texts.ts:39`

**Storage**

`supabase/migrations/20261123130000_delete_account_data.sql:9`, `supabase/migrations/20261123140000_saved_reports_once.sql:6`, `supabase/migrations/20261123150000_claims.sql:13`, `supabase/migrations/20261123160000_publishing.sql:15`, `supabase/migrations/20261123170000_billing.sql:14`, `supabase/tests/accounts_access.sql:201`

**Unit and integration tests**

`tests/accounts/confirm.test.ts:5`, `tests/accounts/data-contract.ts:180`, `tests/accounts/data.memory.test.ts:51`, `tests/accounts/delete.test.ts:5`, `tests/accounts/owner.test.ts:2`, `tests/accounts/session.test.ts:2`, `tests/accounts/sign-in.test.ts:172`, `tests/accounts/supabase-failure.test.ts:39`, `tests/billing/checkout.test.ts:13`, `tests/billing/setup.ts:23`, `tests/billing/webhook.test.ts:5`, `tests/claims/transfer.test.ts:96`, `tests/publish/lifecycle.test.ts:9`

**Helpers, database and performance checks**

`tests/db/billing.db.test.ts:25`, `tests/db/publish-race.db.test.ts:54`, `tests/db/sql-access.test.ts:41`, `tests/helpers/server-deps.ts:4`

**Browser**

`e2e/account.spec.ts:72`, `e2e/billing.spec.ts:71`, `e2e/phone-width.spec.ts:15`, `e2e/preview-theme.spec.ts:75`

## 2. Crawl, scores and refusal messages

[Phase 2](phase-2.md) · 47 matched files

```text
crawlSite|guardedFetch|RobotsChecker|crawlDelay\(|failureFor\(|visitorFailure\(|CrawlFailure|scoreSiteAction|website_score_site|score_site|SCORE_ENDPOINT_TEXT|agentTexts|scoreVersion|readyAnalysis\(
```

**Application**

`src/app/bot/page.tsx:4`, `src/components/analysis/ScoreReport.tsx:21`, `src/components/publish/ScoreCertificate.tsx:11`, `src/lib/analysis/record.ts:3`, `src/lib/analysis/texts.ts:60`, `src/lib/api/saved-reports.ts:38`, `src/lib/api/score.ts:4`, `src/lib/claims/verify.ts:5`, `src/lib/crawl/jobs.ts:13`, `src/lib/crawl/worker.ts:3`, `src/lib/fetch/crawl.ts:19`, `src/lib/fetch/http.ts:20`, `src/lib/fetch/robots.ts:4`, `src/lib/preview/fetch-guard.ts:191`, `src/lib/publish/publish.ts:36`, `src/lib/score/score.ts:24`

**Assets and peers**

`agent/retrofit_guide.hocon:38`, `public/bridge/bridge-actions.js:7`, `public/site-actions.js:1`

**Unit and integration tests**

`tests/accounts/data-contract.ts:177`, `tests/agent/bridge-actions.test.ts:1`, `tests/agent/score-action.test.ts:1`, `tests/agent/score-texts.test.ts:1`, `tests/analysis/run.test.ts:98`, `tests/api/analyze.test.ts:221`, `tests/api/score-keys.test.ts:6`, `tests/api/score.test.ts:264`, `tests/crawl/jobs.test.ts:59`, `tests/demo/bakery.test.ts:12`, `tests/fetch/crawl.test.ts:3`, `tests/fetch/http.test.ts:6`, `tests/fetch/robots.test.ts:5`, `tests/peer-fixture/index.ts:169`, `tests/publish/lifecycle.test.ts:113`, `tests/publish/publish.test.ts:135`, `tests/publish/score-view.test.ts:22`, `tests/release/production-evidence.test.ts:339`, `tests/score/score-report.test.ts:15`, `tests/score/score.test.ts:85`

**Helpers, database and performance checks**

`tests/helpers/fixture-snapshots.ts:2`

**Browser**

`e2e/bridge.spec.ts:18`, `e2e/conformance.spec.ts:25`, `e2e/score-api.spec.ts:37`, `e2e/spec6.spec.ts:40`, `e2e/support/caller.ts:14`

**Read-only compatibility**

`e2e-prod/spec6.spec.ts:90`, `e2e-prod/support/prod.ts:33`

## 3. Report page and polling

[Phase 3](phase-3.md) · 54 matched files

```text
AnalysisView|handleAnalysisStatus|StatusBody|pollAction|pollDelay|readAnalysisView|findOwnedAnalysis|createStartController|requestAnalysis|include=result|analysisStatus|/api/analyze|<ScoreReport|reportBody\(
```

**Application**

`src/app/account/reports/[id]/page.tsx:37`, `src/app/api/analyze/[id]/route.ts:1`, `src/app/api/analyze/route.ts:1`, `src/app/r/[id]/page.tsx:4`, `src/app/s/[host]/page.tsx:50`, `src/components/UrlForm.tsx:8`, `src/components/analysis/AnalysisView.tsx:21`, `src/components/analysis/poll.ts:2`, `src/components/analysis/request.ts:47`, `src/components/analysis/scan-map.ts:1`, `src/components/analysis/scan-steps.ts:1`, `src/components/analysis/start-controller.ts:1`, `src/lib/analysis/owner.ts:54`, `src/lib/analysis/record.ts:42`, `src/lib/analysis/texts.ts:49`, `src/lib/api/analyze.ts:27`, `src/lib/api/saved-reports.ts:1`, `src/lib/api/score.ts:269`, `src/lib/api/status.ts:2`, `src/lib/preview/artifacts.ts:2`, `src/lib/publish/publish.ts:4`, `src/lib/score/score.ts:41`

**Unit and integration tests**

`tests/accounts/confirm.test.ts:7`, `tests/accounts/owner.test.ts:3`, `tests/accounts/saved-reports.test.ts:2`, `tests/analysis/analysis-status.test.ts:7`, `tests/analysis/capacity.test.ts:5`, `tests/analysis/expiry.test.ts:3`, `tests/analysis/poll.test.ts:2`, `tests/analysis/record.test.ts:3`, `tests/analysis/request.test.ts:2`, `tests/analysis/run.test.ts:5`, `tests/analysis/stale.test.ts:3`, `tests/analysis/start-controller.test.ts:2`, `tests/analysis/url-form.test.ts:19`, `tests/api/analyze.test.ts:5`, `tests/billing/enforcement.test.ts:5`, `tests/billing/free-limit.test.ts:3`, `tests/claims/sources.test.ts:9`, `tests/generate/preview-setup.ts:1`, `tests/preview/artifacts.test.ts:4`, `tests/preview/bundle-route.test.ts:5`, `tests/preview/fetch-guard.test.ts:65`, `tests/release/production-evidence.test.ts:224`, `tests/snapshot/record-ids.test.ts:5`

**Helpers, database and performance checks**

`tests/helpers/perf-oracle.ts:2`, `tests/helpers/server-deps.ts:272`, `tests/perf/analyze-load.test.ts:38`, `tests/perf/bundle.perf.test.ts:10`

**Browser**

`e2e/billing.spec.ts:83`, `e2e/demo-arc.spec.ts:67`, `e2e/privacy.spec.ts:26`, `e2e/support/billing.ts:37`

**Read-only compatibility**

`tools/release/production-evidence.mjs:139`

## 4. Analysis lifetime and job completion

[Phase 4](phase-4.md) · 34 matched files

```text
createAnalysis\(|analysisKey\(|storeTtl\(|getAnalysis[<(]|readAnalysisView|accountAnalysis\(|updateJob\(|resolveJob[<(]|jobTtl\(|runCrawl[<(]|storeAnalysis\(|hostOfSource|setAccountAnalysisHost
```

**Application**

`src/lib/analysis/account-list.ts:31`, `src/lib/analysis/capacity.ts:52`, `src/lib/analysis/owner.ts:56`, `src/lib/analysis/record.ts:6`, `src/lib/analysis/run.ts:104`, `src/lib/api/claims.ts:4`, `src/lib/api/saved-reports.ts:2`, `src/lib/api/status.ts:2`, `src/lib/claims/sources.ts:31`, `src/lib/crawl/jobs.ts:56`, `src/lib/crawl/worker.ts:30`, `src/lib/preview/artifacts.ts:2`, `src/lib/publish/publish.ts:4`

**Unit and integration tests**

`tests/accounts/confirm.test.ts:74`, `tests/accounts/delete.test.ts:142`, `tests/accounts/owner.test.ts:4`, `tests/accounts/saved-reports.test.ts:2`, `tests/analysis/capacity.test.ts:35`, `tests/analysis/expiry.test.ts:31`, `tests/analysis/record.test.ts:3`, `tests/analysis/run.test.ts:28`, `tests/analysis/stale.test.ts:19`, `tests/api/analyze.test.ts:61`, `tests/api/score.test.ts:131`, `tests/claims/routes.test.ts:18`, `tests/claims/sources.test.ts:9`, `tests/claims/transfer.test.ts:24`, `tests/crawl/jobs.test.ts:53`, `tests/crawl/worker.test.ts:32`, `tests/preview/artifacts.test.ts:4`, `tests/preview/bundle-route.test.ts:45`, `tests/publish/setup.ts:29`, `tests/snapshot/record-ids.test.ts:39`

**Helpers, database and performance checks**

`tests/helpers/server-deps.ts:150`

## 5. Chat activation and action receipts

[Phase 5](phase-5.md) · 75 matched files

```text
useFreeSession|AgentPanel|<Preview\b|useOwnKey|#ns-input|get_site_records|registerContent|ContentActions|/api/inference/session|/api/inference/v1/models|form-dialog.js|content-actions.js|site-actions.js|bridge-actions.js
```

**Application**

`next.config.ts:25`, `src/app/conformance/page.tsx:5`, `src/app/page.tsx:4`, `src/components/analysis/AnalysisView.tsx:8`, `src/components/judge.ts:12`, `src/components/preview/AgentPanel.tsx:10`, `src/components/preview/Preview.tsx:144`, `src/components/preview/useFreeSession.ts:21`, `src/components/preview/useOwnKey.ts:20`, `src/components/publish/PublishedAgent.tsx:6`, `src/lib/bundle/assets.ts:24`, `src/lib/bundle/assistant.ts:61`, `src/lib/generate/network.ts:159`, `src/lib/generate/site-assets.ts:3`, `src/lib/inference/session.ts:160`, `src/lib/preview/artifacts.ts:16`, `src/lib/preview/fetch-guard.ts:99`, `src/lib/publish/assets.ts:11`, `src/lib/publish/files.ts:63`, `src/lib/snapshot/types.ts:6`, `src/lib/test-fixtures/caller.ts:126`

**Assets and peers**

`public/bridge/action-bridge.html:5`, `public/bridge/bridge-actions.js:13`, `public/preview-assets/bridge/action-bridge.html:5`, `public/preview-assets/bridge/write-window.js:2`, `public/preview-assets/content-actions.js:3`, `public/site-actions.js:188`, `public/site-assets/bridge-actions.js:1`, `public/site-assets/site-actions.js:1`, `public/site-assets/write-window.js:2`

**Unit and integration tests**

`tests/agent/bridge-actions.test.ts:1`, `tests/agent/demo-ai.test.ts:56`, `tests/agent/form-fixtures.ts:77`, `tests/agent/score-action.test.ts:13`, `tests/agent/score-texts.test.ts:22`, `tests/agent/site-actions.test.ts:5`, `tests/agent/site-bridge.test.ts:33`, `tests/billing/enforcement.test.ts:95`, `tests/billing/judge-form.test.ts:19`, `tests/bundle/files.test.ts:33`, `tests/bundle/oracle.test.ts:39`, `tests/generate/network.test.ts:108`, `tests/generate/validate.test.ts:53`, `tests/inference/proxy.test.ts:128`, `tests/inference/redaction.test.ts:86`, `tests/inference/session.test.ts:3`, `tests/preview/artifacts.test.ts:112`, `tests/preview/fetch-guard.test.ts:66`, `tests/preview/runtime-icons.test.ts:97`, `tests/publish/files.test.ts:94`, `tests/publish/guard.test.ts:8`, `tests/publish/panel.test.ts:134`, `tests/publish/setup.ts:96`, `tests/routes/test-fixtures.test.ts:24`, `tests/security/proxy-matcher.test.ts:31`, `tests/snapshot/record-ids.test.ts:12`, `tests/snapshot/types.test.ts:13`, `tests/vendor/verify.test.ts:25`

**Browser**

`e2e/bundle-install.spec.ts:88`, `e2e/conformance.spec.ts:26`, `e2e/demo-arc.spec.ts:155`, `e2e/field-inspection.spec.ts:341`, `e2e/free-path.spec.ts:66`, `e2e/hostile-output.spec.ts:51`, `e2e/judges.spec.ts:33`, `e2e/key-panel.spec.ts:190`, `e2e/partner-booking.spec.ts:27`, `e2e/provider-switch.spec.ts:251`, `e2e/publish.spec.ts:73`, `e2e/support/demo-bakery.ts:89`, `e2e/support/extra-hostile.ts:20`, `e2e/support/partner-bakery.ts:51`

**Read-only compatibility**

`e2e-prod/publish.spec.ts:12`, `e2e-prod/spec6.spec.ts:126`, `tools/vendor-agentic-web.mjs:39`

## 6. Submissions, secrets and payment

[Phase 6](phase-6.md) · 92 matched files

```text
postJson|PostAnswer|statusOf\(|useOneAtATime|submitConfirmedForm|formReviewState|startCheckout|checkoutPrice\(|requireBillingUrl\(|/api/(claims|billing|publish|auth|notify|account/(reports|keys))|judgeAccess|postJudge|checkForm|loadFormInventory
```

**Application**

`src/app/account/page.tsx:93`, `src/app/api/billing/checkout/route.ts:1`, `src/app/api/billing/portal/route.ts:1`, `src/app/api/billing/webhook/route.ts:1`, `src/app/api/claims/check/route.ts:1`, `src/app/api/claims/remove/route.ts:1`, `src/app/api/claims/route.ts:1`, `src/app/api/claims/start-over/route.ts:1`, `src/app/api/cron/claims/route.ts:1`, `src/app/api/notify/route.ts:1`, `src/app/api/publish/remove/route.ts:1`, `src/app/api/publish/route.ts:1`, `src/app/pricing/page.tsx:61`, `src/components/ConfirmButton.tsx:7`, `src/components/JudgeForm.tsx:9`, `src/components/NotifyForm.tsx:7`, `src/components/SignInForm.tsx:5`, `src/components/UrlForm.tsx:10`, `src/components/analysis/AnalysisView.tsx:17`, `src/components/analysis/SaveReportButton.tsx:6`, `src/components/billing/ApiKeysSection.tsx:10`, `src/components/billing/BillingButton.tsx:6`, `src/components/billing/BillingSection.tsx:30`, `src/components/billing/answer.ts:8`, `src/components/claims/ClaimsSection.tsx:16`, `src/components/key-panel/KeyPanel.tsx:25`, `src/components/post.ts:12`, `src/components/preview/AgentPanel.tsx:64`, `src/components/preview/Preview.tsx:29`, `src/components/publish/PublishControls.tsx:16`, `src/components/useOneAtATime.ts:8`, `src/lib/accounts/delete.ts:38`, `src/lib/api/api-keys.ts:24`, `src/lib/api/billing-webhook.ts:23`, `src/lib/api/billing.ts:2`, `src/lib/api/claims.ts:52`, `src/lib/api/notify.ts:35`, `src/lib/api/publish.ts:34`, `src/lib/api/saved-reports.ts:20`, `src/lib/api/sign-in.ts:134`, `src/lib/api/sign-out.ts:9`, `src/lib/billing/checkout.ts:23`, `src/lib/config.ts:29`, `src/lib/score/checks.ts:401`, `src/lib/site/pricing-texts.ts:6`

**Assets and peers**

`public/site-assets/bridge-actions.js:2`, `public/site-assets/form-dialog.js:1`, `public/site-assets/form-submit.js:25`, `public/site-assets/site-actions.js:1`, `public/site-assets/write-window.js:3`

**Storage**

`supabase/migrations/20261125080000_claim_checks.sql:1`

**Unit and integration tests**

`tests/accounts/auth-supabase.test.ts:195`, `tests/accounts/confirm.test.ts:25`, `tests/accounts/pages.test.ts:12`, `tests/accounts/saved-reports.test.ts:17`, `tests/accounts/session.test.ts:113`, `tests/accounts/sign-in.test.ts:7`, `tests/agent/site-actions.test.ts:7`, `tests/api/notify.test.ts:4`, `tests/api/score-keys.test.ts:27`, `tests/billing/api-keys-section.test.ts:16`, `tests/billing/checkout.test.ts:2`, `tests/billing/enforcement.test.ts:3`, `tests/billing/judge-form.test.ts:47`, `tests/billing/post.test.ts:4`, `tests/billing/view.test.ts:48`, `tests/billing/webhook.test.ts:6`, `tests/claims/page.test.ts:96`, `tests/claims/recheck.test.ts:9`, `tests/claims/routes.test.ts:2`, `tests/claims/transfer.test.ts:8`, `tests/inference/proxy.test.ts:391`, `tests/lint/no-supabase-in-tests.test.ts:30`, `tests/ops/daily-alerts.test.ts:6`, `tests/publish/legacy-report.test.ts:21`, `tests/publish/lifecycle.test.ts:10`, `tests/publish/panel.test.ts:49`, `tests/publish/publish.test.ts:2`, `tests/publish/stored.test.ts:7`, `tests/release/production-evidence.test.ts:223`, `tests/site/notify-form.test.ts:19`, `tests/site/one-at-a-time.test.ts:2`, `tests/snapshot/record-ids.test.ts:6`

**Browser**

`e2e/billing.spec.ts:180`, `e2e/claims.spec.ts:83`, `e2e/phone-width.spec.ts:67`, `e2e/preview-theme.spec.ts:152`, `e2e/pricing.spec.ts:24`, `e2e/publish.spec.ts:193`, `e2e/support/account.ts:57`, `e2e/support/billing.ts:94`

**Read-only compatibility**

`tools/release/production-evidence.mjs:227`

## 7. Counters, capacity and public wait

[Phase 7](phase-7.md) · 38 matched files

```text
countOnce\(|countClientOrigin|countAccountSite\(|startCrawlJob|startOrJoinCrawl|dispatchQueued|claimWithLease|claim_with_lease|store_increment_window|CRAWL_QUEUE|readJobMarkingStale|handleScore\(|scoreWaitMs|SCORE_WAIT_MS|enqueue\(
```

**Application**

`src/app/api/analyze/[id]/route.ts:26`, `src/app/api/score/route.ts:8`, `src/lib/analysis/capacity.ts:1`, `src/lib/analysis/record.ts:3`, `src/lib/analysis/run.ts:10`, `src/lib/api/analyze.ts:1`, `src/lib/api/dispatch.ts:1`, `src/lib/api/score.ts:1`, `src/lib/api/status.ts:1`, `src/lib/billing/daily-sites.ts:23`, `src/lib/config.ts:43`, `src/lib/crawl/jobs.ts:107`, `src/lib/fetch/limits.ts:128`, `src/lib/store/counting.ts:49`, `src/lib/store/memory.ts:160`, `src/lib/store/supabase.ts:8`, `src/lib/store/types.ts:12`

**Storage**

`supabase/migrations/20261115120000_store.sql:191`, `supabase/migrations/20261115130000_claim_with_lease.sql:1`, `supabase/tests/store_access.sql:1`

**Unit and integration tests**

`tests/analysis/capacity.test.ts:2`, `tests/api/analyze.test.ts:3`, `tests/api/score-keys.test.ts:22`, `tests/api/score.test.ts:2`, `tests/billing/enforcement.test.ts:145`, `tests/billing/free-limit.test.ts:119`, `tests/billing/setup.ts:12`, `tests/billing/webhook.test.ts:74`, `tests/config.test.ts:25`, `tests/crawl/jobs.test.ts:8`, `tests/crawl/worker.test.ts:3`, `tests/fetch/limits.test.ts:29`, `tests/inference/proxy.test.ts:61`, `tests/store/contract.ts:283`, `tests/store/counting.test.ts:15`, `tests/store/memory.test.ts:47`, `tests/store/supabase-failure.test.ts:43`

**Helpers, database and performance checks**

`tests/db/store.test.ts:40`

## 8. Lists, publishing and daily checks

[Phase 8](phase-8.md) · 33 matched files

```text
attachVisitorAnalyses|indexVisitorAnalysis|indexAccountAnalyses|addAccountAnalyses|listAccountAnalyses|accountAnalysis\(|claimOptions\(|publishSource|publishHost\(|listClaimsDueForRecheck|claims_due|recheckDueClaims|recordClaimAttempt|recordClaimFailure|handlePublish\(
```

**Application**

`src/app/account/page.tsx:19`, `src/app/api/publish/route.ts:7`, `src/lib/accounts/data.ts:341`, `src/lib/accounts/memory.ts:155`, `src/lib/accounts/supabase.ts:368`, `src/lib/analysis/account-list.ts:24`, `src/lib/analysis/owner.ts:6`, `src/lib/analysis/run.ts:11`, `src/lib/api/claims-recheck.ts:2`, `src/lib/api/confirm.ts:3`, `src/lib/api/publish.ts:4`, `src/lib/claims/recheck.ts:7`, `src/lib/claims/sources.ts:36`, `src/lib/claims/verify.ts:130`, `src/lib/publish/publish.ts:2`

**Storage**

`supabase/migrations/20261123150000_claims.sql:15`, `supabase/migrations/20261125070000_claim_attempts.sql:7`, `supabase/migrations/20261125080000_claim_checks.sql:3`, `supabase/tests/accounts_access.sql:361`

**Unit and integration tests**

`tests/accounts/data-contract.ts:66`, `tests/accounts/delete.test.ts:4`, `tests/accounts/owner.test.ts:3`, `tests/billing/enforcement.test.ts:26`, `tests/claims/recheck.test.ts:10`, `tests/claims/sources.test.ts:7`, `tests/claims/transfer.test.ts:9`, `tests/ops/daily-alerts.test.ts:61`, `tests/publish/legacy-report.test.ts:9`, `tests/publish/lifecycle.test.ts:13`, `tests/publish/publish.test.ts:29`, `tests/publish/setup.ts:4`, `tests/publish/stored.test.ts:29`, `tests/snapshot/record-ids.test.ts:118`

## Shared interfaces and route bindings

```text
(Store|AccountData)|(countReads|analysisKey|isAnalysisId|FORM_ASSETS|BRIDGE_ACTION_ASSET|BUNDLE_BRIDGE_ASSETS|registerFormActions|hostOfSource|recordClaimAttempt|verifyClaim|claim_json|verify_claim|record_claim_failure|readAccount|accountPost|handleAccountDelete|handleConfirm|handleVerify|handleSignOut|handleAnalyze|handleSignIn|handleSaveReport|handle[A-Za-z]*Claim|handle[A-Za-z]*Key|handle[A-Za-z]*Publish|handleNotify|handleCheckout|handlePortal|handleBillingWebhook|handleAnalysisStatus|handleDispatch|handleBundle|handleScore|handleJudge|turnOnJudge|handleFreeSession)
```

**Phase 1. Session access and account lifecycle**

`src/app/api/auth/sign-out/route.ts:1`, `src/app/auth/confirm/page.tsx:16`, `src/app/auth/verify/route.ts:1`, `tests/db/accounts.db.test.ts:2`, `tests/db/purge.db.test.ts:7`, `tests/site/legal-texts.test.ts:116`

**Phase 2. Fetch, score and badge**

`src/lib/fetch/context.ts:2`, `src/lib/fetch/pacing.ts:1`, `tests/badge/badge.test.ts:6`, `tests/fetch/pacing.test.ts:4`, `tests/score/checks.test.ts:234`

**Phases 3 and 4. Report, expiry and measurement**

`src/app/api/account/reports/route.ts:1`, `src/lib/analysis/visitor.ts:8`, `src/lib/api/cleanup.ts:6`, `src/lib/test-fixtures/outage.ts:1`, `tests/api/cleanup.test.ts:4`, `tests/publish/outage.test.ts:2`, `tests/release/analyze-evidence.test.ts:120`

**Phases 5 and 6. Transport, submission and installation**

`src/app/api/account/keys/revoke/route.ts:1`, `src/app/api/account/keys/route.ts:1`, `src/app/api/auth/sign-in/route.ts:1`, `src/app/api/inference/session/judge/route.ts:1`, `src/lib/api/unsubscribe.ts:1`, `src/lib/billing/free-limit.ts:22`, `src/lib/billing/reconcile.ts:31`, `src/lib/billing/state.ts:32`, `src/lib/generate/agent-json.ts:5`, `src/lib/server/runtime.ts:3`, `tests/api/unsubscribe.test.ts:4`, `tests/billing/entitlements.test.ts:4`, `tests/billing/reconcile.test.ts:183`, `tests/generate/site-assets.test.ts:4`, `tests/site/own-site.test.ts:133`

**Phases 7 and 8. Dispatch, lists and claim fixtures**

`src/app/api/internal/dispatch/route.ts:1`, `src/lib/store/id-list.ts:1`

**Shared adapter and gate compatibility only**

`src/app/s/[host]/[...file]/route.ts:1`, `src/components/useHydrated.ts:3`, `src/lib/api/health.ts:2`, `src/lib/inference/hold.ts:2`, `src/lib/inference/ledger.ts:4`, `src/lib/inference/quota.ts:4`, `src/lib/inference/resume-target.ts:2`, `src/lib/ops/alert.ts:2`, `src/lib/supabase/client.ts:4`, `tests/db/resume-free.test.ts:13`, `tests/helpers/jitter-store.ts:1`, `tests/inference/hold.test.ts:5`, `tests/inference/ledger.test.ts:5`, `tests/inference/quota.test.ts:5`, `tests/ops/overrun-alert.test.ts:4`, `tests/ops/resume-free.test.ts:8`, `tests/ops/resume-target.test.ts:5`

**Read-only compatibility**

`tools/ops/resume-free.mjs:101`

## Indirect browser and script use

```text
(notify|judge|claim|report|agent-manifest|content-actions|session|/r/|/p/|/s/|bundle\.zip|/api/(score|analyze|auth|inference|publish|billing|dispatch)|data-chat-start|#ns-|write-window|bot|[Cc]heckout|[Aa]nalysis|[Cc]rawl|[Pp]ublish)
```

**Phase 2. Fetch, score and badge**

`e2e/origins.spec.ts:5`

**Phases 3 and 4. Report, expiry and measurement**

`e2e/analyze-blocked.spec.ts:4`, `e2e/analyze.spec.ts:9`, `e2e/score-view.spec.ts:2`, `tests/helpers/agent-snapshot.ts:32`, `tests/helpers/perf-oracle.test.ts:4`

**Phases 5 and 6. Transport, submission and installation**

`e2e/csp-fixture.spec.ts:50`, `e2e/fixtures/csp-eval.ts:16`, `e2e/fixtures/csp.ts:19`, `e2e/form-actions.spec.ts:8`, `e2e/landing.spec.ts:41`, `e2e/own-site.spec.ts:4`, `e2e/runtime-requests.spec.ts:10`, `e2e/support/agent.ts:51`, `e2e/support/extra-requests.ts:70`, `e2e/support/mock-router.ts:23`, `e2e/support/runtime-capture.ts:2`, `e2e/widget-layout.spec.ts:24`, `peers/demo-harbor/agent/harbor_tours.hocon:5`, `peers/demo-harbor/public/harbor-chat.js:14`, `peers/demo-harbor/public/index.html:19`

**Phases 7 and 8. Dispatch, lists and claim fixtures**

`e2e/support/claims.ts:3`

**Shared adapter and gate compatibility only**

`e2e/support/global-setup.ts:14`, `e2e/support/publish.ts:4`, `tests/helpers/vercel-env.ts:12`

**Read-only compatibility**

`e2e-prod/fixtures/csp.ts:3`, `e2e-prod/judge.spec.ts:1`, `e2e-prod/pages.spec.ts:2`, `e2e-prod/playwright.config.ts:8`, `e2e-prod/probes.spec.ts:3`, `e2e-prod/support/billing-start.mjs:1`, `e2e-prod/support/case-report.mjs:1`, `e2e-prod/support/report.ts:1`, `tools/demo/install-bundle.mjs:108`, `tools/evidence.mjs:2`, `tools/gate-db.mjs:24`, `tools/release/analyze-evidence.mjs:11`
