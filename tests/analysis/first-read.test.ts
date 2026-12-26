import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { listAccountAnalyses } from "@/lib/analysis/account-list";
import { indexAccountAnalyses } from "@/lib/analysis/owner";
import { createAnalysis, getAnalysis } from "@/lib/analysis/record";
import { handleCreateClaim } from "@/lib/api/claims";
import { handlePublish } from "@/lib/api/publish";
import { handleSaveReport } from "@/lib/api/saved-reports";
import { claimOptions } from "@/lib/claims/sources";
import { jobKey, jobTtl, leaseKey } from "@/lib/crawl/jobs";
import { handlePreviewFile } from "@/lib/preview/artifacts";
import { scoreSnapshot } from "@/lib/score/score";
import { previewRequest } from "../generate/preview-setup";
import { accountCookie, fakeClock, OTHER_ACCOUNT, postRequest, testDeps, type TestDepsOptions } from "../helpers/server-deps";
import { listedAnalysis, OWNER, snapshotOf, verifiedClaim } from "../publish/setup";

const typed = "shop.example.com";
const host = "www.shop.example.com";
const fetchedAt = "2026-11-15T10:20:00.000Z";
const content = { source: `https://${host}/`, fetchedAt, pages: [{ text: "Original read" }] };
const report = { host, scoreVersion: "score/v2", fetchedAt, finalUrl: content.source };

// Each operation starts with a different attached analysis. No status request has followed its join.
async function setup(retained: boolean, instrument?: TestDepsOptions["instrument"]) {
  const clock = fakeClock();
  const contacts: string[] = [];
  const d = testDeps({ clock: clock.clock, instrument, lookup: async name => { contacts.push(name); return []; } });
  const cookie = await accountCookie(d);
  const inputOrigin = `https://${typed}`;
  const source = "a".repeat(32);
  const destination = "b".repeat(32);
  const snapshot = snapshotOf(host, fetchedAt, "Original read");
  const readyAt = clock.now() + 1_000;
  const job = { version: 2, inputOrigin, createdAt: clock.now(), updatedAt: readyAt, destinationHost: host };
  const joined = { ...job, id: source, status: "joined", step: "joined", joinedTo: destination } as const;
  const ttl = jobTtl(d.config);
  await d.store.set(jobKey(destination), { ...job, id: destination, inputOrigin: `https://${host}`, status: "ready", step: "ready", snapshot, score: scoreSnapshot(snapshot) }, ttl);
  let id: string;
  if (retained) {
    // The destination is public only until an analysis waiting for the source joins it.
    const token = await d.store.acquireLease(leaseKey(source), 60);
    if (!token) throw new Error("Missing test lease");
    await d.store.set(jobKey(source), { ...job, id: source, status: "crawling", step: "home", updatedAt: clock.now(), version: 1 }, ttl);
    const analysis = await createAnalysis(d, { accountId: OWNER, ownerHash: "e".repeat(64), inputOrigin, jobId: source });
    id = analysis.id;
    await indexAccountAnalyses(d, OWNER, [analysis]);
    clock.set(readyAt);
    expect(await d.store.finishCrawl(joined, token, ttl)).toBe(true);
    clock.advance(6 * 86_400_000);
    for (const key of [source, destination]) expect(await d.store.get(jobKey(key))).toBeNull();
  } else {
    id = (await listedAnalysis(d, { inputOrigin, over: { jobId: source } })).id;
    await d.store.set(jobKey(source), joined, ttl);
    clock.advance(60_000);
  }
  expect((await getAnalysis(d.store, id))?.snapshot).toBeUndefined();
  const checkCopy = async () => {
    await d.settle();
    expect(d.errors).toEqual([]);
    expect(contacts).toEqual([]);
    expect(await getAnalysis(d.store, id)).toMatchObject({ accountId: OWNER, readyAt, snapshot, score: report });
    expect(await listAccountAnalyses(d, OWNER, 1)).toMatchObject([{ id, host }]);
  };
  return { d, cookie, id, checkCopy };
}

