import { afterEach, expect, it, vi } from "vitest";
import { createAccountSession } from "@/lib/accounts/session";
import { createSupabaseAccountData } from "@/lib/accounts/supabase";
import { listAccountAnalyses } from "@/lib/analysis/account-list";
import { attachVisitorAnalyses, indexAccountAnalyses, indexVisitorAnalysis } from "@/lib/analysis/owner";
import { analysisKey, EXPIRED_GRACE_S, getAnalysis, newAnalysisId } from "@/lib/analysis/record";
import { sha256Hex } from "@/lib/security/tokens";
import { createSupabaseStore } from "@/lib/store/supabase";
import type { Store } from "@/lib/store/types";
import { createServiceClient } from "@/lib/supabase/client";
import { storeAnalysis } from "../helpers/server-deps";
import { newAccount } from "./new-account";

const url = process.env.SUPABASE_GATE_URL;
const serviceRoleKey = process.env.SUPABASE_GATE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) throw new Error("Run attachment tests through pnpm test:db.");
const admin = createServiceClient({ url, serviceRoleKey });
const reader = createSupabaseStore({ url, serviceRoleKey });
const deps = {
  accounts: createSupabaseAccountData(admin), store: createSupabaseStore(admin),
  config: { analysisTtlS: 3600 }, clock: Date.now,
};

afterEach(() => vi.restoreAllMocks());

it("keeps the successful attachments listed after a failed read and recovers the third on a healthy pass", async () => {
  const account = await newAccount(admin);
  await deps.accounts.ensureProfile(account);
  const ownerHash = sha256Hex(crypto.randomUUID());
  const ids = [newAnalysisId(), newAnalysisId(), newAnalysisId()];
  for (const id of ids) {
    await storeAnalysis(deps, { id, ownerHash, inputOrigin: `https://${id}.example.test` });
    await indexVisitorAnalysis(deps, ownerHash, id);
  }
  let failures = 0;
  const store: Store = { ...deps.store, async get<T>(key: string) {
    if (key === analysisKey(ids[1]!)) {
      failures++;
      throw new Error("read interrupted");
    }
    return deps.store.get<T>(key);
  } };
  const owners = () => Promise.all(ids.map(async id => (await getAnalysis(reader, id))?.accountId));
  const list = async () => (await listAccountAnalyses({ store: reader, clock: deps.clock }, account, 50)).map(row => row.id);
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(await attachVisitorAnalyses({ ...deps, store }, ownerHash, account)).toBe(2);
  expect(failures).toBe(1);
  expect(log).toHaveBeenCalledTimes(1);
  expect(await owners()).toEqual([account, undefined, account]);
  expect(await list()).toEqual([ids[2], ids[0]]);
  expect(await attachVisitorAnalyses(deps, ownerHash, account)).toBe(1);
  expect(await owners()).toEqual([account, account, account]);
  expect(await list()).toEqual([ids[1], ids[2], ids[0]]);
  expect(await attachVisitorAnalyses(deps, ownerHash, account)).toBe(0);
  expect(await list()).toEqual([ids[1], ids[2], ids[0]]);
});

it("cannot recreate the account list when deletion commits between the repair read and write", async () => {
  const accountId = await newAccount(admin);
  const { token } = await createAccountSession(deps, { userId: accountId, email: "recovery@example.test" }, null, Date.now());
  const ownerHash = sha256Hex(crypto.randomUUID());
  const prior = await storeAnalysis(deps, { accountId, ownerHash, inputOrigin: "https://prior.example.test" });
  const missing = await storeAnalysis(deps, { accountId, ownerHash, inputOrigin: "https://missing.example.test" });
  await indexAccountAnalyses(deps, accountId, [prior]);
  await indexVisitorAnalysis(deps, ownerHash, missing.id);
  const listKey = `account-analyses:${accountId}`;
  const lease = await deps.store.acquireLease(`billing-checkout:${accountId}`, 60);
  if (!lease) throw new Error("Missing deletion lease");
  let removed = false;
  const store: Store = { ...reader, async get<T>(key: string) {
    const row = await reader.get<T>(key);
    if (key === listKey && row && !removed) {
      removed = await deps.accounts.commitDeletion(sha256Hex(token), { accountId, lease, customerId: null, cancelled: false });
    }
    return row;
  } };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(await attachVisitorAnalyses({ ...deps, store }, ownerHash, accountId)).toBe(0);
  expect(removed).toBe(true);
  expect(await deps.accounts.getProfile(accountId)).toBeNull();
  expect(await reader.get(listKey)).toBeNull();
});

it("caps delayed attachment at the original notice or the shorter physical row deadline", async () => {
  const account = await newAccount(admin);
  await deps.accounts.ensureProfile(account);
  const ownerHash = sha256Hex(crypto.randomUUID());
  const grace = EXPIRED_GRACE_S * 1000;
  const deadline = Date.now() + 60_000;
  const late = await storeAnalysis(deps, { id: newAnalysisId(), ownerHash, inputOrigin: "https://late.example.test", expiresAt: deadline - grace });
  const short = await storeAnalysis(deps, { id: newAnalysisId(), ownerHash, inputOrigin: "https://short.example.test" });
  const expiry = async (id: string) => {
    const { data } = await admin.from("kv").select("expires_at").eq("key", analysisKey(id)).single().throwOnError();
    return Date.parse(data!.expires_at);
  };
  const initial = await expiry(short.id);
  for (const id of [late.id, short.id]) await indexVisitorAnalysis(deps, ownerHash, id);
  // A fixed server read time makes the delay before the database write observable without a sleep.
  const readAt = Date.now() - 1000;
  expect(await attachVisitorAnalyses({ ...deps, clock: () => readAt }, ownerHash, account)).toBe(2);
  expect.soft(await expiry(late.id)).toBe(deadline);
  expect(await expiry(short.id)).toBe(initial);
});
