import { afterEach, expect, it, vi } from "vitest";
import { addAccountAnalyses, listAccountAnalyses, setAccountAnalysisHost } from "@/lib/analysis/account-list";
import { attachVisitorAnalyses, indexAccountAnalyses, indexVisitorAnalysis } from "@/lib/analysis/owner";
import { analysisKey, EXPIRED_GRACE_S, getAnalysis, readAnalysisView, type Analysis } from "@/lib/analysis/record";
import { handleSaveReport } from "@/lib/api/saved-reports";
import { claimOptions, CLAIM_RECENT_ANALYSES } from "@/lib/claims/sources";
import { sha256Hex } from "@/lib/security/tokens";
import type { Snapshot } from "@/lib/snapshot/types";
import type { Store } from "@/lib/store/types";
import { accountCookie, fakeClock, OTHER_ACCOUNT, postRequest, storeAnalysis, TEST_ACCOUNT, testDeps, type TestDeps } from "../helpers/server-deps";

const visitor = "a".repeat(32);
const ownerHash = sha256Hex(visitor);
const account = TEST_ACCOUNT.userId;
const listKey = `account-analyses:${account}`;
const grace = EXPIRED_GRACE_S * 1000;

afterEach(() => vi.restoreAllMocks());

async function indexed(d: TestDeps, site: string, fields: Partial<Analysis> = {}) {
  const analysis = await storeAnalysis(d, { inputOrigin: `https://${site}.example.test`, ownerHash, ...fields });
  await indexVisitorAnalysis(d, ownerHash, analysis.id);
  return analysis;
}

it("repairs a failed list write without attaching again, renewing the record or writing on a no-op repeat", async () => {
  const clock = fakeClock();
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  let writes = 0;
  const d = testDeps({ clock: clock.clock, instrument(op, key) {
    if (key === listKey && op !== "get" && ++writes === 1) throw Object.assign(new Error(key), { name: key });
  } });
  await d.accounts.ensureProfile(account);
  const a = await indexed(d, "recover");
  const deadline = d.backing.values.get(analysisKey(a.id))!.expiresAt;
  expect(deadline).toBeLessThan(a.expiresAt + grace);
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(1);
  expect(writes).toBe(1);
  expect(log).toHaveBeenCalledTimes(1);
  expect.soft(JSON.stringify(log.mock.calls)).not.toContain(account);
  const stored = { ...a, version: 2, accountId: account };
  expect(await getAnalysis(d.store, a.id)).toEqual(stored);
  expect(await listAccountAnalyses(d, account, 50)).toEqual([]);
  await d.accounts.ensureProfile(OTHER_ACCOUNT.userId);
  expect(await attachVisitorAnalyses(d, ownerHash, OTHER_ACCOUNT.userId)).toBe(0);
  expect(await listAccountAnalyses(d, OTHER_ACCOUNT.userId, 50)).toEqual([]);

  clock.advance(1000);
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(0);
  expect(await listAccountAnalyses(d, account, 50)).toEqual([{ id: a.id, host: "recover.example.test", keptUntil: a.expiresAt + grace }]);
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(0);
  expect(writes).toBe(2);
  expect(await getAnalysis(d.store, a.id)).toEqual(stored);
  expect(d.backing.values.get(analysisKey(a.id))?.expiresAt).toBe(deadline);
});

it("recovers a lost ownership reply on the next sign-in without claiming another write", async () => {
  const d = testDeps();
  await d.accounts.ensureProfile(account);
  const a = await indexed(d, "uncertain");
  const b = await indexed(d, "confirmed");
  let lost = 0;
  const store: Store = { ...d.store, async attachAnalysis(expected, accountId, keptUntil) {
    const written = await d.store.attachAnalysis(expected, accountId, keptUntil);
    if (written && expected.id === a.id) {
      lost++;
      throw new Error("reply lost");
    }
    return written;
  } };
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(await attachVisitorAnalyses({ ...d, store }, ownerHash, account)).toBe(1);
  expect(lost).toBe(1);
  expect(log).toHaveBeenCalledTimes(1);
  expect((await listAccountAnalyses(d, account, 50)).map(row => row.id)).toEqual([b.id]);
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(0);
  expect((await listAccountAnalyses(d, account, 50)).map(row => row.id)).toEqual([b.id, a.id]);
  expect(await getAnalysis(d.store, a.id)).toEqual({ ...a, accountId: account, version: 2 });
});