describe.each([
  { scenario: "live legacy job", retained: false },
  { scenario: "private result on day six", retained: true },
])("$scenario", ({ retained }) => {
  const unopened = (instrument?: TestDepsOptions["instrument"]) => setup(retained, instrument);

  it("saves the redirected report on the first read", async () => {
    const { d, cookie, id, checkCopy } = await unopened();
    const saved = await handleSaveReport(postRequest("/api/account/reports", { analysisId: id }, { cookie }), d);
    expect(saved.status).toBe(200);
    expect(await d.accounts.getSavedReport(OWNER, (await saved.json()).id)).toMatchObject({ host, fetchedAt, report });
    await checkCopy();
  });

  it.each(["site-content.json", "bundle.zip"])("serves the redirected %s on the first read", async file => {
    const { d, cookie, id, checkCopy } = await unopened();
    const read = (owner: string) => handlePreviewFile(previewRequest(id, [file], owner), d, id, [file]);
    expect((await read(await accountCookie(d, OTHER_ACCOUNT))).status).toBe(404);
    expect((await getAnalysis(d.store, id))?.snapshot).toBeUndefined();
    const response = await read(cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    if (file === "bundle.zip") {
      const folder = `retrofit-${host}-2026-11-15`;
      expect(response.headers.get("content-disposition")).toBe(`attachment; filename="${folder}.zip"`);
      const script = "import io,sys,zipfile; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); sys.stdout.buffer.write(z.read(sys.argv[1]))";
      const json = execFileSync("python3", ["-I", "-c", script, `${folder}/site/site-content.json`], { input: Buffer.from(await response.arrayBuffer()), encoding: "utf8" });
      expect(JSON.parse(json)).toMatchObject(content);
    } else {
      expect(await response.json()).toMatchObject(content);
    }
    await checkCopy();
  });

  it("publishes the verified destination on the first read despite the old list label", async () => {
    const { d, cookie, checkCopy } = await unopened();
    await verifiedClaim(d, OWNER, host);
    const published = await handlePublish(postRequest("/api/publish", { host }, { cookie }), d);
    expect(published.status).toBe(200);
    expect((await d.accounts.getPublicReport(host))?.report).toMatchObject(report);
    expect((await d.accounts.getPublicSnapshot(host))?.snapshot).toMatchObject(content);
    expect(await d.accounts.getPublicReport(typed)).toBeNull();
    await checkCopy();
  });

  it("blocks a stale claim selection before counting a change and requires the corrected host", async () => {
    const { d, cookie, id, checkCopy } = await unopened();
    const create = (expectedHost: string, owner = cookie) => handleCreateClaim(postRequest("/api/claims", { source: `analysis:${id}`, method: "dns", expectedHost }, { cookie: owner }), d);
    expect((await create(typed, await accountCookie(d, OTHER_ACCOUNT))).status).toBe(404);
    expect((await getAnalysis(d.store, id))?.snapshot).toBeUndefined();
    const stale = await create(typed);
    expect(stale.status).toBe(409);
    const answer = await stale.json();
    expect(answer).toMatchObject({ error: "host_changed", message: expect.stringContaining(host) });
    expect(answer).not.toHaveProperty("token");
    expect(await d.accounts.listClaims(OWNER)).toEqual([]);
    expect([...d.backing.windows.keys()].filter(k => k.startsWith("claim-change:"))).toEqual([]);
    await checkCopy();
    const retry = await create(host);
    expect(retry.status).toBe(201);
    expect(await retry.json()).toMatchObject({ claim: { host, method: "dns" }, token: expect.any(String) });
  });

  it("uses the completed redirect for an older caller that only posts the analysis and method", async () => {
    const { d, cookie, id, checkCopy } = await unopened();
    const created = await handleCreateClaim(postRequest("/api/claims", { source: `analysis:${id}`, method: "meta" }, { cookie }), d);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ claim: { host } });
    await checkCopy();
  });

  it("offers the saved report as a stable claim source if the label correction fails", async () => {
    let dropped = false;
    const { d, cookie, id } = await unopened((op, key) => {
      if (op === "compareAndSet" && key === `account-analyses:${OWNER}`) {
        dropped = true;
        throw new Error("list write failed");
      }
    });
    const create = (source: string, expectedHost: string) => handleCreateClaim(postRequest("/api/claims", { source, expectedHost, method: "dns" }, { cookie }), d);
    const conflict = await create(`analysis:${id}`, typed);
    expect(dropped).toBe(true);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: "host_changed", message: expect.stringContaining("save the report") });
    expect(await d.accounts.listClaims(OWNER)).toEqual([]);
    const saved = await handleSaveReport(postRequest("/api/account/reports", { analysisId: id }, { cookie }), d);
    expect(saved.status).toBe(200);
    const options = claimOptions(await listAccountAnalyses(d, OWNER, 10), await d.accounts.listSavedReports(OWNER), [], d.clock());
    const source = `report:${(await saved.json()).id}`;
    expect(options).toMatchObject([{ host: typed }, { host, value: source }]);
    expect(await (await create(source, host)).json()).toMatchObject({ claim: { host }, token: expect.any(String) });
  });
});
