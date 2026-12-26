/**
 * The Supabase AccountData adapter pointed at a closed port fails closed, logs
 * [TABLE_FALLBACK] at ERROR, and never logs an email address, token or the
 * service role key. No database is needed; this file is a listed exception in
 * eslint-rules/no-supabase-in-tests.mjs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDataUnavailable, type AccountData } from "@/lib/accounts/data";
import { createSupabaseAccountData } from "@/lib/accounts/supabase";
import { loadConfig } from "@/lib/config";
import { getAccountData } from "@/lib/server/runtime";
import { storedSnapshotOf } from "../helpers/agent-snapshot";

const CLOSED = "http://127.0.0.1:1";
const SERVICE_KEY = "service-role-test-secret";
const EMAIL = "secret.person@example.test";
const HASH = "a".repeat(64);
const ACCOUNT = "4f1c2b8e-1d2a-4e55-9c3b-2a1b0c9d8e7f";
const CUSTOMER = "cus_secretcustomer";
const EVENT = "evt_secretevent";
const STATE = { plan: "pro", status: "active", currentPeriodEnd: null, cancelAtPeriodEnd: false, subscriptionId: "sub_secretsub", unpaidSince: null, observedAt: "2027-02-01T10:00:00.000Z" } as const;
const closed = () => createSupabaseAccountData({ url: CLOSED, serviceRoleKey: SERVICE_KEY, timeoutMs: 2000 });

let errorLog: ReturnType<typeof vi.spyOn>;
const logged = (): string[] => errorLog.mock.calls.map((args: unknown[]) => args.map(String).join(" "));

beforeEach(() => {
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errorLog.mockRestore();
});

it("a malformed acknowledgement is never a confirmed rollback", async () => {
  vi.stubGlobal("fetch", async () => Response.json(null));
  try {
    const data = closed();
    await expect(data.commitDeletion(HASH, { accountId: ACCOUNT, lease: ACCOUNT, customerId: null, cancelled: false })).rejects.toThrow(AccountDataUnavailable);
    await expect(data.finishDeletion(HASH, ACCOUNT)).rejects.toThrow(AccountDataUnavailable);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("reports a missing private-results migration using only a read with no job ID", async () => {
  const probes: unknown[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (String(input).endsWith("/rpc/store_get_private_job")) {
      probes.push(JSON.parse(String(init?.body)));
      return Response.json({ code: "PGRST202" }, { status: 404 });
    }
    return Response.json(/\/rpc\/(account_session|store_crawl_ready|claim_recheck_ready)$/.test(String(input)) ? true : []);
  });
  try {
    await expect(closed().checkReady()).rejects.toMatchObject({ operation: "checkReady", code: "PGRST202" });
    expect(probes).toEqual([{ p_id: null }]);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("Supabase AccountData on a closed port", () => {
  const ops: Array<[string, (d: AccountData) => Promise<unknown>]> = [
    ["addNotifySignup", (d) => d.addNotifySignup(EMAIL, true)],
    ["findNotifySignup", (d) => d.findNotifySignup(EMAIL)],
    ["unsubscribe", (d) => d.unsubscribe(HASH)],
    ["ensureProfile", (d) => d.ensureProfile(ACCOUNT)],
    ["getProfile", (d) => d.getProfile(ACCOUNT)],
    ["saveReport", (d) => d.saveReport(ACCOUNT, { host: "h.example", report: { score: 1 }, fetchedAt: "2026-11-23T10:00:00.000Z" })],
    ["listSavedReports", (d) => d.listSavedReports(ACCOUNT)],
    ["getSavedReport", (d) => d.getSavedReport(ACCOUNT, ACCOUNT)],
    ["deleteAccountData", (d) => d.deleteAccountData(ACCOUNT)],
    ["publishSite", (d) => d.publishSite(ACCOUNT, { host: "h.example", snapshot: storedSnapshotOf("h.example", "2026-11-23T10:00:00.000Z"), report: {}, fetchedAt: "2026-11-23T10:00:00.000Z", now: "2026-11-23T11:00:00.000Z" })],
    ["recordRefreshError", (d) => d.recordRefreshError(ACCOUNT, "h.example", "too_large")],
    ["unpublishSite", (d) => d.unpublishSite(ACCOUNT, "h.example")],
    ["listPublishedSites", (d) => d.listPublishedSites(ACCOUNT)],
    ["getPublicSite", (d) => d.getPublicSite("h.example")],
    ["getPublicReport", (d) => d.getPublicReport("h.example")],
    ["getPublicSnapshot", (d) => d.getPublicSnapshot("h.example")],
    ["listPublicHosts", (d) => d.listPublicHosts(10)],
    ["getBilling", (d) => d.getBilling(ACCOUNT)],
    ["getBillingByCustomer", (d) => d.getBillingByCustomer(CUSTOMER)],
    ["linkBillingCustomer", (d) => d.linkBillingCustomer(ACCOUNT, CUSTOMER)],
    ["applyBillingState", (d) => d.applyBillingState(CUSTOMER, STATE)],
    ["applyBillingEvent", (d) => d.applyBillingEvent({ id: EVENT, type: "customer.subscription.updated" }, CUSTOMER, STATE)],
    ["isDeletedCustomer", (d) => d.isDeletedCustomer(CUSTOMER)],
    ["pruneStripeEvents", (d) => d.pruneStripeEvents("2027-01-01T00:00:00.000Z", 10)],
    ["createApiKey", (d) => d.createApiKey(ACCOUNT, { keyHash: HASH, hint: "beef" })],
    ["listApiKeys", (d) => d.listApiKeys(ACCOUNT)],
    ["revokeApiKey", (d) => d.revokeApiKey(ACCOUNT, ACCOUNT)],
    ["findApiKeyAccount", (d) => d.findApiKeyAccount(HASH)],
  ];

  // Fails if a failed call resolves (a fallback) instead of throwing, is logged below ERROR or without
  // [TABLE_FALLBACK], or the log line carries the address, the hash or the service role key.
  it.each(ops)("%s throws AccountDataUnavailable and logs [TABLE_FALLBACK] without personal data", async (op, run) => {
    await expect(run(closed())).rejects.toBeInstanceOf(AccountDataUnavailable);
    const lines = logged();
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(lines[0]).toContain(`[TABLE_FALLBACK] accounts ${op} failed`);
    for (const line of lines) for (const secret of [EMAIL, "secret.person", HASH, SERVICE_KEY, ACCOUNT, CUSTOMER, EVENT, STATE.subscriptionId]) expect(line).not.toContain(secret);
  });

  // Fails if argument checks need the network (an invalid address would be reported as an outage).
  it("refuses an invalid address with RangeError, answers unknown for a malformed hash, and logs nothing", async () => {
    const d = closed();
    await expect(d.addNotifySignup("not an email", false)).rejects.toThrow(RangeError);
    expect(await d.findNotifySignup("not an email")).toBeNull();
    expect(await d.unsubscribe("short")).toBe("unknown");
    expect(errorLog).not.toHaveBeenCalled();
  });
});

describe("getAccountData", () => {
  const g = globalThis as typeof globalThis & { __retrofitRuntime?: { accounts?: AccountData } };
  beforeEach(() => {
    if (g.__retrofitRuntime) g.__retrofitRuntime.accounts = undefined;
  });
  const local = () => loadConfig({ SESSION_SECRET: "s".repeat(32) });

  // Fails if production can run account data on a per-instance memory adapter (signups would be lost).
  it("throws on Vercel without Supabase configuration", () => {
    const config = { ...local(), onVercel: true, supabase: null };
    expect(() => getAccountData(config)).toThrow(/Supabase account data not configured/);
  });

  // Fails if configured Supabase is ignored in favour of memory (memory would answer null, not throw).
  it("uses Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set", async () => {
    const config = loadConfig({ SESSION_SECRET: "s".repeat(32), SUPABASE_URL: CLOSED, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY });
    await expect(getAccountData(config).findNotifySignup(EMAIL)).rejects.toBeInstanceOf(AccountDataUnavailable);
  });

  // Fails if local development without Supabase stops working.
  it("uses memory off Vercel without Supabase configuration", async () => {
    const data = getAccountData(local());
    await data.addNotifySignup("local@example.test", false);
    expect((await data.findNotifySignup("local@example.test"))?.email).toBe("local@example.test");
  });
});

it("readiness requires the crawl admission, claim and worker transition contract", async () => {
  vi.stubGlobal("fetch", async (input: string) => {
    if (String(input).endsWith("/rpc/store_crawl_ready")) return Response.json(false);
    return Response.json(/\/rpc\/(account_session|claim_recheck_ready)$/.test(String(input)) ? true : []);
  });
  try {
    await expect(closed().checkReady()).rejects.toMatchObject({ operation: "checkReady", code: "crawl" });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("requires the daily ownership migration without sending a claim or attempting a write", async () => {
  const probes: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    if (String(input).endsWith("/rpc/claim_recheck_ready")) return Response.json(false);
    if (String(input).includes("/rpc/record_claim_recheck")) probes.push(String(input));
    return Response.json(/\/rpc\/(account_session|store_crawl_ready)$/.test(String(input)) ? true : []);
  });
  try {
    await expect(closed().checkReady()).rejects.toMatchObject({ operation: "checkReady", code: "claim_recheck" });
    expect(probes).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("rejects a malformed due list instead of reporting a healthy run", async () => {
  vi.stubGlobal("fetch", async () => Response.json(null));
  try {
    await expect(closed().listClaimsDueForRecheck("2026-11-23T04:41:00Z", 51)).rejects.toThrow(AccountDataUnavailable);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("requires the publish reader with an empty probe and no account", async () => {
  const probes: unknown[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (String(input).endsWith("/rpc/store_analysis_candidates")) {
      probes.push(JSON.parse(String(init?.body)));
      return Response.json(null);
    }
    return Response.json(/\/rpc\/(account_session|store_crawl_ready|claim_recheck_ready)$/.test(String(input)) ? true : []);
  });
  try {
    await expect(closed().checkReady()).rejects.toMatchObject({ operation: "checkReady", code: "analysis_candidates" });
    expect(probes).toEqual([{ p_account: null, p_ids: [] }]);
  } finally {
    vi.unstubAllGlobals();
  }
});
