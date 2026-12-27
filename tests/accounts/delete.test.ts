import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountData } from "@/lib/accounts/data";
import { publishDirect, verifiedClaim, snapshotOf } from "../publish/setup";
import { previewRequest } from "../generate/preview-setup";
import { handlePreviewFile } from "@/lib/preview/artifacts";
import { deleteAccount } from "@/lib/accounts/delete";
import { indexAccountAnalyses } from "@/lib/analysis/owner";
import { createAccountSession, readAccount, readAccountByToken, readAccountAccess, expectedSession } from "@/lib/accounts/session";
import { createMemoryBacking } from "@/lib/store/memory";
import { sha256Hex } from "@/lib/security/tokens";
import { handleAccountDelete } from "@/lib/api/account-delete";
import type { AuthGateway } from "@/lib/auth/gateway";
import { createFixtureAuth } from "@/lib/test-fixtures/auth";
import { createAccountMemoryBacking, createMemoryAccountData } from "@/lib/accounts/memory";
import { ACCOUNT_TEXT } from "@/lib/site/account-texts";
import { ACCOUNT_COOKIE, fakeClock, PUBLIC_ORIGIN, storeAnalysis, storeDump, testDeps } from "../helpers/server-deps";

const REPORT = { host: "d.example", report: { score: 12, host: "d.example" }, fetchedAt: "2026-11-22T08:00:00.000Z" };

afterEach(() => vi.restoreAllMocks());

/**
 * A signed-in account with a profile, two saved reports and two sessions (this browser and another),
 * on deps whose auth and account data record their calls in one ordered log.
 */
async function signedIn(o: { failData?: boolean } = {}) {
  const clock = fakeClock();
  const log: string[] = [];
  const fixture = createFixtureAuth({ clock: clock.clock, origin: PUBLIC_ORIGIN });
  await fixture.signInWithOtp("gone@example.test", `${PUBLIC_ORIGIN}/auth/confirm`);
  const userId = fixture.userIdOf("gone@example.test")!;
  const auth: AuthGateway = {
    signInWithOtp: (...a) => fixture.signInWithOtp(...a),
    verifyOtp: (...a) => fixture.verifyOtp(...a),
    getUser: async (id) => (log.push("auth.getUser"), fixture.getUser(id)),
    deleteUser: async (id) => (log.push("auth.deleteUser"), fixture.deleteUser(id)),
  };
  const backing = createAccountMemoryBacking();
  const store = createMemoryBacking();
  const memory = createMemoryAccountData({ clock: clock.clock, backing, store });
  const accounts: AccountData = {
    ...memory,
    commitDeletion: async (...args) => {
      log.push("accounts.commitDeletion");
      if (o.failData) throw new Error("database unavailable");
      return memory.commitDeletion(...args);
    },
  };
  const d = testDeps({ clock: clock.clock, auth, accounts, backing: store });
  await accounts.ensureProfile(userId);
  await accounts.saveReport(userId, REPORT);
  await accounts.saveReport(userId, { ...REPORT, fetchedAt: "2026-11-23T08:00:00.000Z" });
  const here = (await createAccountSession(d, { userId, email: "gone@example.test" })).token;
  const elsewhere = (await createAccountSession(d, { userId, email: "gone@example.test" })).token;
  const account = (await readAccountByToken(here, d))!;
  return { d, log, clock, fixture, userId, backing, accounts, here, elsewhere, account };
}