it("merges around a concurrent correction and new entry, with repairs oldest and fresh attachments newest", async () => {
  const d = testDeps();
  const first = await indexed(d, "first", { accountId: account });
  const second = await indexed(d, "second", { accountId: account });
  const listed = await indexed(d, "typed", { accountId: account });
  await indexAccountAnalyses(d, account, [listed]);
  const a = await indexed(d, "a");
  const b = await indexed(d, "b");
  const concurrent = await storeAnalysis(d, { inputOrigin: "https://concurrent.example.test", accountId: account });
  let changed = false;
  const store: Store = { ...d.store, async get<T>(key: string) {
    const row = await d.store.get<T>(key);
    if (key === listKey && !changed) {
      changed = true;
      await setAccountAnalysisHost(d.store, account, listed.id, "final.example.test", 3600);
      await indexAccountAnalyses(d, account, [concurrent]);
    }
    return row;
  } };
  expect(await attachVisitorAnalyses({ ...d, store }, ownerHash, account)).toBe(2);
  expect(changed).toBe(true);
  const rows = await listAccountAnalyses(d, account, 50);
  expect(rows.map(x => x.id)).toEqual([b.id, a.id, concurrent.id, listed.id, second.id, first.id]);
  expect(rows[3]?.host).toBe("final.example.test");
});

it("fills a free position with the most recent missing entry and never evicts current choices for repairs", async () => {
  const d = testDeps({ clock: fakeClock().clock });
  await indexed(d, "old", { accountId: account });
  const last = await indexed(d, "last", { accountId: account });
  const entries = Array.from({ length: 49 }, (_, n) => ({
    id: n.toString(16).padStart(32, "0"), host: `site${n}.example.test`, keptUntil: d.clock() + grace + 1000,
  }));
  await addAccountAnalyses(d.store, account, [...entries, { id: "c".repeat(32), host: "gone.example.test", keptUntil: d.clock() }], 3600);
  const expected = entries.toReversed();
  for (let pass = 0; pass < 2; pass++) {
    expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(0);
    const rows = await listAccountAnalyses(d, account, 50);
    expect(rows.map(x => x.id)).toEqual([...expected.map(x => x.id), last.id]);
    const recent = await listAccountAnalyses(d, account, CLAIM_RECENT_ANALYSES);
    expect(claimOptions(recent, [], [], d.clock()).map(x => x.host)).toEqual(expected.slice(0, 10).map(x => x.host));
  }
});

it("honors the original visitor, ID and stored lifetime, including expiry notices but no expired claims", async () => {
  const clock = fakeClock();
  const d = testDeps({ clock: clock.clock });
  await d.accounts.ensureProfile(account);
  const notice = await indexed(d, "expired", { createdAt: clock.now() - 2 * grace, expiresAt: clock.now() - grace + 537 });
  const gone = await indexed(d, "gone", { createdAt: clock.now() - 2 * grace, expiresAt: clock.now() - grace });
  const foreign = await indexed(d, "foreign", { ownerHash: sha256Hex("other") });
  const wrongId = await indexed(d, "wrong-id");
  await d.store.set(analysisKey(wrongId.id), { ...wrongId, id: foreign.id }, 3600);
  await indexVisitorAnalysis(d, ownerHash, "f".repeat(32));
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(1);
  for (const a of [gone, foreign, wrongId]) expect((await getAnalysis(d.store, a.id))?.accountId).toBeUndefined();
  const expired = (await getAnalysis(d.store, notice.id))!;
  expect((await readAnalysisView(d, expired)).status).toBe("expired");
  const rows = await listAccountAnalyses(d, account, 50);
  expect(rows).toEqual([{ id: notice.id, host: "expired.example.test", keptUntil: clock.now() + 537 }]);
  expect(claimOptions(rows, [], [], d.clock())).toEqual([]);
  clock.advance(537);
  expect(await listAccountAnalyses(d, account, 50)).toEqual([]);
  expect(await getAnalysis(d.store, notice.id)).toBeNull();
});

it("ignores an entry whose stored lifetime ends while the list is being read", async () => {
  const clock = fakeClock();
  const d = testDeps({ clock: clock.clock, instrument(op, key) {
    if (op === "get" && key === listKey) clock.advance(1000);
  } });
  await indexed(d, "old", { accountId: account, createdAt: clock.now() - 2 * grace, expiresAt: clock.now() - grace + 1000 });
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(0);
  expect(await d.store.get(listKey)).toBeNull();
  await addAccountAnalyses(d.store, account, [{ id: "c".repeat(32), host: "late.example.test", keptUntil: clock.now() + 1000 }], 3600);
  expect(await listAccountAnalyses(d, account, 50)).toEqual([]);
});

