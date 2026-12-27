import { cookies } from "next/headers";
import { accountCookieName, expectedSession } from "@/lib/accounts/session";
import { sha256Hex } from "@/lib/security/tokens";
import { AccountForms } from "@/components/AccountForms";
import type { Metadata } from "next";
import { NotifyForm } from "@/components/NotifyForm";
import { PageShell } from "@/components/PageShell";
import { Notice } from "@/components/ui/Notice";
import { MonoLabel, Panel, Stripe } from "@/components/ui/Surface";
import { BillingButton } from "@/components/billing/BillingButton";
import { fixtureOriginOf } from "@/lib/billing/checkout";
import { billingStarted } from "@/lib/billing/entitlements";
import { FEATURE_LABELS, isPaidPlan, PLANS } from "@/lib/billing/plans";
import { planAmounts, planOffer } from "@/lib/billing/prices";
import { getServerDeps } from "@/lib/server/runtime";
import { BILLING_TEXT } from "@/lib/site/billing-texts";
import { PRICING_TEXT } from "@/lib/site/pricing-texts";

export const metadata: Metadata = { title: "Pricing · Retrofit" };

/**
 * /pricing[?checkout=cancelled]: the plans and their features. Amounts only for plans with a configured
 * Stripe price; an upgrade button only from BILLING_START on and beside its amount (planOffer); "Notify me" until then, and while no plan
 * can be bought.
 */
export default async function PricingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { checkout } = await searchParams;
  const deps = getServerDeps();
  const free = !billingStarted(deps);
  const prices = deps.config.billing?.prices ?? {};
  const unpriced = Object.keys(prices).length === 0;
  const amounts = await planAmounts(deps);
  const offers = PLANS.map(plan => isPaidPlan(plan.id) ? planOffer({ started: !free, priced: prices[plan.id] !== undefined, amount: amounts[plan.id] }) : null);
  const token = offers.some(offer => offer?.upgrade) ? (await cookies()).get(accountCookieName(deps.config))?.value : null;
  const binding = token ? expectedSession(sha256Hex(token)) : null;
  const fixtureOrigin = fixtureOriginOf(deps.config);
  return (
    <PageShell form="Form R-04 · Rates">
      <main className="fi-rates">
        <header className="fi-rates-title">
          <h1 className="fi-display">{PRICING_TEXT.title}</h1>
          <p>{PRICING_TEXT.intro}</p>
        </header>
        {checkout === "cancelled" ? (
          <Notice tone="info" role="status" className="fi-rate-checkout">{BILLING_TEXT.cancelled}</Notice>
        ) : null}
        {free ? (
          <Notice tone="info" title={<Stripe />} className="fi-rate-free">
            {unpriced ? `${PRICING_TEXT.freeNotice} ${PRICING_TEXT.pricesNotSet}` : PRICING_TEXT.freeNotice}
          </Notice>
        ) : null}
        <section aria-label="Plans" className="fi-rate-plans">
          <ul className="fi-rate-sheets" role="list">
            {PLANS.map((plan, index) => {
              const offer = offers[index];
              return (
                <li key={plan.id} className={plan.id === "pro" ? "fi-rate-plan fi-on-ink" : "fi-rate-plan"}>
                  <MonoLabel>Plan {String(index + 1).padStart(2, "0")}</MonoLabel>
                  <h2 className="fi-display">{plan.name}</h2>
                  <p className="fi-rate-summary">{plan.summary}</p>
                  {offer?.amount ? (
                    <p className="fi-rate-amount fi-display" data-testid={`price-${plan.id}`}>{offer.amount}</p>
                  ) : null}
                  {offer?.unavailable ? <p>{PRICING_TEXT.priceUnavailable}</p> : null}
                  <ul className="fi-rate-features" role="list">
                    {plan.features.map((f) => <li key={f}>{FEATURE_LABELS[f]}</li>)}
                  </ul>
                  {offer?.upgrade ? <AccountForms binding={binding}><BillingButton path="/api/billing/checkout" body={{ plan: plan.id }} label={BILLING_TEXT.upgrade(plan.name)} returnTo="/pricing" fixtureOrigin={fixtureOrigin} /></AccountForms> : null}
                </li>
              );
            })}
          </ul>
          <div className="fi-rate-notes">
            <p>{PRICING_TEXT.aiNote}</p>
            <p>
              {PRICING_TEXT.accountBefore}
              <a href="/account" className="underline">{PRICING_TEXT.accountLink}</a>
            </p>
          </div>
        </section>
        {free || unpriced ? (
          <section className="fi-rates-notify fi-on-accent">
            <Panel raised className="fi-rates-notify-panel">
              <div className="fi-rates-notify-title fi-on-ink">
                <h2 className="fi-display">{PRICING_TEXT.notifyHeading}</h2>
              </div>
              <NotifyForm privacyHref="/privacy" />
            </Panel>
          </section>
        ) : null}
      </main>
    </PageShell>
  );
}
