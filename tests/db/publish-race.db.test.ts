/**
 * Account deletion against a publish and against another account's verification, on the disposable gate stack
 * (P4-R2). The three functions must lock in one order (site_claims, then published_sites); with the deletion's
 * old order (published_sites first) each case below deadlocks, and PostgreSQL ends one side with 40P01.
 *
 * The interleaving is fixed, not raced: a psql session holds the row lock of the account's second publication,
 * so the deletion stops with its first lock taken; the other call then starts and waits; then psql lets go.
 */
import { expect, it } from "vitest";
import type { AccountData, Claim } from "@/lib/accounts/data";
import { createSupabaseAccountData } from "@/lib/accounts/supabase";
import { sha256Hex } from "@/lib/security/tokens";
import { createSupabaseStore } from "@/lib/store/supabase";
import { createServiceClient } from "@/lib/supabase/client";
import { storedSnapshotOf } from "../helpers/agent-snapshot";
import { newAccount } from "./new-account";
import { holdTransaction, waiterOf } from "./psql";

const url = process.env.SUPABASE_GATE_URL;
const serviceRoleKey = process.env.SUPABASE_GATE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) throw new Error("tests/db/publish-race.db.test.ts needs the disposable gate stack. Run it through pnpm test:db.");

const admin = createServiceClient({ url, serviceRoleKey });
const data = (): AccountData => createSupabaseAccountData({ url, serviceRoleKey });

async function claimOf(d: AccountData, accountId: string, host: string): Promise<Claim> {
  await d.ensureProfile(accountId);
  const r = await d.createClaim(accountId, { host, method: "dns", tokenHash: sha256Hex(`${accountId}-${host}`) });
  if (r.outcome !== "created") throw new Error(r.outcome);
  return r.claim;
}
const verify = (d: AccountData, c: Claim) => d.verifyClaim(c.id, { tokenHash: c.tokenHash, checkedAt: "2026-11-23T09:00:00.000Z" });
const publish = (d: AccountData, accountId: string, host: string, day: number) =>
  d.publishSite(accountId, { host, snapshot: storedSnapshotOf(host, `2026-11-${day}T08:00:00.000Z`), report: { score: 1 }, fetchedAt: `2026-11-${day}T08:00:00.000Z`, now: `2026-11-${day}T09:00:00.000Z` });

/** Holds the row lock of `host`'s publication until `release` is called; `pid` is the holding session. */
const holdPublication = (host: string) => holdTransaction(`select 1 from public.published_sites where host = '${host}' for update`);

/** An account with two published hosts, the first one's publication stored first. */
async function twoPublished() {
  const a = data();
  const owner = await newAccount(admin);
  const tag = crypto.randomUUID().slice(0, 8);
  const hosts = [`race-a-${tag}.example.test`, `race-b-${tag}.example.test`] as const;
  for (const host of hosts) {
    expect((await verify(a, await claimOf(a, owner, host))).outcome).toBe("verified");
    expect((await publish(a, owner, host, 20)).outcome).toBe("published");
  }
  return { a, b: data(), owner, hosts };
}

// Fails (40P01, AccountDataUnavailable) if account deletion locks published_sites before site_claims.
it.each(["hard", "session"])("%s account deletion and a publish of the same account never deadlock", async (mode) => {
  const { a, b, owner, hosts } = await twoPublished();
  let remove = () => a.deleteAccountData(owner);
  if (mode === "session") {
    const key = sha256Hex(crypto.randomUUID());
    const now = Date.now();
    expect(await a.issueSession(key, { accountId: owner, email: "race@example.test", createdAt: now, verifiedAt: now, replaceHash: null, replaceAccountId: null })).toBe("active");
    const lease = await createSupabaseStore(admin).acquireLease(`billing-checkout:${owner}`, 60);
    if (!lease) throw new Error("missing lease");
    remove = async () => {
      if (!await a.commitDeletion(key, { accountId: owner, lease, customerId: null, cancelled: false })) throw new Error("not deleted");
    };
  }
  const held = await holdPublication(hosts[1]);
  const deletion = remove().then(() => "deleted", (e: Error) => e.message);
  let refresh: Promise<string>;
  try {
    const deleting = await waiterOf(held.pid);
    refresh = publish(b, owner, hosts[0], 21).then((r) => r.outcome, (e: Error) => e.message);
    await waiterOf(deleting);
  } finally {
    await held.release();
  }
  expect(await Promise.all([deletion, refresh])).toEqual(["deleted", "no_claim"]);
  for (const host of hosts) expect(await a.getPublicSite(host)).toBeNull();
  expect(await a.listPublishedSites(owner)).toEqual([]);
}, 60_000);

// Fails (40P01, AccountDataUnavailable) if account deletion locks published_sites before site_claims.
it("account deletion and another account's verification of its host never deadlock", async () => {
  const { a, b, owner, hosts } = await twoPublished();
  const other = await newAccount(admin);
  const claim = await claimOf(b, other, hosts[0]);
  const held = await holdPublication(hosts[1]);
  const deletion = a.deleteAccountData(owner).then(() => "deleted", (e: Error) => e.message);
  const deleting = await waiterOf(held.pid);
  const verification = verify(b, claim).then((r) => r.outcome, (e: Error) => e.message);
  await waiterOf(deleting);
  await held.release();
  expect(await Promise.all([deletion, verification])).toEqual(["deleted", "verified"]);
  expect(await a.listClaims(owner)).toEqual([]);
  expect(await a.listPublishedSites(owner)).toEqual([]);
  expect((await b.getClaim(other, claim.id))?.status).toBe("verified");
}, 60_000);
