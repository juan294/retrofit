import { expect, it, vi } from "vitest";
import { accountCookie, fakeClock, OTHER_ACCOUNT, postRequest, testDeps, type TestDeps } from "../helpers/server-deps";
import { HOST, listedAnalysis, OWNER, publishDirect, snapshotOf, verifiedClaim } from "./setup";
import { handlePublish } from "@/lib/api/publish";
import { publishSource } from "@/lib/publish/publish";
import { analysisKey, getAnalysis } from "@/lib/analysis/record";
import { jobKey } from "@/lib/crawl/jobs";
import { countReads } from "@/lib/store/counting";

const fetched = "2026-12-20T01:00:00.000Z";
const firstId = "a".repeat(32);
const winnerId = "b".repeat(32);

async function tied(d: TestDeps) {
  // Entries are newest first. Neither list label matches the scored host.
  await listedAnalysis(d, { snapshot: snapshotOf(HOST, fetched, "older entry"), listedHost: "one.example.net", over: { id: firstId } });
  await listedAnalysis(d, { snapshot: snapshotOf(HOST, fetched, "first tie"), listedHost: "two.example.net", over: { id: winnerId } });
  await listedAnalysis(d, { snapshot: snapshotOf("away.example.org", "2026-12-21T02:00:00.000Z"), listedHost: HOST });
}

it("uses the first tie on the actual redirect host even when the list labels disagree", async () => {
  const d = testDeps();
  await tied(d);
  const { analysis } = await publishSource(d, OWNER, HOST);
  expect(analysis?.id).toBe(winnerId);
  expect(analysis?.snapshot.pages[0]?.text).toBe("first tie");
  expect(analysis?.score).toMatchObject({ host: HOST, fetchedAt: fetched, scoreVersion: "score/v2" });
});

it.each([1, 10, 50])("reads one full winner when publishing from %i live reports", async n => {
  const d = testDeps();
  const cookie = await accountCookie(d);
  await verifiedClaim(d);
  for (let i = 0; i < n; i++) await listedAnalysis(d, { snapshot: snapshotOf(HOST, fetched, `record ${i}`) });
  const meter = countReads(d.store, key => key.startsWith("analysis:"));
  let accountCalls = 0;
  const accounts = new Proxy(d.accounts, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => { accountCalls++; return value.apply(target, args); };
    },
  });
  const response = await handlePublish(postRequest("/api/publish", { host: HOST }, { cookie }), { ...d, accounts, store: meter.store });
  expect(response.status).toBe(200);
  expect(meter.operations() + accountCalls).toBe(n === 1 ? 8 : 9);
  expect(meter.reads()).toBe(1);
});

it.each(["partial", "order", "version", "expiry"] as const)("returns to the full records once after %s drift", async change => {
  const d = testDeps();
  await tied(d);
  const read = d.store.analysisCandidates;
  vi.spyOn(d.store, "analysisCandidates").mockImplementationOnce(async (owner, ids) => {
    const all = await read(owner, ids);
    if (change === "partial") return all.slice(0, 1);
    if (change === "order") return all.reverse();
    return all.map(row => row.id !== winnerId ? row : { ...row, ...(change === "expiry"
      ? { expiresAt: row.expiresAt + 1 } : { version: row.version + 1 }) });
  });
  const meter = countReads(d.store, key => key.startsWith("analysis:"));
  expect((await publishSource({ ...d, store: meter.store }, OWNER, HOST)).analysis?.id).toBe(winnerId);
  expect(meter.reads()).toBe(change === "partial" || change === "order" ? 3 : 4);
});

it.each(["expired", "foreign", "failed home"])("rejects a shortlisted record that is now %s", async change => {
  const d = testDeps();
  await tied(d);
  const read = d.store.analysisCandidates;
  vi.spyOn(d.store, "analysisCandidates").mockImplementationOnce(async (owner, ids) => {
    const rows = await read(owner, ids);
    const original = (await getAnalysis(d.store, winnerId))!;
    const changed = { ...original, version: original.version + 1 };
    if (change === "expired") changed.expiresAt = d.clock();
    if (change === "foreign") {
      await d.accounts.ensureProfile(OTHER_ACCOUNT.userId);
      changed.accountId = OTHER_ACCOUNT.userId;
    }
    if (change === "failed home") changed.snapshot!.pages[0]!.status = 503;
    await d.store.set(analysisKey(winnerId), changed, 600);
    return rows;
  });
  expect((await publishSource(d, OWNER, HOST)).analysis?.id).toBe(firstId);
});

