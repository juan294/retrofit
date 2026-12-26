/** Session, profile and Store state across real clients of the disposable gate. */
import { expect, it } from "vitest";
import { createSupabaseAccountData } from "@/lib/accounts/supabase";
import { sha256Hex } from "@/lib/security/tokens";
import { createSupabaseStore } from "@/lib/store/supabase";
import { createServiceClient } from "@/lib/supabase/client";
import { newAccount } from "./new-account";
import { holdTransaction, query, waiterOf } from "./psql";

const url = process.env.SUPABASE_GATE_URL;
const serviceRoleKey = process.env.SUPABASE_GATE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) throw new Error("Run session tests through pnpm test:db.");
const admin = createServiceClient({ url, serviceRoleKey });
const accounts = createSupabaseAccountData(admin);
const store = createSupabaseStore(admin);
const hash = () => sha256Hex(crypto.randomUUID());
const report = { host: "db.example.test", fetchedAt: "2026-12-01T10:00:00Z", report: { score: 53 } };

async function session(action: string, key: string, args: Record<string, unknown> = {}) {
  const { data, error } = await admin.rpc("account_session", { p_action: action, p_hash: key, p_args: args });
  if (error) throw new Error(`account_session ${action}: ${error.code} ${error.message}`);
  return data;
}

const issue = (accountId: string, key: string, opts: Record<string, unknown> = {}) =>
  session("issue", key, { accountId, email: "db@example.test", createdAt: Date.now(), verifiedAt: Date.now(), ...opts });
const read = (key: string) => session("read", key, { now: Date.now(), renew: true });
const attempt = async (accountId: string) => ({
  accountId,
  lease: await store.acquireLease(`billing-checkout:${accountId}`, 60),
  customerId: null,
  cancelled: false,
});

// A still-present Auth user must not let an already-authorized writer create new data.
it("a deletion that stopped before Auth blocks every account write", async () => {
  const id = await newAccount(admin);
  await accounts.ensureProfile(id);
  await query(`update public.account_profiles set deleted_at = now() where account_id = '${id}'`);
  expect(await accounts.linkBillingCustomer(id, "cus_pending")).toEqual({ outcome: "no_account" });
  await expect(accounts.saveReport(id, report)).rejects.toThrow();
  await expect(accounts.createApiKey(id, { keyHash: hash(), hint: "beef" })).rejects.toThrow();
  await expect(accounts.createClaim(id, { host: report.host, method: "dns", tokenHash: hash() })).rejects.toThrow();
  await expect(store.putIfAbsent(`account-analyses:${id}`, { ids: [], version: 1 }, 60)).rejects.toThrow();
  const key = `analysis:${hash()}`;
  await store.set(key, { version: 1 }, 60);
  await expect(store.compareAndSet<{ version: number; accountId?: string }>(key, { version: 1 }, { accountId: id, version: 2 }, 60)).rejects.toThrow();
  expect(await store.get(key)).toEqual({ version: 1 });
  expect(await accounts.getProfile(id)).toBeNull();
  expect(await accounts.listClaims(id)).toEqual([]);
  expect(await accounts.listSavedReports(id)).toEqual([]);
  expect(await accounts.listApiKeys(id)).toEqual([]);
});

// A pre-migration orphan is evidence of interrupted deletion, never ordinary access.
it("replaces a legacy orphan only with recovery, and refuses a deleted Auth identity", async () => {
  const accountId = await newAccount(admin);
  const old = hash();
  const fresh = hash();
  const now = Date.now();
  await store.set(`account-session:${old}`, { version: 1, accountId, email: "old@example.test", createdAt: now, refreshedAt: now }, 600);
  expect(await read(old)).toBeNull();
  expect(await issue(accountId, hash(), { verifiedAt: 0 })).toBe("refused");
  expect(await issue(accountId, fresh)).toBe("recovery");
  expect(await read(fresh)).toEqual({ accountId, cancelled: false });
  expect(await store.get(`account-session:${old}`)).toBeNull();
  expect(await session("finish", fresh, { accountId })).toBe(false);
  expect((await admin.auth.admin.deleteUser(accountId)).error).toBeNull();
  expect(await session("finish", fresh, { accountId })).toBe(true);
  expect(await session("finish", fresh, { accountId })).toBe(true);
  expect(await read(fresh)).toBeNull();
  expect(await issue(accountId, hash())).toBe("refused");
});

