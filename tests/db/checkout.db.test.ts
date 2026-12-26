import { expect, it } from "vitest";
import { createSupabaseAccountData } from "@/lib/accounts/supabase";
import { startCheckout } from "@/lib/billing/checkout";
import { createSupabaseStore } from "@/lib/store/supabase";
import { createServiceClient } from "@/lib/supabase/client";
import { BILLING_ENV, PRICES } from "../billing/setup";
import { testDeps } from "../helpers/server-deps";
import { newAccount } from "./new-account";

const url = process.env.SUPABASE_GATE_URL;
const serviceRoleKey = process.env.SUPABASE_GATE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) throw new Error("Run checkout tests through pnpm test:db.");
const admin = createServiceClient({ url, serviceRoleKey });

it("two database clients contending for checkout leave one payable session, then observe the fixture payment before its webhook", async () => {
  const account = { accountId: await newAccount(admin), email: "checkout@example.test" };
  const { config, clock, fixtureBilling: billing } = testDeps({ env: BILLING_ENV });
  const client = () => {
    const service = createServiceClient({ url, serviceRoleKey });
    return { config, clock, billing, accounts: createSupabaseAccountData(service), store: createSupabaseStore(service) };
  };
  const first = client();
  const second = client();
  await first.accounts.ensureProfile(account.accountId);

  const creating = Promise.withResolvers<void>();
  const contended = Promise.withResolvers<string | null>();
  billing.before("createCheckout", async () => {
    creating.resolve();
    await contended.promise;
  });
  const acquire = second.store.acquireLease;
  second.store.acquireLease = async (...args) => {
    const token = await acquire(...args);
    contended.resolve(token);
    return token;
  };
  const opening = startCheckout(first, account, PRICES.pro);
  await creating.promise;
  const [a, b] = await Promise.all([opening, startCheckout(second, account, PRICES.pro)]);
  expect(await contended.promise).toBeNull();
  expect(b).toEqual(a);
  if (!a.ok) throw new Error("missing checkout");
  const id = new URL(a.url).searchParams.get("session")!;
  expect(billing.session(id)).toMatchObject({ accountId: account.accountId, status: "open" });
  expect(billing.calls.filter(call => call === "createCustomer")).toHaveLength(1);
  expect(billing.complete(id)).toBeTruthy();
  expect(billing.complete(id)).toBeNull();
  expect(await startCheckout(second, account, PRICES.agency)).toEqual({ ok: false, code: "subscribed" });
  expect(await first.accounts.getBilling(account.accountId)).toMatchObject({ plan: "pro", status: "active" });
}, 15_000);
