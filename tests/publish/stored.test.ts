/**
 * What a publication stores (agentSnapshot, src/lib/snapshot/types.ts): only what the published files are
 * generated from, and no more of the site's pages than that.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_PUBLISHED_SNAPSHOT_BYTES } from "@/lib/accounts/data";
import { handlePublish } from "@/lib/api/publish";
import { agentJsonFiles } from "@/lib/generate/agent-json";
import { generateNetwork } from "@/lib/generate/network";
import { agentSnapshot, type Snapshot } from "@/lib/snapshot/types";
import { crawlFixtureSnapshots, SITES, type SiteName } from "../helpers/fixture-snapshots";
import { accountCookie, postRequest, testDeps } from "../helpers/server-deps";
import { HOST, listedAnalysis, snapshotOf, verifiedClaim } from "./setup";

let snapshots: Map<SiteName, Snapshot>;
beforeAll(async () => {
  snapshots = await crawlFixtureSnapshots();
}, 60_000);

const names = Object.keys(SITES) as SiteName[];
const files = (snapshot: Parameters<typeof agentSnapshot>[0]) => agentJsonFiles(generateNetwork({ snapshot, target: "bundle" }));

/** Publishes `snapshot` through the API and returns the stored snapshot as it is. */
async function storedAfterPublish(snapshot: Snapshot) {
  const d = testDeps();
  const cookie = await accountCookie(d);
  await verifiedClaim(d, undefined, snapshot.host);
  await listedAnalysis(d, { snapshot });
  const res = await handlePublish(postRequest("/api/publish", { host: snapshot.host }, { cookie }), d);
  expect(res.status).toBe(200);
  return (await d.accounts.getPublicSnapshot(snapshot.host))!.snapshot;
}

describe("the stored snapshot", () => {
  // Fails if a publication keeps any other field of the full snapshot: links, JSON-LD, headers, probe bodies or per-page records.
  it.each(names)("%s: holds exactly the fields the published files need", async (name) => {
    const stored = await storedAfterPublish(snapshots.get(name)!);
    expect(Object.keys(stored).sort()).toEqual(["fetchedAt", "host", "pages", "records", "source"]);
    expect(stored.pages.length).toBeGreaterThan(0);
    for (const p of stored.pages) {
      expect(Object.keys(p).filter((key) => key !== "forms").sort()).toEqual(["noindex", "text", "title", "url"]);
      expect((p.forms ?? []).every((form) => form.method === "post")).toBe(true);
    }
    if (name === "bakery") {
      const forms = stored.pages.flatMap(page => page.forms ?? []);
      expect(forms.map(form => new URL(form.action, stored.source).pathname).sort()).toEqual(["/contact", "/order"]);
    }
    expect(stored.records).toEqual(snapshots.get(name)!.records);
  });

  // Fails if a page marked noindex is kept: its text is in no published file.
  it("leaves out pages marked noindex, with their text", async () => {
    const base = snapshotOf(HOST, "2026-11-20T08:00:00.000Z", "Public text");
    const full: Snapshot = { ...base, pages: [...base.pages, { ...base.pages[0]!, url: `https://${HOST}/private`, text: "Secret member text", noindex: true }] };
    const stored = await storedAfterPublish(full);
    expect(JSON.stringify(stored)).not.toContain("Secret member text");
    expect(stored.pages.map((p) => p.text)).toEqual(["Public text"]);
  });

  // Fails if the stored form loses any executable action or any material in the other agent files.
  it.each(names)("%s: the manifest, the network and the site content are byte-identical to the full snapshot's", async (name) => {
    const full = snapshots.get(name)!;
    const fromStored = files(await storedAfterPublish(full));
    const fromFull = files(full);
    // Publications keep eligible form structure, so full-snapshot-only skip details can differ.
    const { "site-forms.json": storedForms, ...storedFiles } = fromStored;
    const { "site-forms.json": fullForms, ...fullFiles } = fromFull;
    const storedInventory = JSON.parse(storedForms!);
    const fullInventory = JSON.parse(fullForms!);
    expect(storedFiles).toEqual(fullFiles);
    expect(storedInventory.mode).toBe(fullInventory.mode);
    expect(storedInventory.actions).toEqual(fullInventory.actions);
    if (name === "agentified") {
      expect(storedInventory.skipped).toEqual([]);
      expect(fullInventory.skipped).toEqual([{ pageUrl: expect.stringMatching(/\/book$/), reason: expect.stringMatching(/look-up/) }]);
    } else {
      expect(storedInventory.skipped).toEqual(fullInventory.skipped);
    }
    expect(Object.keys(fromStored)).toHaveLength(6);
  });

  // Fails if the size limit counts parts that are not stored.
  it("the size limit counts the stored form", async () => {
    const page = snapshotOf(HOST, "2026-11-20T08:00:00.000Z");
    const big: Snapshot = { ...page, probes: { ...page.probes, robots: { ...page.probes.robots, body: "x".repeat(MAX_PUBLISHED_SNAPSHOT_BYTES) } } };
    const stored = await storedAfterPublish(big);
    expect(Buffer.byteLength(JSON.stringify(stored))).toBeLessThan(1000);
  });
});

it("keeps eligible form structure and page URLs within the publication size cap", async () => {
  const base = snapshotOf(HOST, "2026-11-20T08:00:00.000Z");
  const fields = [{ name: "note", type: "textarea", label: "Note", hidden: false }];
  const form = { method: "post", action: `https://${HOST}/contact`, heading: "Contact", hasInlineHandler: false, inputs: fields };
  const full = {
    ...base,
    pages: Array.from({ length: 12 }, (_, i) => ({
      ...base.pages[0]!, url: `https://${HOST}/page-${i}`, forms: i === 0 ? Array.from({ length: 50 }, (_, j) => ({ ...form, action: `https://${HOST}/contact/${j}` })) : [{ ...form, method: "get" }],
    })),
  };
  const stored = await storedAfterPublish(full);
  expect(stored.pages[0]).toMatchObject({ url: `https://${HOST}/page-0`, forms: full.pages[0]!.forms });
  expect(stored.pages[0]?.forms).toHaveLength(50);
  expect(stored.pages.slice(1).every((page) => page.forms === undefined)).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(stored))).toBeLessThan(MAX_PUBLISHED_SNAPSHOT_BYTES);
});

it("bounds form metadata across a crawl with large forms", () => {
  const base = snapshotOf(HOST, "2026-11-20T08:00:00.000Z");
  const forms = Array.from({ length: 50 }, (_, i) => ({
    method: "post",
    action: `https://${HOST}/contact/${i}`,
    hasInlineHandler: false,
    inputs: Array.from({ length: 8 }, (_, j) => ({ name: `field${j}`, type: "text", label: "x".repeat(2048), hidden: false })),
  }));
  const full = { ...base, pages: [{ ...base.pages[0]!, forms }] };
  const captured = agentSnapshot(full);
  expect(captured.pages[0]?.forms?.map(({ action }) => action)).toEqual(forms.slice(0, 15).map(({ action }) => action));
  expect(agentSnapshot(captured)).toEqual(captured);
  expect(Buffer.byteLength(JSON.stringify(captured))).toBeLessThan(MAX_PUBLISHED_SNAPSHOT_BYTES);
});