it("rejects malformed legacy sessions even with an active profile", async () => {
  const accountId = await newAccount(admin);
  const old = hash();
  await accounts.ensureProfile(accountId);
  await store.set(`account-session:${old}`, { accountId, email: "legacy@example.test", version: 1 }, 600);
  expect(await read(old)).toBeNull();
  expect(await session("delete", old, await attempt(accountId))).toBe(false);
  expect(await accounts.getProfile(accountId)).not.toBeNull();
});

// A customer created between the billing check and the commit must be reconciled first.
it("rechecks the original lease and the previously absent customer under lock", async () => {
  const accountId = await newAccount(admin);
  const key = hash();
  expect(await issue(accountId, key)).toBe("active");
  const args = await attempt(accountId);
  const customerId = "cus_" + hash();
  expect((await accounts.linkBillingCustomer(accountId, customerId)).outcome).toBe("linked");
  expect(await session("delete", key, args)).toBe(false);
  expect(await session("delete", key, { ...args, customerId, lease: crypto.randomUUID() })).toBe(false);
  expect(await read(key)).toEqual({ accountId, email: "db@example.test" });
  expect(await session("delete", key, { ...args, customerId, cancelled: true })).toBe(true);
  expect(await accounts.isDeletedCustomer(customerId)).toBe(true);
  expect(await read(key)).toEqual({ accountId, cancelled: true });
});

// Hold the checkout lease until deletion owns the profile and a late list writer
// is waiting on that profile. A lock on the profile itself lets either writer go first.
it("serializes the deletion with a second client without resurrecting sessions or lists", async () => {
  const accountId = await newAccount(admin);
  const first = hash();
  const other = hash();
  const kept = hash();
  const otherAccount = await newAccount(admin);
  expect(await issue(accountId, first)).toBe("active");
  expect(await issue(accountId, other)).toBe("active");
  expect(await issue(otherAccount, kept)).toBe("active");
  await accounts.saveReport(accountId, report);
  const args = await attempt(accountId);
  const held = await holdTransaction(`select 1 from public.leases where key = 'billing-checkout:${accountId}' for update`);
  const deleting = session("delete", first, args);
  let released = false;
  try {
    const owner = await waiterOf(held.pid);
    const list = store.putIfAbsent(`account-analyses:${accountId}`, { version: 1, ids: [] }, 600).then(() => true, () => false);
    await waiterOf(owner);
    const stale = issue(accountId, hash(), { verifiedAt: 1, replaceHash: kept, replaceAccountId: otherAccount });
    const renewal = session("read", other, { now: Date.now() + 86_400_000, renew: true });
    const again = session("delete", other, args);
    const signOut = session("end", other);
    await held.release();
    released = true;
    expect(await deleting).toBe(true);
    expect(await stale).toBe("refused");
    expect(await renewal).toBeNull();
    expect(await again).toBe(false);
    await signOut;
    expect(await list).toBe(false);
  } finally {
    if (!released) await held.release();
  }
  expect(await accounts.listSavedReports(accountId)).toEqual([]);
  expect(await store.get(`account-analyses:${accountId}`)).toBeNull();
  expect(await store.get(`account-sessions:${accountId}`)).toBeNull();
  expect(await read(kept)).toMatchObject({ accountId: otherAccount });
  expect(await read(first)).toEqual({ accountId, cancelled: false });
  const recovery = hash();
  expect(await issue(accountId, recovery, { verifiedAt: Date.now() + 1000 })).toBe("recovery");
  expect(await read(first)).toBeNull();
  expect(await read(recovery)).toEqual({ accountId, cancelled: false });
  await session("end", recovery);
  expect(await read(recovery)).toBeNull();
}, 60_000);