describe("account deletion", () => {
  // Fails if any owned row or session survives, or the auth user is deleted before the data (a failure would orphan it).
  it("deletes the profile, saved reports and every session, and deletes the auth user last", async () => {
    const s = await signedIn();
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "deleted" });
    expect(s.log).toEqual(["auth.getUser", "accounts.commitDeletion", "auth.deleteUser"]);
    expect(await s.accounts.getProfile(s.userId)).toBeNull();
    expect(await s.accounts.listSavedReports(s.userId)).toEqual([]);
    expect(await readAccountByToken(s.here, s.d)).toBeNull();
    expect(await readAccountByToken(s.elsewhere, s.d)).toBeNull();
    expect(s.fixture.userIdOf("gone@example.test")).toBeNull();
    expect([...s.d.backing.values.keys()].filter((k) => k.startsWith("account-session"))).toEqual([]);
  });

  // Strix 2026-11-25. Fails if a sign-in that runs during the deletion, at any of its steps, leaves a session of the deleted account.
  it.each(["auth.getUser", "accounts.commitDeletion", "auth.deleteUser"])("no session created during %s survives", async (step) => {
    const s = await signedIn();
    const created: string[] = [];
    const push = s.log.push.bind(s.log);
    let racing: Promise<unknown> = Promise.resolve();
    s.log.push = (...entries: string[]) => {
      if (entries[0] === step) racing = createAccountSession(s.d, { userId: s.userId, email: "gone@example.test" }).then((r) => created.push(r.token), () => undefined);
      return push(...entries);
    };
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "deleted" });
    await racing;
    for (const token of created) expect(await readAccountByToken(token, s.d)).toBeNull();
    expect([...s.d.backing.values.keys()].filter((k) => k.startsWith("account-session:"))).toEqual([]);
    expect(storeDump(s.d.backing)).not.toContain("gone@example.test");
  });

  it("preserves a different account when legacy deletion markers block sign-in", async () => {
    const s = await signedIn();
    const other = await createAccountSession(s.d, { userId: "6f1c2b8e-1d2a-4e55-9c3b-2a1b0c9d8e7f", email: "other@example.test" }, null, s.d.clock());
    for (const ids of [["first", "second"], ["second"]]) {
      await s.d.store.set(`account-deleting:${s.userId}`, { version: 1, ids }, 600);
      for (const token of [other.token, s.here]) {
        await expect(createAccountSession(s.d, { userId: s.userId, email: "gone@example.test" }, await readAccountByToken(token, s.d))).rejects.toThrow("being deleted");
        expect(await readAccountByToken(token, s.d)).not.toBeNull();
      }
    }
    s.clock.advance(600_001);
    expect((await createAccountSession(s.d, { userId: s.userId, email: "gone@example.test" })).token).toMatch(/^[0-9a-f]{32}$/);
  });

  it.each(["commitDeletion", "finishDeletion"] as const)("checks the committed result when %s loses its reply", async (step) => {
    const s = await signedIn();
    let lost = false;
    const loseFirst = async (result: Promise<boolean>) => {
      const committed = await result;
      if (lost || !committed) return committed;
      lost = true;
      throw new Error("reply lost");
    };
    const accounts: AccountData = {
      ...s.accounts,
      commitDeletion: (...args) => step === "commitDeletion" ? loseFirst(s.accounts.commitDeletion(...args)) : s.accounts.commitDeletion(...args),
      finishDeletion: (...args) => step === "finishDeletion" ? loseFirst(s.accounts.finishDeletion(...args)) : s.accounts.finishDeletion(...args),
    };
    expect(await deleteAccount({ ...s.d, accounts }, s.account)).toMatchObject({ stage: "deleted" });
    expect(lost).toBe(true);
    expect(await readAccountByToken(s.here, s.d)).toBeNull();
    expect(await readAccountByToken(s.elsewhere, s.d)).toBeNull();
    expect(await readAccountAccess(s.here, s.d)).toBeNull();
  });

  // Fails if a deletion that failed blocks the owner from signing in again, or a deleted account's marker blocks another account.
  it("signing in works again after a deletion that failed, and for other accounts after one that succeeded", async () => {
    const failed = await signedIn({ failData: true });
    expect(await deleteAccount(failed.d, failed.account)).toMatchObject({ stage: "data" });
    expect((await createAccountSession(failed.d, { userId: failed.userId, email: "gone@example.test" })).token).toMatch(/^[0-9a-f]{32}$/);
    const late = await signedIn();
    const auth: AuthGateway = { ...late.d.auth, deleteUser: async () => { throw new Error("provider down"); } };
    expect(await deleteAccount({ ...late.d, auth }, late.account)).toMatchObject({ stage: "user" });
    expect((await createAccountSession(late.d, { userId: late.userId, email: "gone@example.test" }, null, late.d.clock())).recovery).toBe(true);
    const s = await signedIn();
    await deleteAccount(s.d, s.account);
    await expect(createAccountSession(s.d, { userId: s.userId, email: "gone@example.test" })).rejects.toThrow();
    expect((await createAccountSession(s.d, { userId: "6f1c2b8e-1d2a-4e55-9c3b-2a1b0c9d8e7f", email: "other@example.test" }, null, s.d.clock())).token).toMatch(/^[0-9a-f]{32}$/);
  });

  // P3-R7. Fails if the account's list of analyses (the claim choices) outlives the account.
  it("deletes the account's list of analyses", async () => {
    const s = await signedIn();
    await indexAccountAnalyses(s.d, s.userId, [await storeAnalysis(s.d, { inputOrigin: "https://gone.example.com", accountId: s.userId })]);
    expect([...s.d.backing.values.keys()]).toContain(`account-analyses:${s.userId}`);
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "deleted" });
    expect([...s.d.backing.values.keys()].filter((k) => k.startsWith("account-analyses:"))).toEqual([]);
  });

  // Fails if a provider outage deletes anything (the pre-check must run before every deletion).
  it("deletes nothing when the provider is unavailable", async () => {
    const s = await signedIn();
    s.fixture.fail("getUser");
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "data", cancelled: false });
    expect(s.log).toEqual(["auth.getUser"]);
    expect(await s.accounts.listSavedReports(s.userId)).toHaveLength(2);
    expect(await readAccountByToken(s.here, s.d)).not.toBeNull();
    expect(await readAccountByToken(s.elsewhere, s.d)).not.toBeNull();
    expect(s.fixture.userIdOf("gone@example.test")).toBe(s.userId);
  });

  // Fails if a failed data deletion is followed by deleting the auth user, or loses any saved data.
  it("keeps the data, the auth user and this session when the data deletion fails", async () => {
    const s = await signedIn({ failData: true });
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "data", cancelled: false });
    expect(s.log).toEqual(["auth.getUser", "accounts.commitDeletion"]);
    expect(await s.accounts.getProfile(s.userId)).not.toBeNull();
    expect(await s.accounts.listSavedReports(s.userId)).toHaveLength(2);
    expect(s.fixture.userIdOf("gone@example.test")).toBe(s.userId);
    expect(await readAccountByToken(s.here, s.d)).not.toBeNull();
  });

  it("blocks ordinary access during recovery even after the initial grant expires", async () => {
    const s = await signedIn();
    s.fixture.fail("deleteUser");
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "user" });
    expect(await readAccountByToken(s.here, s.d)).toBeNull();
    expect(await readAccountByToken(s.elsewhere, s.d)).toBeNull();
    s.clock.advance(31 * 86400_000);
    expect(await readAccountAccess(s.here, s.d)).toBeNull();
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "unknown" });
    const refreshed = await createAccountSession(s.d, { userId: s.userId, email: "gone@example.test" }, null, s.d.clock());
    expect(await readAccountAccess(refreshed.token, s.d)).toMatchObject({ cancelled: false });
    expect(await readAccountByToken(refreshed.token, s.d)).toBeNull();
    s.clock.advance(600_001);
    expect(await readAccountAccess(refreshed.token, s.d)).toBeNull();
    await expect(s.accounts.saveReport(s.userId, REPORT)).rejects.toThrow();
    await expect(s.accounts.createApiKey(s.userId, { keyHash: sha256Hex("key"), hint: "1234" })).rejects.toThrow();
    await expect(s.accounts.createClaim(s.userId, { host: "d.example", method: "dns", tokenHash: sha256Hex("token") })).rejects.toThrow();
    expect(await s.accounts.linkBillingCustomer(s.userId, "cus_late")).toEqual({ outcome: "no_account" });
  });

  // Fails if a failed auth deletion signs the visitor out (no retry possible) or a retry cannot finish.
  it("reports a partial deletion when the auth user cannot be deleted, keeps only deletion access and a retry finishes", async () => {
    const s = await signedIn();
    s.fixture.fail("deleteUser");
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "user", cancelled: false });
    expect(await s.accounts.listSavedReports(s.userId)).toEqual([]);
    expect(await readAccountByToken(s.here, s.d)).toBeNull();
    expect(await readAccountAccess(s.here, s.d)).toMatchObject({ cancelled: false });
    s.fixture.heal();
    expect(await deleteAccount(s.d, (await readAccountAccess(s.here, s.d))!)).toMatchObject({ stage: "deleted" });
    expect(s.fixture.userIdOf("gone@example.test")).toBeNull();
    expect(await readAccountByToken(s.here, s.d)).toBeNull();
  });
});

