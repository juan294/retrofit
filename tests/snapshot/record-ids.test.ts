import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { getAnalysis } from "@/lib/analysis/record";
import { handleAnalyze } from "@/lib/api/analyze";
import { handlePublish } from "@/lib/api/publish";
import { handleAnalysisStatus } from "@/lib/api/status";
import { getJob } from "@/lib/crawl/jobs";
import { handlePreviewFile } from "@/lib/preview/artifacts";
import { handlePublishedFile } from "@/lib/publish/files";
import { SnapshotValidationError, validateSnapshot, type SiteContent, type SiteRecord } from "@/lib/snapshot/types";
import { ContentActions as contentActions } from "../../public/preview-assets/content-actions.js";
import { previewRequest } from "../generate/preview-setup";
import { startFixtureServer } from "../helpers/fixture-server";
import { accountCookie, analyzeRequest, cookieFrom, fakeClock, postRequest, statusRequest, testDeps, type TestDeps } from "../helpers/server-deps";
import { verifiedClaim } from "../publish/setup";

const host = "catalog.fixture.test";
const html = (body: string) => ({ headers: { "content-type": "text/html" }, body });
const product = (sku: string, id?: string) => ({ "@type": "Product", name: "T-shirt", sku, "@id": id });
const list = (items: ReturnType<typeof product>[]) =>
  `<script type="application/ld+json">${JSON.stringify({ "@type": "ItemList", itemListElement: items })}</script>`;

function shirtBase(url: string) {
  const hash = createHash("sha256").update(JSON.stringify(["Product", "T-shirt", url, ""])).digest("hex");
  return "product-" + hash.slice(0, 16);
}

async function analyze(d: TestDeps, url: string, account?: string) {
  const res = await handleAnalyze(analyzeRequest({ url }, { cookie: account }), d);
  expect(res.status).toBe(200);
  const cookie = cookieFrom(res);
  const { id } = await res.json();
  await d.settle();
  const status = await handleAnalysisStatus(statusRequest(id, { cookie }), d, id);
  await d.settle();
  expect(d.errors).toEqual([]);
  expect(status.status).toBe(200);
  const analysis = (await getAnalysis(d.store, id))!;
  return { analysis, status: await status.json(), cookie };
}

async function fromZip(res: Response): Promise<SiteContent> {
  const script = `import io,sys,zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:
    member, = [name for name in archive.namelist() if name.endswith("/site/site-content.json")]
    sys.stdout.buffer.write(archive.read(member))`;
  return JSON.parse(execFileSync("python3", ["-I", "-c", script], { input: Buffer.from(await res.arrayBuffer()), encoding: "utf8" }));
}

async function checkDocument(source: string, doc: SiteContent, products: SiteRecord[]) {
  expect(doc.records, source).toEqual({ products });
  const previous = Object.getOwnPropertyDescriptor(contentActions, "snapshot");
  try {
    contentActions.useSnapshot(doc);
    const read = (id?: string) => contentActions.records({ collection: "products", id });
    expect(await read(), source).toMatchObject({ records: products.slice(0, 50), truncated: products.length > 50 });
    expect((await read("missing")).records, source).toEqual([]);
    for (const item of [products[1]!, products[50] ?? products.at(-1)!]) {
      expect((await read(item.id)).records, source).toEqual([item]);
    }
  } finally {
    if (previous) Object.defineProperty(contentActions, "snapshot", previous);
    else Reflect.deleteProperty(contentActions, "snapshot");
  }
}

