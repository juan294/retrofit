import { Notice } from "@/components/ui/Notice";
import { MonoLabel } from "@/components/ui/Surface";
import type { BillingView } from "@/lib/billing/view";
import { BILLING_TEXT as T } from "@/lib/site/billing-texts";
import { PLAN_TEXT } from "@/lib/site/plan-texts";
import { BillingButton } from "./BillingButton";

/** "Your plan" on /account, from BILLING_START on. `view` is null when the plan could not be read. */
export function BillingSection({ view, fixtureOrigin }: { view: BillingView | null; fixtureOrigin: string | null }) {
  return (
    <section className="fi-account-section fi-account-plan" data-testid="billing">
      <MonoLabel aria-hidden="true" className="fi-account-label">{T.heading}</MonoLabel>
      <h2 className="fi-display fi-account-section-title">{T.heading}</h2>
      {view === null ? (
        <Notice tone="action" role="alert">{T.unreadable}</Notice>
      ) : (
        <>
          <div className="fi-account-plan-view">
            <strong className="fi-display" data-testid="plan-name">{view.planName}</strong>
            {view.detail ? <span data-testid="plan-detail">{view.detail}</span> : null}
          </div>
          {view.activating ? (
            <Notice tone="info" role="status" data-testid="plan-activating">{T.activating}</Notice>
          ) : null}
          <p className="fi-account-link-row">
            <a href="/pricing" className="underline">
              {PLAN_TEXT.seePlans}
            </a>
          </p>
          {view.manage ? <BillingButton path="/api/billing/portal" label={T.manage} returnTo="/account" fixtureOrigin={fixtureOrigin} primary={false} /> : null}
        </>
      )}
    </section>
  );
}
