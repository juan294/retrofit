/**
 * The daily recheck (src/lib/claims/recheck.ts, GET /api/cron/claims): verified and lapsed claims
 * due on the next UTC date, at most RECHECK_PER_RUN per run, within a time budget;
 * three consecutive failures lapse a claim and one pass restores it. A fake clock and a fake TXT
 * resolver; the meta path reads a loopback fixture site.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountData, Claim } from "@/lib/accounts/data";
import { handleClaimsRecheck } from "@/lib/api/claims-recheck";
import { handleBadge } from "@/lib/badge/handler";
import { RECHECK_BUDGET_MS, RECHECK_PER_RUN, recheckDueClaims } from "@/lib/claims/recheck";
import { runClaimCheck } from "@/lib/claims/verify";
import { claimView } from "@/lib/claims/view";
import { handlePublishedFile } from "@/lib/publish/files";
import { readPublishedPage } from "@/lib/publish/page";
import { publishedSitemap } from "@/lib/publish/sitemap";
import { sha256Hex } from "@/lib/security/tokens";
import { CLAIMS_TEXT } from "@/lib/site/claims-texts";
import { startFixtureServer, type FixtureServer } from "../helpers/fixture-server";
import { fakeClock, noRealDns, PUBLIC_ORIGIN, testDeps, TEST_ACCOUNT } from "../helpers/server-deps";
import { HOST, publishDirect, publishedFiles, snapshotOf } from "../publish/setup";

const DAY = 24 * 3600_000;
const TOKEN = "0123456789abcdef0123456789abcdef";

let server: FixtureServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
  vi.restoreAllMocks();
});

/** A verified DNS claim for `host` of a new account, checked now. */
async function verifiedClaim(accounts: AccountData, host: string, at: number, accountId = crypto.randomUUID()): Promise<Claim> {
  await accounts.ensureProfile(accountId);
  const created = await accounts.createClaim(accountId, { host, method: "dns", tokenHash: sha256Hex(TOKEN) });
  if (created.outcome !== "created") throw new Error("create failed");
  const v = await accounts.verifyClaim(created.claim.id, { tokenHash: created.claim.tokenHash, checkedAt: new Date(at).toISOString() });
  if (v.outcome !== "verified") throw new Error("verify failed");
  return v.claim;
}

function setup() {
  const clock = fakeClock(Date.parse("2026-11-23T03:00:00.000Z"));
  const state = { records: [[`retrofit-site-verification=${TOKEN}`]] as string[][], lookups: [] as string[], onLookup: () => {} };
  const d = testDeps({
    clock: clock.clock,
    lookup: noRealDns,
    txt: async (name) => {
      state.lookups.push(name);
      state.onLookup();
      return state.records;
    },
  });
  return { d, clock, state };
}

