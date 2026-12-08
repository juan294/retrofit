import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { bundleFiles } from "@/lib/bundle/files";
import { installBundle } from "../../tools/demo/install-bundle.mjs";
import { snapshotOf } from "../helpers/agent-snapshot";

const install = new URL("../../tools/demo/install-bundle.mjs", import.meta.url);
const build = async () => bundleFiles(snapshotOf("bakery.example", "2026-12-08T00:00:00Z"));
const existingConfig = {
  framework: null,
  outputDirectory: "public",
  cleanUrls: true,
  git: { deploymentEnabled: false },
  redirects: [{ source: "/book", destination: "/#book", permanent: false }],
  rewrites: [{ source: "/api/newsletter", destination: "/api/contact?form=newsletter" }],
  headers: [{ source: "/menu", headers: [{ key: "X-Menu-Version", value: "before" }] }],
};

async function withCopies<T>(run: (fixture: {
  root: string; bundle: string; bakery: string; publicDir: string; generated: Awaited<ReturnType<typeof bundleFiles>>;
}) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), "retrofit-demo-install-test-"));
  try {
    const generated = await build();
    for (const { path, bytes } of generated.entries) {
      const file = join(root, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes);
    }
    const bakery = join(root, "bakery");
    const publicDir = join(bakery, "public");
    await mkdir(join(publicDir, ".well-known"), { recursive: true });
    await writeFile(join(publicDir, ".well-known", "keep.txt"), "existing discovery record");
    await writeFile(join(publicDir, "index.html"), "before bakery HTML");
    await writeFile(join(bakery, "vercel.json"), JSON.stringify(existingConfig));
    return await run({ root, bundle: join(root, generated.topFolder), bakery, publicDir, generated });
  } finally {
    await rm(root, { force: true, recursive: true });
  }
}

async function unchanged(bakery: string, publicDir: string, expectedConfig: unknown = existingConfig, additional: string[] = []) {
  expect(JSON.parse(await readFile(join(bakery, "vercel.json"), "utf8"))).toEqual(expectedConfig);
  expect((await readdir(publicDir)).sort()).toEqual([".well-known", "index.html", ...additional].sort());
  expect(await readFile(join(publicDir, "index.html"), "utf8")).toBe("before bakery HTML");
}

describe("install the actual Retrofit download into a disposable bakery copy", () => {
  it("copies every site entry and appends the exact hosting rules while preserving the original site", async () => {
    await withCopies(async ({ bundle, bakery, publicDir, generated }) => {
      await installBundle(bundle, bakery);
      for (const { path, bytes } of generated.entries) {
        const name = relative(join(generated.topFolder, "site"), path);
        if (!name.startsWith("../")) expect(await readFile(join(publicDir, name))).toEqual(bytes);
      }
      const rules = JSON.parse(await readFile(join(bundle, "hosting/vercel-headers.json"), "utf8")).headers;
      expect(JSON.parse(await readFile(join(bakery, "vercel.json"), "utf8"))).toEqual({
        ...existingConfig, headers: [...existingConfig.headers, ...rules],
      });
      expect(await readFile(join(publicDir, ".well-known", "keep.txt"), "utf8")).toBe("existing discovery record");
      expect(await readFile(join(publicDir, "index.html"), "utf8")).toBe("before bakery HTML");
      expect((await readdir(publicDir)).sort()).not.toContain("README.md");
      expect((await readdir(publicDir)).sort()).not.toContain("hosting");
    });
  }, 20_000);

  it.each(["runtime", "bridge", "assistant"])("refuses an existing %s root even when it is empty", async (dir) => {
    await withCopies(async ({ bundle, bakery, publicDir }) => {
      await mkdir(join(publicDir, dir));
      await expect(installBundle(bundle, bakery)).rejects.toThrow(new RegExp(dir));
      await unchanged(bakery, publicDir, existingConfig, [dir]);
    });
  });

  it("refuses an existing hidden file before writing any other bundle entry", async () => {
    await withCopies(async ({ bundle, bakery, publicDir }) => {
      const file = join(publicDir, ".well-known", "nsdeploy.json");
      await writeFile(file, "existing data");
      await expect(installBundle(bundle, bakery)).rejects.toThrow(/\.well-known\/nsdeploy\.json/);
      expect(await readFile(file, "utf8")).toBe("existing data");
      await unchanged(bakery, publicDir);
    });
  });

  it("rejects a conflicting existing header for the same path", async () => {
    await withCopies(async ({ bundle, bakery, publicDir }) => {
      const conflict = { ...existingConfig, headers: [{ source: "/agent-manifest.json", headers: [{ key: "access-control-allow-origin", value: "https://partner.example" }] }] };
      await writeFile(join(bakery, "vercel.json"), JSON.stringify(conflict));
      await expect(installBundle(bundle, bakery)).rejects.toThrow(/header.*agent-manifest\.json/i);
      await unchanged(bakery, publicDir, conflict);
    });
  });

  it("refuses symbolic links in the bundle and in paths the installer would use", async () => {
    await withCopies(async ({ root, bundle, bakery, publicDir }) => {
      const outside = join(root, "outside.txt");
      await writeFile(outside, "unrelated file");
      const sourceLink = join(bundle, "site", "bad-link.js");
      await symlink(outside, sourceLink);
      await expect(installBundle(bundle, bakery)).rejects.toThrow(/bad-link\.js/);
      await unchanged(bakery, publicDir);
      await rm(sourceLink);
      await symlink(outside, join(publicDir, ".well-known", "nsdeploy-agent.json"));
      await expect(installBundle(bundle, bakery)).rejects.toThrow(/nsdeploy-agent\.json/);
      expect(await readFile(outside, "utf8")).toBe("unrelated file");
      await unchanged(bakery, publicDir);
    });
  });

  it("admits only one of two concurrent installations and keeps a complete installation", async () => {
    await withCopies(async ({ bundle, bakery, publicDir }) => {
      const outcomes = await Promise.allSettled([installBundle(bundle, bakery), installBundle(bundle, bakery)]);
      expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
      const config = JSON.parse(await readFile(join(bakery, "vercel.json"), "utf8"));
      expect(config.headers.filter(({ source }: { source: string }) => source === "/agent-manifest.json")).toHaveLength(1);
      expect(await readFile(join(publicDir, "agent-manifest.json"), "utf8")).toBe(await readFile(join(bundle, "site/agent-manifest.json"), "utf8"));
      expect((await readdir(bakery)).sort()).toEqual(["public", "vercel.json"]);
    });
  });

  it("accepts the same argument order from the CLI", async () => {
    await withCopies(async ({ bundle, bakery, publicDir }) => {
      await promisify(execFile)(process.execPath, [install.pathname, bundle, bakery]);
      expect(await readFile(join(publicDir, "assistant/index.html"), "utf8")).toContain("assistant");
    });
  });
});