it("removes the list when its writer owns the profile before deletion", async () => {
  const accountId = await newAccount(admin);
  const key = hash();
  expect(await issue(accountId, key)).toBe("active");
  const args = await attempt(accountId);
  const list = `account-analyses:${accountId}`;
  const held = await holdTransaction(`select public.store_set('${list}', '{"version":1,"ids":[]}', 600)`);
  const deleting = session("delete", key, args);
  try {
    await waiterOf(held.pid);
  } finally {
    await held.release();
  }
  expect(await deleting).toBe(true);
  expect(await store.get(list)).toBeNull();
  await expect(store.putIfAbsent(list, { version: 1, ids: [] }, 600)).rejects.toThrow();
}, 60_000);

it("does not extend the last second of a session, even when renewal is due", async () => {
  const accountId = await newAccount(admin);
  const key = hash();
  expect(await issue(accountId, key)).toBe("active");
  const args = await attempt(accountId);
  const expiry = await query(`update public.kv set expires_at = clock_timestamp() + interval '1 second',
    value = value || '{"createdAt": 1, "refreshedAt": 1}'::jsonb where key = 'account-session:${key}' returning expires_at`);
  expect(await session("read", key, { now: Date.now(), renew: false })).toMatchObject({ accountId });
  expect(await session("delete", key, args)).toBe(true);
  expect(await query(`select expires_at from public.kv where key = 'account-recovery:${key}'`)).toBe(expiry.split("\n")[0]);
  await query(`update public.kv set expires_at = now() where key = 'account-recovery:${key}'`);
  expect(await read(key)).toBeNull();
  expect(await accounts.getProfile(accountId)).toBeNull();
  const renewed = hash();
  expect(await issue(accountId, renewed, { verifiedAt: Date.now() + 1000 })).toBe("recovery");
  expect(await read(renewed)).toEqual({ accountId, cancelled: false });
  expect(await query(`select expires_at between now() + interval '9 minutes' and now() + interval '10 minutes' from public.kv where key = 'account-recovery:${renewed}'`)).toBe("t");
});

// Keep the workload local and roll back all 10,000 synthetic rows. Include large,
// out-of-line JSON so a session sweep cannot hide work on unrelated analyses.
it.each([1, 10])("sweeps %i sessions and an unindexed legacy token in one RPC", async (count) => {
  const accountId = await newAccount(admin);
  const keys = Array.from({ length: count }, hash);
  for (const key of keys) expect(await issue(accountId, key)).toBe("active");
  const extra = hash();
  const args = await attempt(accountId);
  const statement = `select public.account_session('delete', '${keys[0]}', '${JSON.stringify(args)}')`;
  const output = await query(`begin;
    insert into public.kv(key, value, version, expires_at)
      select 'analysis:load:${accountId}:' || n, jsonb_build_object('snapshot', repeat('x', case when n <= 16 then 285549 else 48 end)), 1, now() + interval '1 hour'
      from generate_series(1,10000) n;
    insert into public.kv(key, value, version, expires_at)
      select 'account-session:${extra}', value, version, expires_at from public.kv where key = 'account-session:${keys[0]}';
    explain (analyze, buffers, format json) ${statement};
    select count(*) from public.kv where key like 'account-session:%' and value ->> 'accountId' = '${accountId}';
    select count(*) from public.kv where key like 'analysis:load:${accountId}:%';
    select count(*) from public.kv where key = 'account-recovery:${keys[0]}' and value ->> 'accountId' = '${accountId}';
    rollback;`);
  expect(output.split("\n").slice(-4)).toEqual(["0", "10000", "1", "ROLLBACK"]);
  const plan = JSON.parse(output.slice(output.indexOf("["), output.lastIndexOf("]") + 1))[0].Plan;
  expect(plan["Actual Rows"]).toBe(1);
  console.info("session sweep", { sessions: count, unlisted: 1, unrelated: 10000, outerStatements: 1, hits: plan["Shared Hit Blocks"], reads: plan["Shared Read Blocks"] });
  expect(await read(keys[0]!)).toMatchObject({ accountId });
}, 30_000);

