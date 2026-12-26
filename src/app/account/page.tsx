import { AccountForms } from "@/components/AccountForms";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiKeysSection } from "@/components/billing/ApiKeysSection";
import { BillingSection } from "@/components/billing/BillingSection";
import { ClaimsSection } from "@/components/claims/ClaimsSection";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { MonoLabel, Panel, Stripe } from "@/components/ui/Surface";
import type { SavedReportSummary } from "@/lib/accounts/data";
import { apiKeyView, type ApiKeyView } from "@/lib/api/api-keys";
import { fixtureOriginOf } from "@/lib/billing/checkout";
import { billingStarted } from "@/lib/billing/entitlements";
import { accountBilling } from "@/lib/billing/reconcile";
import { logBillingFailure } from "@/lib/billing/sync";
import { billingView, type BillingView } from "@/lib/billing/view";
import { listAccountAnalyses } from "@/lib/analysis/account-list";
import { CLAIM_RECENT_ANALYSES, claimOptions, type ClaimOption } from "@/lib/claims/sources";
import { accountClaimViews, type AccountClaimView } from "@/lib/claims/view";
import { signInHref } from "@/lib/accounts/return-to";
import { accountCookieName, expectedSession, readAccountAccess } from "@/lib/accounts/session";
import { getServerDeps } from "@/lib/server/runtime";
import { ACCOUNT_TEXT as T, dateText } from "@/lib/site/account-texts";

export const metadata: Metadata = { title: "Your account · Retrofit", robots: { index: false, follow: false } };

const DELETE_NOTICES = { confirm: T.deleteNeedsConfirm, stale: T.deleteStale, unknown: T.deleteUnknown, failed: T.deleteFailed, subscription: T.deleteSubscriptionKept, cancelled: T.deleteFailedCancelled } as const;

const ACCOUNT_FORM = "Form R-02 · Account";

/**
 * Only an active account reads its data. A pending deletion gets a separate confirmation form.
 * Signed out -> /sign-in?returnTo=/account. From BILLING_START on it shows the plan, read again from
 * Stripe when it is old or the visitor returns from checkout (accountBilling, bounded in time).
 */