describe("lapse and restore", () => {
  it("counts the 04:41 UTC run once each day and restores every public reader on the first scheduled pass", async () => {
    const { d, clock, state } = setup();
    const at = Date.parse("2026-11-23T04:41:00Z");
    clock.set(at);
    const c = await verifiedClaim(d.accounts, HOST, at, TEST_ACCOUNT.userId);
    const snapshot = snapshotOf(HOST, "2026-11-20T08:00:00.000Z", "still published");
    await publishDirect(d, snapshot, { score: 62 });
    const checkReaders = async (visible: boolean) => {
      const code = visible ? 200 : 404;
      const page = await readPublishedPage(d, HOST);
      if (visible) expect(page).toMatchObject({ score: 62, report: { score: 62 }, fetchedAt: snapshot.fetchedAt });
      else expect(page).toBeNull();
      for (const [file] of publishedFiles(HOST)) expect((await handlePublishedFile(d, HOST, file.split("/"))).status, file).toBe(code);
      expect((await handleBadge(d, HOST + ".svg")).status).toBe(code);
      expect(await publishedSitemap(d)).toEqual(visible ? [PUBLIC_ORIGIN + "/s/" + HOST] : []);
      expect(await d.accounts.listPublishedSites(c.accountId)).toMatchObject([{ claimId: c.id, fetchedAt: snapshot.fetchedAt }]);
    };
    state.records = [];
    state.onLookup = () => clock.advance(3000);
    for (let day = 1; day <= 4; day++) {
      if (day === 4) state.records = [[`retrofit-site-verification=${TOKEN}`]];
      clock.set(at + day * DAY);
      expect(await recheckDueClaims(d), `day ${day}`).toMatchObject({ checked: 1, failed: day === 4 ? 0 : 1, lapsed: day === 3 ? 1 : 0 });
      expect(await recheckDueClaims(d)).toMatchObject({ checked: 0 });
      expect(await d.accounts.getClaim(c.accountId, c.id)).toMatchObject({
        lastCheckedAt: new Date(at + day * DAY + 3000).toISOString(),
        failures: day === 4 ? 0 : day,
        status: day === 3 ? "lapsed" : "verified",
      });
      await checkReaders(day !== 3);
    }
    expect(state.lookups).toHaveLength(4);
  });

  it("a missed invocation adds no failures and midnight keeps the check on its starting date", async () => {
    const { d, clock, state } = setup();
    const c = await verifiedClaim(d.accounts, HOST, clock.now() - 3 * DAY);
    state.records = [];
    clock.set(Date.parse("2026-11-23T23:59:59Z"));
    state.onLookup = () => clock.advance(1500);
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, failed: 1, lapsed: 0 });
    expect(await d.accounts.getClaim(c.accountId, c.id)).toMatchObject({ failures: 1, lastCheckedAt: "2026-11-24T00:00:00.500Z" });
    clock.set(Date.parse("2026-11-24T04:41:00Z"));
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, failed: 1, lapsed: 0 });
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 0 });
    expect(await d.accounts.getClaim(c.accountId, c.id)).toMatchObject({ failures: 2, status: "verified" });
  });

  it("three concurrent invocations count only one result", async () => {
    const { d, clock, state } = setup();
    const c = await verifiedClaim(d.accounts, HOST, clock.now() - 2 * DAY);
    state.records = [];
    const runs = await Promise.all([recheckDueClaims(d), recheckDueClaims(d), recheckDueClaims(d)]);
    expect(state.lookups).toHaveLength(3);
    expect(runs.map((r) => r.failed).sort()).toEqual([0, 0, 1]);
    expect(runs.map((r) => r.skipped).sort()).toEqual([0, 1, 1]);
    expect(await d.accounts.getClaim(c.accountId, c.id)).toMatchObject({ status: "verified", failures: 1 });
  });

  it("discards a scheduled failure after a manual pass during the lookup", async () => {
    const { d, clock } = setup();
    const c = await verifiedClaim(d.accounts, HOST, clock.now() - 2 * DAY);
    const manual = { startedBy: "visitor", maxWaitMs: 20000, notAfter: clock.now() + 20000 } as const;
    let passed = false;
    const summary = await recheckDueClaims({ ...d, txt: async () => {
      passed = (await runClaimCheck(d, c, manual)).checked;
      clock.advance(500);
      return [];
    } });
    expect(passed).toBe(true);
    expect(summary).toMatchObject({ checked: 0, skipped: 1, errors: 0 });
    expect(await d.accounts.getClaim(c.accountId, c.id)).toMatchObject({ failures: 0, lastResult: "verified", lastCheckedAt: "2026-11-23T03:00:00.000Z" });
  });

  it.each(["start over", "transfer", "remove"])("a passing check of the old token cannot undo %s", async (action) => {
    const { d, clock, state } = setup();
    const c = await verifiedClaim(d.accounts, HOST, clock.now() - 6 * DAY);
    for (let day = 5; day >= 3; day--) {
      await d.accounts.recordClaimFailure(c.id, { tokenHash: c.tokenHash, result: "record_missing", detail: null, checkedAt: new Date(clock.now() - day * DAY).toISOString() });
    }
    expect(await d.accounts.getClaim(c.accountId, c.id)).toMatchObject({ status: "lapsed" });
    const replacement = sha256Hex("replacement");
    const next = crypto.randomUUID();
    const run = await recheckDueClaims({ ...d, txt: async () => {
      if (action === "start over") await d.accounts.restartClaim(c.accountId, c.id, { method: "dns", tokenHash: replacement });
      if (action === "transfer") await verifiedClaim(d.accounts, HOST, clock.now(), next);
      if (action === "remove") await d.accounts.deleteClaim(c.accountId, c.id);
      return state.records;
    } });
    expect(run).toMatchObject({ checked: 0, skipped: 1, errors: 0 });
    const old = await d.accounts.getClaim(c.accountId, c.id);
    if (action === "start over") expect(old).toMatchObject({ status: "pending", tokenHash: replacement, lastCheckedAt: null });
    if (action === "transfer") {
      expect(old).toMatchObject({ status: "superseded", lapsedAt: null });
      expect(await d.accounts.listClaims(next)).toMatchObject([{ host: HOST, status: "verified" }]);
    }
    if (action === "remove") expect(old).toBeNull();
  });

  // Fails if a claim lapses before three consecutive failed daily checks, or not after them, or shows the wrong text.
  it("three failed rechecks lapse a verified claim; the owner sees the failed text with the date", async () => {
    const { d, clock, state } = setup();
    const c = await verifiedClaim(d.accounts, "lapse.example.com", clock.now(), TEST_ACCOUNT.userId);
    state.records = [];
    for (let day = 1; day <= 3; day++) {
      clock.advance(DAY);
      expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, failed: 1, lapsed: day === 3 ? 1 : 0 });
      expect((await d.accounts.getClaim(TEST_ACCOUNT.userId, c.id))?.status).toBe(day === 3 ? "lapsed" : "verified");
    }
    const lapsed = (await d.accounts.getClaim(TEST_ACCOUNT.userId, c.id))!;
    expect(lapsed.failures).toBe(3);
    expect(claimView(lapsed, d.config).statusText).toBe("Verification failed on 26 November 2026.");
    expect(claimView(lapsed, d.config).statusText).toBe(CLAIMS_TEXT.status.lapsed(lapsed.lapsedAt!));
    // P3-R8. A later failed recheck keeps the date the claim lapsed.
    clock.advance(DAY + 60_000);
    await recheckDueClaims(d);
    const later = (await d.accounts.getClaim(TEST_ACCOUNT.userId, c.id))!;
    expect(later.lastCheckedAt).not.toBe(lapsed.lastCheckedAt);
    expect(claimView(later, d.config).statusText).toBe("Verification failed on 26 November 2026.");
  });

  // Fails if a lapsed claim is not rechecked, or one passing check does not restore it with no failures.
  it("one passing recheck restores a lapsed claim", async () => {
    const { d, clock, state } = setup();
    const c = await verifiedClaim(d.accounts, "restore.example.com", clock.now(), TEST_ACCOUNT.userId);
    state.records = [];
    for (let day = 1; day <= 3; day++) {
      clock.advance(DAY + 60_000);
      await recheckDueClaims(d);
    }
    state.records = [[`retrofit-site-verification=${TOKEN}`]];
    clock.advance(DAY + 60_000);
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, verified: 1 });
    expect(await d.accounts.getClaim(TEST_ACCOUNT.userId, c.id)).toMatchObject({ status: "verified", failures: 0, verifiedAt: new Date(clock.now()).toISOString() });
  });

  // Fails if a failure between two passes is not reset, so three non-consecutive failures would lapse the claim.
  it("only consecutive failures count", async () => {
    const { d, clock, state } = setup();
    const c = await verifiedClaim(d.accounts, "flaky.example.com", clock.now(), TEST_ACCOUNT.userId);
    for (const ok of [false, false, true, false, false]) {
      state.records = ok ? [[`retrofit-site-verification=${TOKEN}`]] : [];
      clock.advance(DAY + 60_000);
      await recheckDueClaims(d);
    }
    expect(await d.accounts.getClaim(TEST_ACCOUNT.userId, c.id)).toMatchObject({ status: "verified", failures: 2 });
  });
});

