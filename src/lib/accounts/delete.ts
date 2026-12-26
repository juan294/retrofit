import { checkoutLease, LEASE_S } from "@/lib/billing/checkout";
import { logBillingFailure, readStripe } from "@/lib/billing/sync";
import type { ServerDeps } from "@/lib/server/runtime";
import type { BillingRecord } from "./data";
import type { Account } from "./session";

export interface DeleteOutcome {
  readonly stage: "deleted" | "subscription" | "data" | "user" | "unknown";
  readonly cancelled: boolean;
}

type Deps = Pick<ServerDeps, "config" | "clock" | "store" | "accounts" | "auth" | "billing">;

/** Only the account transaction can establish that cancellation and revocation refer to the same owner. */
export async function deleteAccount(deps: Deps, account: Pick<Account, "accountId" | "sessionHash">): Promise<DeleteOutcome> {
  const { accountId, sessionHash } = account;
  const { accounts, store, auth, billing } = deps;
  const key = checkoutLease(accountId);
  const read = () => accounts.readSession(sessionHash, deps.clock(), false);
  let cancelled = false;
  let record: BillingRecord | null = null;
  let lease: string | null = null;
  let uncertain = false;
  try {
    lease = await store.acquireLease(key, LEASE_S);
    if (!lease) return { stage: "unknown", cancelled };
    const access = await read();
    if (access?.accountId !== accountId || ("cancelled" in access) !== ("cancelled" in account)) return { stage: "unknown", cancelled };
    if ("cancelled" in access) {
      cancelled = access.cancelled;
    } else {
      await auth.getUser(accountId);
      record = await accounts.getBilling(accountId);
      // If the first binding appeared during an empty precheck, confirm its cancellation once.
      for (;;) {
        if (record) {
          const current = await read();
          if (current?.accountId !== accountId || !("email" in current) || !await store.renewLease(key, lease, LEASE_S)) return { stage: "unknown", cancelled };
          cancelled = record.status === "canceled";
          try {
            if (await billing.cancelSubscriptions(record.customerId) > 0) cancelled = true;
          } catch (e) {
            logBillingFailure("Account deletion, cancelling the subscription", e);
            return { stage: "subscription", cancelled };
          }
          if (cancelled) await storeState(deps, record);
        }
        uncertain = true;
        try {
          if (await accounts.commitDeletion(sessionHash, { accountId, lease, customerId: record?.customerId ?? null, cancelled })) break;
        } catch (e) {
          // A transport failure can follow COMMIT. Trust only the stage read back on the same grant.
          logBillingFailure("Account data deletion", e);
          const stage = await read();
          if (stage?.accountId !== accountId) return { stage: "unknown", cancelled };
          if ("email" in stage) return { stage: "data", cancelled };
          cancelled = stage.cancelled;
          break;
        }
        if (record) return { stage: "data", cancelled };
        record = await accounts.getBilling(accountId);
        if (!record) return { stage: "data", cancelled };
      }
    }
    uncertain = true;
    try {
      await auth.deleteUser(accountId);
    } catch (e) {
      logBillingFailure("Account deletion of the auth user", e);
      if (await auth.getUser(accountId)) return { stage: "user", cancelled };
    } finally {
      // Only this request still knows the proven customer if Auth is down and a webhook was lost.
      if (record) await billing.cancelSubscriptions(record.customerId).catch((e: unknown) => logBillingFailure("[BILLING_ALERT] Account deletion, the last subscription check", e));
    }
    const finish = () => accounts.finishDeletion(sessionHash, accountId);
    try {
      if (await finish()) return { stage: "deleted", cancelled };
    } catch (e) {
      logBillingFailure("Account deletion confirmation", e);
      if (!(await auth.getUser(accountId)) && await finish()) return { stage: "deleted", cancelled };
    }
    return { stage: "unknown", cancelled };
  } catch (e) {
    logBillingFailure("Account deletion", e);
    return { stage: uncertain ? "unknown" : "data", cancelled };
  } finally {
    if (lease) await store.releaseLease(key, lease).catch((e: unknown) => logBillingFailure("Account deletion lease", e));
  }
}

/** Stores the cancelled state. A failure is logged: the webhook and the account page read it again. */
async function storeState(deps: Pick<ServerDeps, "config" | "clock" | "accounts" | "billing">, record: BillingRecord): Promise<void> {
  try {
    const { observed } = await readStripe(deps, record);
    await deps.accounts.applyBillingState(record.customerId, observed);
  } catch (e) {
    logBillingFailure("Account deletion, storing the cancelled plan", e);
  }
}