it("enforces the cap, replaces only the intended session and never restores a signed-out one", async () => {
  const accountId = await newAccount(admin);
  const keys = Array.from({ length: 11 }, hash);
  for (const key of keys.slice(0, 9)) expect(await issue(accountId, key)).toBe("active");
  // An unreadable legacy grant must not evict the oldest valid session.
  await store.set(`account-session:${hash()}`, { accountId, email: "legacy@example.test", version: 1, createdAt: Date.now() }, 600);
  expect(await issue(accountId, keys[9]!)).toBe("active");
  expect(await read(keys[0]!)).toMatchObject({ accountId });
  await store.set(`account-sessions:${accountId}`, { version: 11, ids: keys.slice(1, 10) }, 2592000);
  const tomorrow = Date.now() + 86_400_000;
  expect(await session("read", keys[0]!, { now: tomorrow, renew: true })).toMatchObject({ accountId });
  expect(await session("read", keys[0]!, { now: tomorrow, renew: true })).toMatchObject({ accountId });
  expect(await store.get(`account-session:${keys[0]}`)).toMatchObject({ version: 2, refreshedAt: tomorrow });
  expect(await issue(accountId, keys[10]!)).toBe("active");
  expect(await read(keys[0]!)).toBeNull();
  expect(await read(keys[1]!)).toMatchObject({ accountId });
  const secondId = await newAccount(admin);
  const replacement = hash();
  expect(await issue(secondId, replacement, { replaceHash: keys[1], replaceAccountId: accountId })).toBe("active");
  expect(await read(keys[1]!)).toBeNull();
  expect(await read(keys[2]!)).toMatchObject({ accountId });
  expect(await read(replacement)).toMatchObject({ accountId: secondId });
  await session("end", replacement);
  expect(await read(replacement)).toBeNull();
  expect(await store.get(`account-sessions:${accountId}`)).toMatchObject({ ids: keys.slice(2) });
});

// Prove both possible orders of the profile guard. A writer that already took
// its share lock commits first. The deletion must see and remove that row.
it("a deletion waits for an in-flight save and removes its committed row", async () => {
  const accountId = await newAccount(admin);
  const key = hash();
  expect(await issue(accountId, key)).toBe("active");
  const args = await attempt(accountId);
  const held = await holdTransaction(`select * from public.save_report('${accountId}', 'pending.example', '{}', now(), 100)`);
  const deletion = session("delete", key, args);
  try {
    await waiterOf(held.pid);
  } finally {
    await held.release();
  }
  expect(await deletion).toBe(true);
  expect(await accounts.listSavedReports(accountId)).toEqual([]);
  expect(await read(key)).toEqual({ accountId, cancelled: false });
}, 30_000);

it("cleanup skips an identity being resumed and permits an idempotent finish", async () => {
  const accountId = await newAccount(admin);
  const key = hash();
  expect(await issue(accountId, key)).toBe("active");
  expect(await session("delete", key, await attempt(accountId))).toBe(true);
  await query(`update auth.users set created_at = now() - interval '3 days', email_confirmed_at = now() - interval '3 days',
    confirmation_sent_at = null, recovery_sent_at = null, last_sign_in_at = null where id = '${accountId}';
    update public.account_profiles set deleted_at = now() - interval '2 days' where account_id = '${accountId}'`);
  const held = await holdTransaction(`select 1 from auth.users where id = '${accountId}' for update`);
  const purge = () => accounts.purgeUsersWithoutAccount(new Date(Date.now() - 86_400_000).toISOString(), 1000);
  try {
    await purge();
    expect(await query(`select count(*) from auth.users where id = '${accountId}'`)).toBe("1");
  } finally {
    await held.release();
  }
  await purge();
  expect(await query(`select count(*) from auth.users where id = '${accountId}'`)).toBe("0");
  expect(await session("finish", key, { accountId })).toBe(true);
  expect(await read(key)).toBeNull();
}, 30_000);