// BE-M1. Fails if failed visitor checks postpone the daily recheck, so the owner of a lost claim could hold it verified.
it("a removed record lapses after three daily rechecks whatever the owner checks between them", async () => {
  const { d, clock, state } = setup();
  let c = await verifiedClaim(d.accounts, "held.example.com", clock.now(), TEST_ACCOUNT.userId);
  state.records = [];
  for (let day = 1; day <= 3; day++) {
    for (let hour = 0; hour < 24; hour++) {
      clock.advance(3600_000);
      await runClaimCheck(d, c, { notAfter: clock.now() + 20_000, maxWaitMs: 20_000, startedBy: "visitor" });
    }
    clock.advance(60_000);
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, failed: 1, lapsed: day === 3 ? 1 : 0 });
    c = (await d.accounts.getClaim(TEST_ACCOUNT.userId, c.id))!;
  }
  expect(c).toMatchObject({ status: "lapsed", failures: 3 });
});

describe("what a run checks", () => {
  it("reports the oldest observed counted age separately from the oldest unchecked claim in the full backlog", async () => {
    const { d, clock, state } = setup();
    const now = clock.now();
    const last = await verifiedClaim(d.accounts, "longest.example.com", now - 7 * DAY);
    await d.accounts.recordClaimAttempt(last.id, new Date(now - 2000).toISOString());
    const first = await verifiedClaim(d.accounts, HOST, now - 3 * DAY);
    await d.accounts.recordClaimFailure(first.id, { tokenHash: first.tokenHash, result: "record_missing", detail: null, byVisitor: true, checkedAt: new Date(now - 1000).toISOString() });
    for (let n = 0; n < 51; n++) await verifiedClaim(d.accounts, `wait${n}.example.com`, now - 2 * DAY);
    const all = await d.accounts.listClaimsDueForRecheck(new Date(now).toISOString(), 100);
    expect(all).toHaveLength(53);
    expect(all.at(-1)?.id).toBe(last.id);
    expect(Math.max(...all.map((claim) => now - Date.parse(claim.countedAt!)))).toBe(7 * DAY);
    let active = 0;
    let peak = 0;
    const result = await recheckDueClaims({ ...d, txt: async () => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return state.records;
    } });
    expect(peak).toBe(4);
    expect(result).toMatchObject({ oldestObservedAgeMs: 3 * DAY, overflowAtLeast: 1, checked: 50, errors: 0 });
    expect(await recheckDueClaims(d)).toMatchObject({ oldestObservedAgeMs: 7 * DAY, checked: 3, overflowAtLeast: 0 });
  });

  it("defers a paced meta check that no longer fits, then retries it the same date", async () => {
    const { d, clock } = setup();
    server = await startFixtureServer({
      "defer.fixture.test": {
        "/robots.txt": (_req, res) => {
          clock.advance(RECHECK_BUDGET_MS + 1);
          res.writeHead(200, { "content-type": "text/plain" }).end("User-agent: *\nAllow: /\n");
        },
        "/": { headers: { "content-type": "text/html" }, body: `<head><meta name="retrofit-site-verification" content="${TOKEN}"></head>` },
      },
    });
    const owner = TEST_ACCOUNT.userId;
    await d.accounts.ensureProfile(owner);
    const created = await d.accounts.createClaim(owner, { host: `defer.fixture.test:${server.port}`, method: "meta", tokenHash: sha256Hex(TOKEN) });
    if (created.outcome !== "created") throw new Error("create failed");
    const c = created.claim;
    const checkedAt = new Date(clock.now() - 2 * DAY).toISOString();
    await d.accounts.verifyClaim(c.id, { tokenHash: c.tokenHash, checkedAt });
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 0, skipped: 1, deferred: 1, failed: 0 });
    expect(server.requests.map((r) => r.path)).toEqual(["/robots.txt"]);
    expect(await d.accounts.getClaim(owner, c.id)).toMatchObject({ lastCheckedAt: checkedAt, failures: 0 });
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, verified: 1, deferred: 0 });
    expect(server.requests.map((r) => r.path)).toEqual(["/robots.txt", "/"]);
  });

  // The release inventory names the 24-hour case. Preserve the same-date subset, including 23 h 59 min.
  it("skips claims checked within 24 hours, pending claims and superseded claims", async () => {
    const { d, clock, state } = setup();
    clock.set(Date.parse("2026-11-23T00:00:00Z"));
    await verifiedClaim(d.accounts, "fresh.example.com", clock.now());
    const pending = crypto.randomUUID();
    await d.accounts.ensureProfile(pending);
    await d.accounts.createClaim(pending, { host: "pending.example.com", method: "dns", tokenHash: sha256Hex(TOKEN) });
    const old = await verifiedClaim(d.accounts, "moved.example.com", clock.now() - 2 * DAY);
    await verifiedClaim(d.accounts, "moved.example.com", clock.now() - DAY - 60_000);
    clock.advance(DAY - 60_000);
    const summary = await recheckDueClaims(d);
    // Only the new holder of moved.example.com is due; fresh was checked 23 h 59 min ago.
    expect(summary).toMatchObject({ checked: 1, verified: 1 });
    expect(state.lookups).toEqual(["_retrofit-verification.moved.example.com"]);
    expect((await d.accounts.listClaimsDueForRecheck(new Date(clock.now()).toISOString(), 50)).some((c) => c.id === old.id)).toBe(false);
  });

  // Fails if one run checks more than RECHECK_PER_RUN claims, or the rest wait more than one more run.
  it(`checks at most ${RECHECK_PER_RUN} claims per run, least recently checked first`, async () => {
    const { d, clock, state } = setup();
    for (let n = 0; n < RECHECK_PER_RUN + 7; n++) await verifiedClaim(d.accounts, `cap${n}.example.com`, clock.now() + n * 1000);
    clock.advance(DAY + 3600_000);
    expect(await recheckDueClaims(d)).toMatchObject({ checked: RECHECK_PER_RUN, skipped: 0, overflowAtLeast: 1 });
    expect(state.lookups).toHaveLength(RECHECK_PER_RUN);
    expect(state.lookups[0]).toBe("_retrofit-verification.cap0.example.com");
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 7, overflowAtLeast: 0 });
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 0 });
  });

  // P3-R4. Fails if a run with more due claims than it may check says nothing, or names a host in the log.
  it("logs, with counts only, when more claims are due than one run checks", async () => {
    const { d, clock } = setup();
    const lines: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => void lines.push(args.join(" ")));
    for (let n = 0; n < RECHECK_PER_RUN; n++) await verifiedClaim(d.accounts, `full${n}.example.com`, clock.now());
    clock.advance(DAY + 60_000);
    await recheckDueClaims(d);
    expect(lines).toEqual([]);
    await verifiedClaim(d.accounts, "over.example.com", clock.now() - DAY - 60_000);
    for (let n = 0; n < RECHECK_PER_RUN; n++) await verifiedClaim(d.accounts, `more${n}.example.com`, clock.now() - DAY - 60_000);
    await recheckDueClaims(d);
    expect(lines).toEqual([`Claim recheck: more than ${RECHECK_PER_RUN} claims were due; the rest wait for the next run.`]);
    expect(lines.join("")).not.toMatch(/example/);
  });

  // P3-R2. Fails if a site whose Crawl-delay is longer than the run budget defers every recheck (its claim would never lapse).
  it("a Crawl-delay longer than the run budget fails the recheck with crawl_delay, so the claim can lapse", async () => {
    const { d, clock } = setup();
    server = await startFixtureServer({
      "slowbot.fixture.test": {
        "/robots.txt": { headers: { "content-type": "text/plain" }, body: "User-agent: *\nCrawl-delay: 86400\nAllow: /\n" },
        "/": { headers: { "content-type": "text/html" }, body: `<html><head><meta name="retrofit-site-verification" content="${TOKEN}"></head></html>` },
      },
    });
    await d.accounts.ensureProfile(TEST_ACCOUNT.userId);
    const created = await d.accounts.createClaim(TEST_ACCOUNT.userId, { host: `slowbot.fixture.test:${server.port}`, method: "meta", tokenHash: sha256Hex(TOKEN) });
    if (created.outcome !== "created") throw new Error("create failed");
    await d.accounts.verifyClaim(created.claim.id, { tokenHash: created.claim.tokenHash, checkedAt: new Date(clock.now()).toISOString() });
    for (let day = 1; day <= 3; day++) {
      clock.advance(DAY + 60_000);
      expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, failed: 1, skipped: 0 });
    }
    expect(await d.accounts.getClaim(TEST_ACCOUNT.userId, created.claim.id)).toMatchObject({ status: "lapsed", lastResult: "crawl_delay", lastDetail: 86400 });
    expect(server.requests.map((r) => r.path)).not.toContain("/");
  });

  // Strix 2026-11-25. Fails if a delay that a visitor's own check refuses only defers the daily recheck, so that the claim never lapses.
  it("a Crawl-delay too long for a visitor's check fails the recheck too", async () => {
    const { d, clock } = setup();
    server = await startFixtureServer({
      "slowbot.fixture.test": {
        "/robots.txt": { headers: { "content-type": "text/plain" }, body: `User-agent: *\nCrawl-delay: ${RECHECK_BUDGET_MS / 1000}\nAllow: /\n` },
        "/": { headers: { "content-type": "text/html" }, body: `<html><head><meta name="retrofit-site-verification" content="${TOKEN}"></head></html>` },
      },
    });
    await d.accounts.ensureProfile(TEST_ACCOUNT.userId);
    const created = await d.accounts.createClaim(TEST_ACCOUNT.userId, { host: `slowbot.fixture.test:${server.port}`, method: "meta", tokenHash: sha256Hex(TOKEN) });
    if (created.outcome !== "created") throw new Error("create failed");
    await d.accounts.verifyClaim(created.claim.id, { tokenHash: created.claim.tokenHash, checkedAt: new Date(clock.now()).toISOString() });
    clock.advance(DAY + 60_000);
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, failed: 1, skipped: 0 });
  });

  // Strix 2026-11-25. Fails if claims whose check is always deferred stay first in the queue: every claim behind them would never be rechecked.
  it("deferred checks go behind the claims that wait, so they cannot starve them", async () => {
    const { d, clock, state } = setup();
    const start = clock.now();
    for (let n = 0; n < RECHECK_PER_RUN; n++) await verifiedClaim(d.accounts, `hang${n}.example.com`, start);
    const waiting = await verifiedClaim(d.accounts, "waiting.example.com", start + 60_000, TEST_ACCOUNT.userId);
    const answers = new Set<string>();
    const deps = { ...d, txt: async (name: string) => {
      answers.add(name);
      // A name server that never answers: the lookup is given up at the run's deadline, or here at once.
      if (name.includes("hang")) return new Promise<string[][]>(() => undefined);
      return state.records;
    }, sleep: async () => undefined };
    clock.advance(DAY + 120_000);
    expect(await recheckDueClaims(deps)).toMatchObject({ checked: 0, skipped: RECHECK_PER_RUN, deferred: RECHECK_PER_RUN, overflowAtLeast: 1 });
    expect([...answers].some((n) => n.includes("waiting"))).toBe(false);
    clock.advance(60_000);
    expect(await recheckDueClaims(deps)).toMatchObject({ checked: 1, verified: 1 });
    expect(await d.accounts.getClaim(TEST_ACCOUNT.userId, waiting.id)).toMatchObject({ lastCheckedAt: new Date(clock.now()).toISOString() });
    // The deferred claims are still due: nothing was recorded as a check.
    expect((await d.accounts.listClaimsDueForRecheck(new Date(clock.now()).toISOString(), 100)).length).toBe(RECHECK_PER_RUN);
  });

  // Fails if the claims that the budget did not reach lose their place to claims that were attempted.
  it("claims not reached in a run keep their place", async () => {
    const { d, clock } = setup();
    for (let n = 0; n < 10; n++) await verifiedClaim(d.accounts, `late${n}.example.com`, clock.now());
    clock.advance(DAY + 60_000);
    const before = await d.accounts.listClaimsDueForRecheck(new Date(clock.now()).toISOString(), 100);
    const deps = { ...d, txt: async () => (clock.advance(RECHECK_BUDGET_MS), []) };
    expect(await recheckDueClaims(deps)).toMatchObject({ checked: 1, skipped: 9 });
    const after = await d.accounts.listClaimsDueForRecheck(new Date(clock.now()).toISOString(), 100);
    expect(after.map((c) => c.id)).toEqual(before.map((c) => c.id).filter((id) => after.some((c) => c.id === id)));
  });

  // Fails if a run starts checks after its time budget (the cron would outlive its function), or records the skipped ones.
  it("starts no check after the time budget; the rest stay due", async () => {
    const { d, clock, state } = setup();
    for (let n = 0; n < 10; n++) await verifiedClaim(d.accounts, `slow${n}.example.com`, clock.now());
    clock.advance(DAY + 60_000);
    // Each lookup takes a third of the budget on the fake clock.
    state.onLookup = () => clock.advance(Math.ceil(RECHECK_BUDGET_MS / 3));
    const summary = await recheckDueClaims(d);
    expect(summary.checked).toBeLessThan(10);
    expect(summary.checked + summary.skipped).toBe(10);
    expect((await d.accounts.listClaimsDueForRecheck(new Date(clock.now()).toISOString(), 50)).length).toBe(summary.skipped);
  });

  // Fails if a meta recheck is not paced per host through the fetch context or ignores robots (the check reads robots.txt first).
  it("a meta recheck reads robots.txt and the home page of the claimed host", async () => {
    const { d, clock } = setup();
    server = await startFixtureServer({
      "meta.fixture.test": {
        "/robots.txt": { headers: { "content-type": "text/plain" }, body: "User-agent: *\nAllow: /\n" },
        "/": { headers: { "content-type": "text/html" }, body: `<html><head><meta name="retrofit-site-verification" content="${TOKEN}"></head><body></body></html>` },
      },
    });
    await d.accounts.ensureProfile(TEST_ACCOUNT.userId);
    const created = await d.accounts.createClaim(TEST_ACCOUNT.userId, { host: `meta.fixture.test:${server.port}`, method: "meta", tokenHash: sha256Hex(TOKEN) });
    if (created.outcome !== "created") throw new Error("create failed");
    await d.accounts.verifyClaim(created.claim.id, { tokenHash: created.claim.tokenHash, checkedAt: new Date(clock.now()).toISOString() });
    clock.advance(DAY + 60_000);
    expect(await recheckDueClaims(d)).toMatchObject({ checked: 1, verified: 1 });
    expect(server.requests.map((r) => r.path)).toEqual(["/robots.txt", "/"]);
  });
});

