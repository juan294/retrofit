import type { BillingRecord } from "@/lib/accounts/data";
import type { Account } from "@/lib/accounts/session";
import { beforeDeadline, realSleep, TIMED_OUT } from "@/lib/fetch/timers";
import type { ServerDeps } from "@/lib/server/runtime";
import { billingStarted } from "./entitlements";
import { BillingUnavailable } from "./gateway";
import type { PaidPlanId } from "./plans";
import { needsPortal } from "./state";
import { readStripe } from "./sync";
import { isBillingUrl } from "./urls";

type Deps = Pick<ServerDeps, "config" | "clock" | "store" | "accounts" | "billing" | "sleep">;

/** `subscribed`: a subscription is open (the portal changes it). `no_account`: the account was deleted meanwhile. `busy`: another checkout of the account is being opened. */
export type CheckoutResult = { readonly ok: true; readonly url: string } | { readonly ok: false; readonly code: "subscribed" | "no_account" | "busy" };

/** Shared with account deletion. An unacknowledged lease expires on its own. */
export const LEASE_S = 60;
export const checkoutLease = (id: string) => `billing-checkout:${id}`;
const WAIT_MS = 5_000;
const ATTEMPTS_MS = [0, 100, 300, 700, 1_500, 2_500, 3_500, 4_500, WAIT_MS];
const RELEASE_MS = 1_000;

/** A hosted page's URL, or BillingUnavailable for anything else (urls.ts). */
export function requireBillingUrl(deps: Pick<Deps, "config">, operation: string, url: string): string {
  if (!isBillingUrl(url, fixtureOriginOf(deps.config))) throw new BillingUnavailable(operation, "bad_url");
  return url;
}

/** The origin whose fixture pages may be navigated to: fixtures mode only, else null. */
export const fixtureOriginOf = (config: Pick<ServerDeps["config"], "fixturesEnabled" | "publicOrigin">): string | null => (config.fixturesEnabled ? config.publicOrigin : null);

/** The plan's price for sale, or why there is none: `not_started` before BILLING_START, `no_price` while it has no price. No read, no Stripe call. */
export function checkoutPrice(deps: Pick<Deps, "config" | "clock">, plan: PaidPlanId): { readonly priceId: string } | { readonly code: "not_started" | "no_price" } {
  if (!billingStarted(deps)) return { code: "not_started" };
  const priceId = deps.config.billing?.prices[plan]?.[0];
  return priceId ? { priceId } : { code: "no_price" };
}

/**
 * A hosted subscription checkout of the price (checkoutPrice) for the account (phase-5.md). The account has one Stripe customer: the
 * stored one, or one created and bound now, before the checkout exists, so every later event finds its
 * account. An account with an open subscription is refused after asking Stripe, also before its webhook
 * arrives. A Store lease per account makes its requests take turns, so a customer has one payable
 * checkout. Throws when Stripe or the account data is unavailable.
 */
export async function startCheckout(deps: Deps, account: Pick<Account, "accountId" | "email">, priceId: string): Promise<CheckoutResult> {
  const leaseKey = checkoutLease(account.accountId);
  const token = await waitForLease(deps, leaseKey);
  if (token === null) return { ok: false, code: "busy" };
  try {
    return await openCheckout(deps, account, priceId, token);
  } finally {
    await release(deps.store, leaseKey, token);
  }
}

async function release(store: Deps["store"], key: string, token: string): Promise<void> {
  try {
    if (await beforeDeadline(store.releaseLease(key, token), RELEASE_MS) === true) return;
  } catch {
    // A lost release reply must not replace the validated URL or original failure.
  }
  console.error("Releasing checkout lease failed. Any remaining lease will expire.");
}

async function waitForLease({ store, clock, sleep = realSleep }: Deps, key: string): Promise<string | null> {
  const start = clock();
  const end = start + WAIT_MS;
  let cost = 0;
  for (const slot of ATTEMPTS_MS) {
    // Budget the last measured round trip for the final attempt. Skip earlier
    // slots that have passed or would leave no room for that attempt.
    const final = slot === WAIT_MS;
    const at = final ? end - cost : start + slot;
    const delay = at - clock();
    if (!final && slot > 0 && delay < 0) continue;
    // A round trip longer than the widest gap is a stall. Probe on the
    // next available slot instead of spending the final attempt early.
    if (!final && cost <= 1000 && at + 2 * cost > end) continue;
    if (delay > 0) await sleep(delay);
    const sent = clock();
    if (sent > end) break;
    const request = store.acquireLease(key, LEASE_S);
    const token = await beforeDeadline(request, end - sent);
    const now = clock();
    if (token === TIMED_OUT || now > end) {
      // The store can commit after the caller has stopped waiting. Only a
      // returned token can release that lease, even if a successor now owns it.
      void request.then(late => {
        if (late !== null) return release(store, key, late);
      }).catch(() => {});
      return null;
    }
    if (token !== null) return token;
    cost = Math.max(0, now - sent);
  }
  return null;
}

async function openCheckout(deps: Deps, account: Pick<Account, "accountId" | "email">, priceId: string, token: string): Promise<CheckoutResult> {
  const ownsTurn = async () => !!(await deps.accounts.getProfile(account.accountId)) && await deps.store.renewLease(checkoutLease(account.accountId), token, LEASE_S);
  let record = await deps.accounts.getBilling(account.accountId);
  if (!record) {
    const linked = await deps.accounts.linkBillingCustomer(account.accountId, await deps.billing.createCustomer({ accountId: account.accountId, email: account.email }));
    if ("billing" in linked) record = linked.billing;
    else if (linked.outcome === "no_account") return { ok: false, code: "no_account" };
    else throw new BillingUnavailable("createCheckout", "customer_taken");
  }
  if (await subscribed(deps, record)) return { ok: false, code: "subscribed" };

  const { publicOrigin } = deps.config;
  try {
    if (!await ownsTurn()) throw new BillingUnavailable("createCheckout", "lease_lost");
    const url = await deps.billing.createCheckout({
      accountId: account.accountId,
      customerId: record.customerId,
      priceId,
      successUrl: `${publicOrigin}/account?checkout=success`,
      cancelUrl: `${publicOrigin}/pricing?checkout=cancelled`,
    });
    if (!await ownsTurn().catch(() => false)) {
      // Only a proven deleted customer is safe to cancel. A successor might own a live plan.
      console.error("[BILLING_ALERT] Could not confirm checkout ownership after provider creation");
      if (await deps.accounts.isDeletedCustomer(record.customerId)) await deps.billing.cancelSubscriptions(record.customerId);
      else await subscribed(deps, record);
      throw new BillingUnavailable("createCheckout", "lease_lost");
    }
    return { ok: true, url: requireBillingUrl(deps, "createCheckout", url) };
  } catch (e) {
    // An earlier checkout was paid while this one was being opened: the plan is bought. Until Stripe shows it, try again.
    if (!(e instanceof BillingUnavailable) || e.code !== "paid") throw e;
    const now = (await deps.accounts.getBilling(account.accountId)) ?? record;
    if (await subscribed(deps, now)) return { ok: false, code: "subscribed" };
    throw e;
  }
}

/** True when Stripe shows a subscription that is still open. What it says is stored. */
async function subscribed(deps: Deps, record: BillingRecord): Promise<boolean> {
  const { observed, subscriptions } = await readStripe(deps, record);
  await deps.accounts.applyBillingState(record.customerId, observed);
  return needsPortal(subscriptions);
}