describe("POST /api/account/delete", () => {
  const post = (body: string, cookie: string, o: { cross?: boolean } = {}) =>
    new Request(`${PUBLIC_ORIGIN}/api/account/delete`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie, "sec-fetch-site": o.cross ? "cross-site" : "same-origin" },
      body,
    });

  it("a retry after Auth failure requires a fresh Finish and leaves visitor-only access", async () => {
    const s = await signedIn();
    const snapshot = snapshotOf("recover.example.com", new Date(s.d.clock()).toISOString());
    await verifiedClaim(s.d, s.userId, snapshot.host);
    await publishDirect(s.d, snapshot, { accountId: s.userId });
    const keyHash = sha256Hex("own key");
    await s.accounts.createApiKey(s.userId, { keyHash, hint: "9876" });
    const visitor = "c".repeat(32);
    const a = await storeAnalysis(s.d, { inputOrigin: "https://recover.example.com", ownerHash: sha256Hex(visitor), accountId: s.userId, snapshot, score: { score: 11 }, readyAt: s.d.clock() });
    const path = ["agent-manifest.json"];
    const get = async (cookie: string) => (await handlePreviewFile(previewRequest(a.id, path, cookie), s.d, a.id, path)).status;
    const owner = `${ACCOUNT_COOKIE}=${s.here}`;
    expect(await get(owner)).toBe(200);
    expect(await s.accounts.getPublicSite(snapshot.host)).not.toBeNull();
    expect(await s.accounts.findApiKeyAccount(keyHash)).toBe(s.userId);
    s.fixture.fail("deleteUser");
    const submit = (purpose: string) => handleAccountDelete(post("confirm=yes&expectedSession=" + sha256Hex(purpose + s.account.sessionHash), owner), s.d);
    expect((await submit("account-form:")).headers.get("location")).toBe(PUBLIC_ORIGIN + "/account?delete=partial");
    expect(await get(owner)).toBe(404);
    expect(await get(`retrofit_visitor=${visitor}`)).toBe(200);
    expect(await s.accounts.getPublicSite(snapshot.host)).toBeNull();
    expect(await s.accounts.listClaims(s.userId)).toEqual([]);
    expect(await s.accounts.findApiKeyAccount(keyHash)).toBeNull();
    expect(await s.accounts.listSavedReports(s.userId)).toEqual([]);
    s.fixture.heal();
    expect((await submit("account-form:")).headers.get("location")).toBe(PUBLIC_ORIGIN + "/account?delete=stale");
    expect(s.fixture.userIdOf("gone@example.test")).toBe(s.userId);
    expect((await submit("finish-deletion:")).headers.get("location")).toBe(PUBLIC_ORIGIN + "/sign-in?account=deleted");
  });

  it("revokes even an unlisted session before the owner can see success", async () => {
    const s = await signedIn();
    const key = `account-sessions:${s.userId}`;
    await s.d.store.set(key, { version: 3, ids: [s.account.sessionHash] }, 100);
    const form = "confirm=yes&expectedSession=" + sha256Hex("account-form:" + s.account.sessionHash);
    const res = await handleAccountDelete(post(form, `${ACCOUNT_COOKIE}=${s.here}`), s.d);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?account=deleted`);
    expect(await readAccountByToken(s.elsewhere, s.d)).toBeNull();
    expect(await readAccountByToken(s.here, s.d)).toBeNull();
    expect(await s.d.store.get(key)).toBeNull();
    expect(await s.accounts.getProfile(s.userId)).toBeNull();
    expect(s.fixture.userIdOf("gone@example.test")).toBeNull();
    expect(await s.accounts.listSavedReports(s.userId)).toEqual([]);
  });

  // Fails if the deletion POST clears a newer session.
  it("deletes with the confirmation box ticked, delays the cookie clear until the matching redirect", async () => {
    const s = await signedIn();
    const res = await handleAccountDelete(post("confirm=yes&expectedSession=" + expectedSession(s.account.sessionHash), `${ACCOUNT_COOKIE}=${s.here}`), s.d);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?account=deleted`);
    expect(res.headers.get("set-cookie")).toMatch(/^__Host-retrofit_deleted=.*Max-Age=300/);
    expect(await s.accounts.getProfile(s.userId)).toBeNull();
  });

  // Fails if an unticked box, another site's post or a signed-out request deletes anything.
  it("deletes nothing without the ticked box, from another site, or when signed out", async () => {
    const s = await signedIn();
    const unticked = await handleAccountDelete(post("", `${ACCOUNT_COOKIE}=${s.here}`), s.d);
    expect(unticked.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account?delete=confirm`);
    expect((await handleAccountDelete(post("confirm=yes&expectedSession=" + expectedSession(s.account.sessionHash), `${ACCOUNT_COOKIE}=${s.here}`, { cross: true }), s.d)).status).toBe(403);
    const signedOut = await handleAccountDelete(post("confirm=yes", ""), s.d);
    expect(signedOut.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?returnTo=%2Faccount`);
    expect(s.log).toEqual([]);
    expect(await s.accounts.listSavedReports(s.userId)).toHaveLength(2);
  });

  // Fails if a failure is hidden from the visitor or the visitor is signed out by it.
  it("redirects a failure to the account page with its notice and keeps the cookie", async () => {
    const s = await signedIn();
    s.fixture.fail("getUser");
    const res = await handleAccountDelete(post("confirm=yes&expectedSession=" + expectedSession(s.account.sessionHash), `${ACCOUNT_COOKIE}=${s.here}`), s.d);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account?delete=failed`);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await readAccount(new Request(PUBLIC_ORIGIN, { headers: { cookie: `${ACCOUNT_COOKIE}=${s.here}` } }), s.d)).not.toBeNull();
  });
});

describe("deletion failure text", () => {
  // A rollback keeps all sessions.
  it("says the data was not deleted and leaves other devices signed in", async () => {
    const s = await signedIn({ failData: true });
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "data", cancelled: false });
    expect(await readAccountByToken(s.elsewhere, s.d)).not.toBeNull();
    expect(ACCOUNT_TEXT.deleteFailed).toContain("Your data was not deleted");
    expect(ACCOUNT_TEXT.deleteFailed).not.toContain("you may have been signed out on other devices");
    expect(ACCOUNT_TEXT.deleteFailed).not.toContain("Nothing was deleted");
  });
});

// Phase 5: a paid plan. The customer's subscription ends first, at once; nothing is deleted while it cannot.
describe("account deletion with a subscription", () => {
  async function subscribed() {
    const s = await signedIn();
    const customer = await s.d.billing.createCustomer({ accountId: s.userId, email: "gone@example.test" });
    await s.accounts.linkBillingCustomer(s.userId, customer);
    s.d.fixtureBilling.subscribe(customer, { priceIds: ["price_x"] });
    const statuses = async () => (await s.d.billing.getSubscriptions(customer)).map((x) => x.status);
    return { ...s, customer, statuses };
  }

  // Fails if the deletion leaves the subscription charging, or cancels it only after data is deleted.
  it("cancels the subscription before anything is deleted", async () => {
    const s = await subscribed();
    s.d.fixtureBilling.before("cancelSubscriptions", () => void s.log.push("stripe.cancel"));
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "deleted" });
    expect(s.log).toEqual(["auth.getUser", "stripe.cancel", "accounts.commitDeletion", "auth.deleteUser", "stripe.cancel"]);
    expect(await s.statuses()).toEqual(["canceled"]);
    expect(await s.accounts.getBilling(s.userId)).toBeNull();
  });

  it("reconciles a new binding after an empty precheck before committing", async () => {
    const s = await signedIn();
    const customer = await s.d.billing.createCustomer({ accountId: s.userId, email: "gone@example.test" });
    let inserted = false;
    const accounts: AccountData = { ...s.accounts, commitDeletion: async (...args) => {
      if (!inserted) {
        inserted = true;
        await s.accounts.linkBillingCustomer(s.userId, customer);
        s.d.fixtureBilling.subscribe(customer, { priceIds: ["price_late"] });
      }
      return s.accounts.commitDeletion(...args);
    } };
    expect(await deleteAccount({ ...s.d, accounts }, s.account)).toMatchObject({ stage: "deleted", cancelled: true });
    expect((await s.d.billing.getSubscriptions(customer)).map((row) => row.status)).toEqual(["canceled"]);
  });

  it.each(["lease", "session"])("rechecks the %s before cancelling any plan", async (lost) => {
    const s = await subscribed();
    const accounts = { ...s.accounts, getBilling: async (id: string) => {
      const row = await s.accounts.getBilling(id);
      if (lost === "lease") s.clock.advance(61_000);
      else await s.accounts.endSession(s.account.sessionHash);
      return row;
    } };
    expect((await deleteAccount({ ...s.d, accounts }, s.account)).stage).toBe("unknown");
    expect(await s.statuses()).toEqual(["active"]);
    expect(await s.accounts.getProfile(s.userId)).not.toBeNull();
  });

  it("keeps a confirmed result when the lease release reply is lost", async () => {
    const s = await subscribed();
    let released = false;
    const store = { ...s.d.store, releaseLease: async (key: string, token: string) => {
      released = await s.d.store.releaseLease(key, token);
      throw new Error("offline");
    } };
    expect((await deleteAccount({ ...s.d, store }, s.account)).stage).toBe("deleted");
    expect(released).toBe(true);
    expect(await s.statuses()).toEqual(["canceled"]);
  });

  it("reconciles a late payment without a webhook even if Auth fails", async () => {
    const s = await subscribed();
    const auth = { ...s.d.auth, deleteUser: async () => {
      s.d.fixtureBilling.subscribe(s.customer, { priceIds: ["price_late"] });
      throw new Error("offline");
    } };
    expect(await deleteAccount({ ...s.d, auth }, s.account)).toMatchObject({ stage: "user" });
    expect(await s.statuses()).toEqual(["canceled", "canceled"]);
    expect(await deleteAccount(s.d, (await readAccountAccess(s.here, s.d))!)).toMatchObject({ stage: "deleted" });
  });

  // Fails if a refused cancellation deletes anything, ends a session, or hides why (the plan's stuck-state text, word for word).
  it("deletes nothing and says so when Stripe refuses; a retry finishes", async () => {
    const s = await subscribed();
    s.d.fixtureBilling.fail(true, "cancelSubscriptions");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "subscription", cancelled: false });
    expect(s.log).toEqual(["auth.getUser"]);
    expect(await s.accounts.getProfile(s.userId)).not.toBeNull();
    expect(await s.accounts.listSavedReports(s.userId)).toHaveLength(2);
    expect(await readAccountByToken(s.elsewhere, s.d)).not.toBeNull();
    expect(s.fixture.userIdOf("gone@example.test")).toBe(s.userId);
    const res = await handleAccountDelete(new Request(`${PUBLIC_ORIGIN}/api/account/delete`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", cookie: `${ACCOUNT_COOKIE}=${s.here}`, "sec-fetch-site": "same-origin" }, body: "confirm=yes&expectedSession=" + expectedSession(s.account.sessionHash) }), s.d);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account?delete=subscription`);
    expect(ACCOUNT_TEXT.deleteSubscriptionKept).toBe("We could not cancel your subscription. Nothing was deleted. Try again or email retrofit@thecreativetoken.com.");
    s.d.fixtureBilling.fail(false);
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "deleted" });
    expect(await s.statuses()).toEqual(["canceled"]);
  });

  // Fails if a failure after the cancellation cannot be retried, or the retry cancels nothing that was bought since.
  it("a retry after a partial failure is safe", async () => {
    const s = await subscribed();
    vi.spyOn(console, "error").mockImplementation(() => {});
    s.fixture.fail("deleteUser");
    expect(await deleteAccount(s.d, s.account)).toEqual({ stage: "user", cancelled: true });
    expect(await s.statuses()).toEqual(["canceled"]);
    s.fixture.heal();
    expect(await deleteAccount(s.d, (await readAccountAccess(s.here, s.d))!)).toMatchObject({ stage: "deleted" });
    expect(s.fixture.userIdOf("gone@example.test")).toBeNull();
  });

  // P5-R10. Fails if a later failure hides that the plan already ended, a retry forgets it, or the account page shows the old plan.
  it("says that the plan is already cancelled when a later step fails, and stores the cancelled state", async () => {
    const s = await subscribed();
    vi.spyOn(console, "error").mockImplementation(() => {});
    let failData = true;
    const d = { ...s.d, accounts: { ...s.accounts, commitDeletion: async (...args: Parameters<AccountData["commitDeletion"]>) => { if (failData) throw new Error("down"); return s.accounts.commitDeletion(...args); } } };
    expect(await deleteAccount(d, s.account)).toEqual({ stage: "data", cancelled: true });
    expect(await s.accounts.getBilling(s.userId)).toMatchObject({ status: "canceled" });
    expect(await deleteAccount(d, s.account)).toEqual({ stage: "data", cancelled: true });
    const post = () => handleAccountDelete(new Request(`${PUBLIC_ORIGIN}/api/account/delete`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", cookie: `${ACCOUNT_COOKIE}=${s.here}`, "sec-fetch-site": "same-origin" }, body: "confirm=yes&expectedSession=" + expectedSession(s.account.sessionHash) }), d);
    expect((await post()).headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account?delete=cancelled`);
    for (const text of [ACCOUNT_TEXT.deleteFailedCancelled, ACCOUNT_TEXT.deletePartialCancelled]) expect(text).toMatch(/^We cancelled your plan/);
    failData = false;
    s.fixture.fail("deleteUser");
    expect((await post()).headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account?delete=partial-cancelled`);
  });

  // Fails if an account that never had a plan is told that one was cancelled.
  it("says nothing about a plan when there was none to cancel", async () => {
    const s = await signedIn({ failData: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const customer = await s.d.billing.createCustomer({ accountId: s.userId, email: "gone@example.test" });
    await s.accounts.linkBillingCustomer(s.userId, customer);
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "data", cancelled: false });
  });

  // Fails if an unreadable billing record lets the deletion run past a live subscription.
  it("deletes nothing when the billing record cannot be read", async () => {
    const s = await subscribed();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { ...s.d, accounts: { ...s.accounts, getBilling: async () => { throw new Error("down"); } } };
    expect(await deleteAccount(broken, s.account)).toMatchObject({ stage: "data", cancelled: false });
    expect(await s.statuses()).toEqual(["active"]);
    expect(await s.accounts.getProfile(s.userId)).not.toBeNull();
  });

  // Fails if a failing last check turns a finished deletion into a failure, or nobody is told.
  it("a failed last cancellation is logged and the account is deleted", async () => {
    const s = await subscribed();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    let calls = 0;
    s.d.fixtureBilling.before("cancelSubscriptions", () => {
      if (++calls === 2) s.d.fixtureBilling.fail(true, "cancelSubscriptions");
    });
    expect(await deleteAccount(s.d, s.account)).toMatchObject({ stage: "deleted" });
    expect(errors.mock.calls.flat().join(" ")).toContain("subscription");
  });

  // Fails if the visitor is not told, before confirming, that a plan ends at once.
  it("says before the confirmation that a paid plan is cancelled at once", () => {
    expect(ACCOUNT_TEXT.deleteIntro).toContain("If you have a paid plan, it is cancelled at once.");
  });
});