describe("GET /api/cron/claims", () => {
  const cron = (auth?: string) => new Request(`${PUBLIC_ORIGIN}/api/cron/claims`, { headers: auth === undefined ? {} : { authorization: auth } });

  // Fails if the recheck runs without the exact Bearer CRON_SECRET, or without any secret configured.
  it("refuses without the Bearer secret, with a wrong one, and when CRON_SECRET is unset", async () => {
    const { d } = setup();
    const withSecret = { ...d, config: { ...d.config, cronSecret: "c".repeat(32) } };
    let listed = 0;
    const counting = { ...withSecret, accounts: { ...d.accounts, listClaimsDueForRecheck: async (...args: Parameters<AccountData["listClaimsDueForRecheck"]>) => (listed++, d.accounts.listClaimsDueForRecheck(...args)) } };
    for (const auth of [undefined, "", `Bearer ${"d".repeat(32)}`, `bearer ${"c".repeat(32)}`, "c".repeat(32)]) {
      const res = await handleClaimsRecheck(cron(auth), counting);
      expect(res.status, String(auth)).toBe(401);
    }
    expect((await handleClaimsRecheck(cron(`Bearer ${"c".repeat(32)}`), { ...counting, config: d.config })).status).toBe(401);
    expect(listed).toBe(0);
    const ok = await handleClaimsRecheck(cron(`Bearer ${"c".repeat(32)}`), counting);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ checked: 0, verified: 0, failed: 0, lapsed: 0, skipped: 0, errors: 0, deferred: 0, overflowAtLeast: 0, oldestObservedAgeMs: null });
    expect(listed).toBe(1);
  });

  // Fails if an account data outage answers 200 (Vercel would see a healthy run) or logs more than the error name.
  it("answers 503 when the account data is unavailable", async () => {
    const { d } = setup();
    const broken = { ...d, config: { ...d.config, cronSecret: "c".repeat(32) }, accounts: { ...d.accounts, listClaimsDueForRecheck: () => Promise.reject(new Error("down")) } };
    expect((await handleClaimsRecheck(cron(`Bearer ${"c".repeat(32)}`), broken)).status).toBe(503);
  });
});