it("leaves an unindexed report anonymous and allows explicit save only with the original browser and the rendered session", async () => {
  const d = testDeps();
  const session = await accountCookie(d);
  const a = await storeAnalysis(d, {
    inputOrigin: "https://known.example.test", ownerHash, readyAt: d.clock(),
    snapshot: { host: "known.example.test" } as Snapshot, score: { score: 62 },
  });
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(0);
  expect(await listAccountAnalyses(d, account, 50)).toEqual([]);
  const save = (cookie: string, renderedCookie = cookie) => handleSaveReport(postRequest("/api/account/reports", { analysisId: a.id }, { cookie, renderedCookie }), d);
  expect((await save(session)).status).toBe(404);
  const browser = `retrofit_visitor=${visitor}; ${session}`;
  expect((await save(browser, await accountCookie(d, OTHER_ACCOUNT))).status).toBe(409);
  expect((await save(browser)).status).toBe(200);
  expect((await d.accounts.listSavedReports(account)).map(x => x.host)).toEqual(["known.example.test"]);
  expect((await getAnalysis(d.store, a.id))?.accountId).toBeUndefined();
});

it("rechecks the winning copy after each conflict, stops after three attempts and never moves another account's record", async () => {
  const d = testDeps();
  await d.accounts.ensureProfile(account);
  await d.accounts.ensureProfile(OTHER_ACCOUNT.userId);
  const joined = await indexed(d, "joined");
  const busy = await indexed(d, "busy");
  const taken = await indexed(d, "taken");
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  let busyWrites = 0;
  const store: Store = { ...d.store, async get<T>(key: string) {
    const row = await d.store.get<T>(key);
    if (key === analysisKey(joined.id) && (row as Analysis).version === 1) {
      await d.store.set(key, { ...joined, version: 2, snapshot: { host: "final.example.test" } }, 3600);
    }
    if (key === analysisKey(busy.id)) await d.store.set(key, { ...busy, version: 2 + busyWrites++ }, 3600);
    if (key === analysisKey(taken.id)) await d.store.set(key, { ...taken, version: 2, accountId: OTHER_ACCOUNT.userId }, 3600);
    return row;
  } };
  expect(await attachVisitorAnalyses({ ...d, store }, ownerHash, account)).toBe(1);
  expect(busyWrites).toBe(3);
  expect(await getAnalysis(d.store, joined.id)).toMatchObject({ version: 3, accountId: account, snapshot: { host: "final.example.test" } });
  expect((await getAnalysis(d.store, taken.id))?.accountId).toBe(OTHER_ACCOUNT.userId);
  expect((await getAnalysis(d.store, busy.id))?.accountId).toBeUndefined();
  expect(await listAccountAnalyses(d, account, 50)).toMatchObject([{ id: joined.id, host: "final.example.test" }]);
  expect(log).toHaveBeenCalledTimes(1);
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(1);
});

it("reads at most the last 50 visitor positions, once per valid ID", async () => {
  const reads: string[] = [];
  const d = testDeps({ instrument(op, key) {
    if (op === "get" && key.startsWith("analysis:")) reads.push(key);
  } });
  await d.accounts.ensureProfile(account);
  const old = await indexed(d, "outside");
  const recent = await indexed(d, "recent");
  const ids = [old.id, "invalid", ...Array<string>(49).fill(recent.id)];
  await d.store.set(`visitor-analyses:${ownerHash}`, { version: 3, ids }, 3600);
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(1);
  expect(reads).toEqual([analysisKey(recent.id)]);
  expect((await getAnalysis(d.store, old.id))?.accountId).toBeUndefined();
  expect((await listAccountAnalyses(d, account, 50)).map(row => row.id)).toEqual([recent.id]);
});

it("does not add the time in transit to the original expiry notice", async () => {
  const clock = fakeClock();
  const d = testDeps({ clock: clock.clock, instrument(op) {
    if (op === "attachAnalysis") clock.advance(250);
  } });
  await d.accounts.ensureProfile(account);
  const a = await indexed(d, "delayed", { expiresAt: clock.now() - grace + 537 });
  expect(await attachVisitorAnalyses(d, ownerHash, account)).toBe(1);
  expect(clock.now()).toBe(a.expiresAt + grace - 287);
  expect((await getAnalysis(d.store, a.id))?.accountId).toBe(account);
  clock.advance(287);
  expect(await getAnalysis(d.store, a.id)).toBeNull();
});
