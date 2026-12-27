import { describe, expect, it } from "vitest";
import { ACCOUNT_SESSION_REFRESH_S, ACCOUNT_SESSION_TTL_S } from "@/lib/accounts/session";
import { handleCreateKey } from "@/lib/api/api-keys";
import { handleCheckout, handlePortal } from "@/lib/api/billing";
import { handleStartOverClaim } from "@/lib/api/claims";
import { handleUnpublish } from "@/lib/api/publish";
import { handleSaveReport } from "@/lib/api/saved-reports";
import { sha256Hex } from "@/lib/security/tokens";
import { billingDeps, OWNER, withBilling } from "../billing/setup";
import { accountCookie, OTHER_ACCOUNT, postRequest, TEST_ACCOUNT } from "../helpers/server-deps";
import { HOST, listedAnalysis, pendingClaim, publishDirect, snapshotOf, verifiedClaim } from "../publish/setup";

// The browser sends the current cookie even when the form was rendered before a second tab signed in.
function submit(path: string, fields: object, cookie: string, renderedCookie = "") {
  return postRequest(path, fields, { cookie, renderedCookie });
}

async function expectStale(response: Response) {
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "stale_session", message: "Your session changed. Reopen this page before trying again." });
}

describe("authenticated submissions use the session that rendered the form", () => {
  it.each(["missing", "different account", "same account, different session"])("refuses key creation with a %s binding before counting or renewing", async (scenario) => {
    const { d, clock } = billingDeps(-2 * 86_400_000);
    const old = scenario === "missing" ? undefined : await accountCookie(d, scenario === "different account" ? OTHER_ACCOUNT : TEST_ACCOUNT);
    const current = await accountCookie(d);
    clock.advance(ACCOUNT_SESSION_REFRESH_S * 1000);
    const stored = structuredClone(d.backing.values);
    const create = (binding?: string) => handleCreateKey(submit("/api/account/keys", {}, current, binding), d);
    await expectStale(await create(old));
    expect(await d.accounts.listApiKeys(OWNER)).toEqual([]);
    expect(d.backing.windows.size).toBe(0);
    expect(d.backing.values).toEqual(stored);
    expect((await create(current)).status).toBe(201);
    expect(await d.accounts.listApiKeys(OWNER)).toHaveLength(1);
    expect(d.backing.values).not.toEqual(stored);
  });

  it("does not copy an old account's report on the strength of the shared visitor cookie", async () => {
    const { d } = billingDeps(-1);
    const old = await accountCookie(d, OTHER_ACCOUNT);
    const current = await accountCookie(d);
    const visitor = "c".repeat(32);
    const analysis = await listedAnalysis(d, { accountId: OTHER_ACCOUNT.userId, snapshot: snapshotOf(HOST, new Date(d.clock()).toISOString()), over: { ownerHash: sha256Hex(visitor) } });
    const save = (binding?: string) => handleSaveReport(submit("/api/account/reports", { analysisId: analysis.id }, `retrofit_visitor=${visitor}; ${current}`, binding), d);
    await expectStale(await save(old));
    await expectStale(await save());
    expect(await d.accounts.listSavedReports(OWNER)).toEqual([]);
    expect(await d.accounts.listSavedReports(OTHER_ACCOUNT.userId)).toEqual([]);
    expect((await save(current)).status).toBe(200);
    expect(await d.accounts.listSavedReports(OWNER)).toHaveLength(1);
  });

  it("does not call billing, link a customer or count a checkout or portal action", async () => {
    const { d } = billingDeps(0);
    const old = await accountCookie(d, OTHER_ACCOUNT);
    const current = await accountCookie(d);
    await expectStale(await handleCheckout(submit("/api/billing/checkout", { plan: "pro" }, current, old), d));
    expect(await d.accounts.getBilling(OWNER)).toBeNull();
    await withBilling(d, OWNER);
    await expectStale(await handlePortal(submit("/api/billing/portal", {}, current, old), d));
    expect(d.fixtureBilling.calls).toEqual([]);
    expect(d.backing.windows.size).toBe(0);
    expect((await handlePortal(submit("/api/billing/portal", {}, current, current), d)).status).toBe(200);
    expect(d.fixtureBilling.calls).toEqual(["createPortal"]);
  });

  it("cannot rotate a claim token or unpublish even with valid targets", async () => {
    const { d } = billingDeps(-1);
    const old = await accountCookie(d, OTHER_ACCOUNT);
    const current = await accountCookie(d);
    const claim = await pendingClaim(d, OWNER, "pending.example.com");
    await verifiedClaim(d);
    await publishDirect(d, snapshotOf(HOST, new Date(d.clock()).toISOString()));
    await expectStale(await handleStartOverClaim(submit("/api/claims/start-over", { claimId: claim.id }, current, old), d));
    await expectStale(await handleUnpublish(submit("/api/publish/remove", { host: HOST }, current, old), d));
    expect(await d.accounts.getClaim(OWNER, claim.id)).toEqual(claim);
    expect((await d.accounts.getPublicSite(HOST))?.host).toBe(HOST);
    expect(d.backing.windows.size).toBe(0);
  });

  it("keeps the paid pricing sign-in path for missing and expired sessions", async () => {
    const { d, clock } = billingDeps(0);
    const old = await accountCookie(d, OTHER_ACCOUNT);
    const expired = await accountCookie(d);
    clock.advance(ACCOUNT_SESSION_TTL_S * 1000);
    for (const cookie of ["", expired]) {
      const response = await handleCheckout(submit("/api/billing/checkout", { plan: "pro" }, cookie, old), d);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: "signed_out" });
    }
    expect(d.fixtureBilling.calls).toEqual([]);
    expect(d.backing.windows.size).toBe(0);
  });
});