it("resolves joined reports and legacy copies without a home status, ignoring an invalid date", async () => {
  const d = testDeps();
  await tied(d);
  const legacy = snapshotOf(HOST, "2026-12-22T00:00:00Z");
  Reflect.deleteProperty(legacy.pages[0]!, "status");
  const existing = await listedAnalysis(d, { snapshot: legacy });
  await listedAnalysis(d, { snapshot: snapshotOf(HOST, fetched), over: { snapshot: snapshotOf(HOST, "unknown") } });
  expect((await publishSource(d, OWNER, HOST)).analysis?.id).toBe(existing.id);
  const joined = await listedAnalysis(d, { over: { jobId: "source", privateHops: 0 } });
  await d.store.set(jobKey("source"), { id: "source", status: "joined", joinedTo: "dest" }, 60);
  const snapshot = snapshotOf(HOST, "2026-12-23T00:00:00Z");
  await d.store.set(jobKey("dest"), { id: "dest", status: "ready", snapshot, score: { score: 62 }, updatedAt: d.clock() }, 60);
  expect((await publishSource(d, OWNER, HOST)).analysis?.id).toBe(joined.id);
});

it("preserves the published site when the shortlist is unavailable", async () => {
  const d = testDeps();
  const cookie = await accountCookie(d);
  await verifiedClaim(d);
  await publishDirect(d, snapshotOf(HOST, "2026-12-01T00:00:00Z"));
  const before = await d.accounts.getPublicSnapshot(HOST);
  await tied(d);
  vi.spyOn(d.store, "analysisCandidates").mockRejectedValueOnce(new Error("offline"));
  expect((await handlePublish(postRequest("/api/publish", { host: HOST }, { cookie }), d)).status).toBe(503);
  expect(await d.accounts.getPublicSnapshot(HOST)).toEqual(before);
});

it.each(["null report", "missing score", "wrong id", "invalid ready time", "unscored"])("checks a newer %s before replacing a live publication", async kind => {
  const d = testDeps();
  const cookie = await accountCookie(d);
  await verifiedClaim(d);
  await publishDirect(d, snapshotOf(HOST, "2026-12-01T00:00:00Z", "previous"));
  const before = await d.accounts.getPublicSnapshot(HOST);
  await listedAnalysis(d, { snapshot: snapshotOf("away.example.org", fetched) });
  const a = await listedAnalysis(d, { snapshot: snapshotOf(HOST, fetched, "replacement") });
  const invalid = kind === "null report" ? { score: null }
    : kind === "missing score" ? { score: {} }
    : kind === "wrong id" ? { id: firstId }
    : kind === "invalid ready time" ? { readyAt: null }
    : { score: { score: null } };
  await d.store.set(analysisKey(a.id), { ...a, ...invalid }, 600);
  const response = await handlePublish(postRequest("/api/publish", { host: HOST }, { cookie }), d);
  if (kind === "unscored") {
    expect(response.status).toBe(200);
    expect(await d.accounts.getPublicReport(HOST)).toMatchObject({ fetchedAt: fetched, report: { score: null } });
  } else {
    expect.soft(response.status).toBe(409);
    expect(await d.accounts.getPublicSnapshot(HOST)).toEqual(before);
  }
});

it.each(["scan", "limit"])("keeps the previous publication when the winner expires during the %s", async wait => {
  const clock = fakeClock();
  let delayed = false;
  const d = testDeps({ clock: clock.clock, instrument(op, key) {
    if (!delayed && (wait === "scan" ? op === "get" && key === analysisKey(firstId) : op === "incrementWindow" && key.startsWith("publish:"))) {
      delayed = true;
      clock.advance(100);
    }
  } });
  const cookie = await accountCookie(d);
  await verifiedClaim(d);
  await publishDirect(d, snapshotOf(HOST, "2026-12-01T00:00:00Z", "previous"));
  const before = await d.accounts.getPublicSnapshot(HOST);
  if (wait === "scan") {
    await listedAnalysis(d, { over: { id: firstId, jobId: "pending" } });
    for (let i = 0; i < 4; i++) await listedAnalysis(d, { snapshot: snapshotOf("away.example.org", fetched) });
  }
  await listedAnalysis(d, { snapshot: snapshotOf(HOST, fetched, "replacement"), over: { expiresAt: clock.now() + 10 } });
  const response = await handlePublish(postRequest("/api/publish", { host: HOST }, { cookie }), d);
  expect(delayed).toBe(true);
  expect.soft(response.status).toBe(409);
  expect(await d.accounts.getPublicSnapshot(HOST)).toEqual(before);
});