export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { delete: deleteState, checkout } = await searchParams;
  const deps = getServerDeps();
  let account;
  let reports: SavedReportSummary[] | null = null;
  let claims: AccountClaimView[] = [];
  let options: ClaimOption[] = [];
  let keys: ApiKeyView[] = [];
  // Undefined before BILLING_START; null when the plan could not be read.
  let billing: BillingView | null | undefined;
  try {
    account = await readAccountAccess((await cookies()).get(accountCookieName(deps.config))?.value, deps);
    if (account && "email" in account) {
      const [saved, held, published, analyses, apiKeys, plan] = await Promise.all([
        deps.accounts.listSavedReports(account.accountId),
        deps.accounts.listClaims(account.accountId),
        deps.accounts.listPublishedSites(account.accountId),
        listAccountAnalyses(deps, account.accountId, CLAIM_RECENT_ANALYSES),
        deps.accounts.listApiKeys(account.accountId),
        billingStarted(deps)
          ? accountBilling(deps, account.accountId, { checkout: checkout === "success" }).then((b) => billingView(b, deps.clock()), (e: unknown) => {
              logBillingFailure("GET /account billing", e);
              return null;
            })
          : undefined,
      ]);
      keys = apiKeys.map(k => ({ ...apiKeyView(k), createdAt: k.createdAt }));
      billing = plan;
      reports = saved;
      claims = accountClaimViews(held, published, deps.config);
      options = claimOptions(analyses, saved, held, deps.clock());
    }
  } catch (e) {
    console.error("GET /account failed:", e instanceof Error ? e.name : "unknown error");
    return (
      <PageShell form={ACCOUNT_FORM}>
        <main className="fi-account">
          <div className="fi-account-heading fi-on-accent">
            <h1 className="fi-display">{T.title}</h1>
          </div>
          <Notice tone="action" role="alert" className="fi-account-alert">{deleteState === "unknown" ? T.deleteUnknown : T.unavailable}</Notice>
          <a className="underline" href="/account">Reopen account</a>
        </main>
      </PageShell>
    );
  }
  if (!account) redirect(deleteState === "unknown" ? "/sign-in?account=unknown" : signInHref("/account"));
  const notice = typeof deleteState === "string" && Object.hasOwn(DELETE_NOTICES, deleteState) ? DELETE_NOTICES[deleteState as keyof typeof DELETE_NOTICES] : null;

  if (!("email" in account)) {
    const message = account.cancelled ? T.deletePartialCancelled : T.deletePartial;
    return (
      <PageShell form={ACCOUNT_FORM}>
        <main className="fi-account">
          <div className="fi-account-heading fi-on-accent">
            <h1 className="fi-display">{T.finishHeading}</h1>
            <SignOut />
          </div>
          <Notice tone="action" role="alert" className="fi-account-alert">{deleteState === "stale" || deleteState === "unknown" ? notice : message}</Notice>
          <DeleteForm binding={expectedSession(account.sessionHash, true)} finish />
        </main>
      </PageShell>
    );
  }
  if (!reports) redirect(signInHref("/account"));

  return (
    <PageShell form={ACCOUNT_FORM}>
      <AccountForms binding={expectedSession(account.sessionHash)}>
        <main className="fi-account">
          <div className="fi-account-heading fi-on-accent">
            <h1 className="fi-display">{T.title}</h1>
            <div className="fi-account-identity">
              <p>{T.signedInAs} <strong data-testid="account-email">{account.email}</strong></p>
              <SignOut />
            </div>
          </div>
          {notice ? <Notice tone="action" role="alert" className="fi-account-alert">{notice}</Notice> : null}

          <div className="fi-account-split">
            {billing === undefined ? null : <BillingSection view={billing} fixtureOrigin={fixtureOriginOf(deps.config)} />}
            <section className="fi-account-section fi-account-reports">
              <MonoLabel aria-hidden="true" className="fi-account-label">{T.reportsHeading}</MonoLabel>
              <h2 className="fi-display fi-account-section-title">{T.reportsHeading}</h2>
              {reports.length === 0 ? (
                <p>{T.noReports} <a href="/" className="underline">{T.analyze}</a></p>
              ) : (
                <ul className="fi-account-rows" data-testid="saved-reports">
                  {reports.map((r) => (
                    <li key={r.id} className="fi-account-report">
                      <span className="fi-account-report-score fi-display">{T.score(r.score)}</span>
                      <Link href={`/account/reports/${r.id}`} className="fi-account-report-link underline">{r.host}</Link>
                      <time className="fi-account-date" dateTime={r.fetchedAt}>{T.readOn} {dateText(r.fetchedAt)}</time>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <ClaimsSection claims={claims} options={options} />

          <ApiKeysSection keys={keys} />

          <DeleteForm binding={expectedSession(account.sessionHash)} />
        </main>
      </AccountForms>
    </PageShell>
  );
}

function SignOut() {
  return (
    <form method="post" action="/api/auth/sign-out">
      <p className="text-sm">Sign out returns you home. If interrupted, reopen your account to check.</p>
      <Button type="submit" tone="quiet">{T.signOut}</Button>
    </form>
  );
}

function DeleteForm({ binding, finish = false }: { binding: string; finish?: boolean }) {
  const title = finish ? T.finishButton : T.deleteHeading;
  return (
    <section className="fi-account-section fi-account-delete">
      <Panel className="fi-account-delete-panel">
        <Stripe />
        <div className="fi-account-delete-content">
          <MonoLabel aria-hidden="true" className="fi-account-label">{title}</MonoLabel>
          <h2 className="fi-display fi-account-section-title">{title}</h2>
          <p>{finish ? T.finishIntro : T.deleteIntro}</p>
          <p>If interrupted, reopen your account in this browser to check the result or finish deletion.</p>
          <form method="post" action="/api/account/delete" className="fi-account-delete-form">
            <input type="hidden" name="expectedSession" value={binding} />
            <label className="fi-choice">
              <input type="checkbox" name="confirm" value="yes" required />
              <span>{finish ? T.finishConfirm : T.deleteConfirm}</span>
            </label>
            <Button type="submit" tone="quiet">{finish ? T.finishButton : T.deleteButton}</Button>
          </form>
        </div>
      </Panel>
    </section>
  );
}