it.each([3, 51])("preserves %i variants through a crawl, cached analysis and agent files", async count => {
  const skus = count === 3 ? ["A", "C", "D"] : Array.from({ length: count }, (_, i) => String(i));
  const items = skus.map(sku => product(sku));
  items.splice(2, 0, product(skus[1]!));
  const server = await startFixtureServer({
    [host]: {
      "/": html('<a href="/missing">First</a><a href="/more">Next</a>' +
        '<script type="application/ld+json">{bad</script>' + list([...items, product("first", "#shared")])),
      "/missing": { status: 503, ...html("Unavailable") },
      "/more": html(list([product("ignored", "#shared"), product("linked", "#extra")])),
    },
  });
  try {
    const url = server.url(host);
    const base = shirtBase(url);
    const expected = (sku: string, id: string, path = "") => ({ type: "Product", name: "T-shirt", url: url + path, sku, id });
    const home = skus.map((sku, index) => expected(sku, index ? base + "-" + (index + 1) : base));
    home.push(expected("first", "#shared"));
    const linked = [expected("ignored", "#shared", "more"), expected("linked", "#extra", "more")];
    const products = [...home, linked[1]!];
    const d = testDeps({ clock: fakeClock().clock });
    const owner = await accountCookie(d);
    const { analysis, status, cookie } = await analyze(d, url, owner);
    expect(status).toMatchObject({ status: "ready", scoreReady: true });
    const job = await getJob(d.store, analysis.jobId);
    expect(job?.status).toBe("ready");
    const snapshot = validateSnapshot(job!.snapshot);
    expect(snapshot.skipped).toContainEqual({ url: url + "missing", reason: "status-503" });
    expect(snapshot.pages[0]?.jsonLdInvalid).toBe(1);
    expect(snapshot.pages.map(p => p.records)).toEqual([{ products: home }, { products: linked }]);
    expect(snapshot.records).toEqual({ products });
    expect(analysis.snapshot).toEqual(snapshot);

    const requests = server.requests.length;
    const cached = await analyze(d, url);
    expect(cached.analysis.id).not.toBe(analysis.id);
    expect(cached.analysis.jobId).toBe(analysis.jobId);
    expect(cached.analysis.snapshot?.records).toEqual({ products });
    expect(server.requests).toHaveLength(requests);

    const get = (name: string, visitor = cookie) =>
      handlePreviewFile(previewRequest(analysis.id, [name], visitor), d, analysis.id, [name]);
    expect((await get("site-content.json", cached.cookie)).status).toBe(404);
    const manifest = await (await get("agent-manifest.json")).json();
    expect(manifest.networks[0].sample_queries).toContain("What do you sell?");
    expect(manifest.actions.agentTools).toContain("get_site_records");
    await checkDocument("preview", await (await get("site-content.json")).json(), products);
    await checkDocument("download", await fromZip(await get("bundle.zip")), products);

    await verifiedClaim(d, undefined, snapshot.host);
    const published = await handlePublish(postRequest("/api/publish", { host: snapshot.host }, { cookie: owner }), d);
    expect(published.status).toBe(200);
    expect((await d.accounts.getPublicSnapshot(snapshot.host))?.snapshot.records).toEqual({ products });
    const file = await handlePublishedFile(d, snapshot.host, ["site-content.json"]);
    expect(file.status).toBe(200);
    await checkDocument("published", await file.json(), products);
  } finally {
    await server.close();
  }
});

it.each(["crawl_error", "stale"])("replaces a %s job and starts IDs anew on retry", async code => {
  const server = await startFixtureServer({ [host]: { "/": html(list([product("A"), product("C")])) } });
  try {
    const url = server.url(host);
    const fc = fakeClock();
    const d = testDeps({ clock: fc.clock });
    let rejected: unknown;
    let attemptedWrite = false;
    const failed = await analyze({
      ...d,
      score(snapshot) {
        // Inject the fault after real extraction, immediately before the worker can store a ready result.
        if (code === "crawl_error") {
          snapshot.records.products![1]!.id = "";
          try {
            validateSnapshot(snapshot);
          } catch (error) {
            rejected = error;
            throw error;
          }
        }
        const score = d.score(snapshot);
        fc.advance((d.config.staleAfterS + 1) * 1000);
        attemptedWrite = true;
        return score;
      },
    }, url);
    if (code === "crawl_error") {
      expect(rejected).toBeInstanceOf(SnapshotValidationError);
      expect(rejected).toMatchObject({ path: "$.records.products[1].id" });
      expect(failed.status.failure.message).toBe("Retrofit could not read this site.");
    } else {
      expect(attemptedWrite).toBe(true);
    }
    expect(failed.status).toMatchObject({ status: "failed", failure: { code }, scoreReady: false });
    const job = await getJob(d.store, failed.analysis.jobId);
    expect(job?.status).toBe("failed");
    expect(job?.snapshot).toBeUndefined();
    const retry = await analyze(d, url);
    expect(retry.status).toMatchObject({ status: "ready", scoreReady: true });
    expect(retry.analysis.jobId).not.toBe(failed.analysis.jobId);
    const base = shirtBase(url);
    expect(retry.analysis.snapshot?.records.products?.map(r => [r.id, r.sku])).toEqual([[base, "A"], [base + "-2", "C"]]);
  } finally {
    await server.close();
  }
});
