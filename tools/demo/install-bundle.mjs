import { copyFile, link, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { sep, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ORIGINAL_BAKERY = fileURLToPath(new URL("../../demo-sites/bakery/", import.meta.url));
const RESERVED_DIRECTORIES = new Set(["runtime", "bridge", "assistant"]);

async function entry(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

async function requireType(path, directory) {
  const stat = await entry(path);
  if (!(directory ? stat?.isDirectory() : stat?.isFile())) {
    throw new Error(`Expected a regular ${directory ? "directory" : "file"}: ${path}`);
  }
  return stat;
}

function contains(root, other) {
  const location = relative(root, other);
  return location === "" || (location !== ".." && !location.startsWith(".." + sep) && resolve(root, location) === other);
}

async function inspectSite(root, dest, parts = []) {
  const files = [];
  const directories = [];
  for (const name of (await readdir(join(root, ...parts))).sort()) {
    const next = [...parts, name];
    const source = join(root, ...next);
    const target = join(dest, ...next);
    const path = next.join("/");
    const sourceStat = await lstat(source);
    if (!sourceStat.isFile() && !sourceStat.isDirectory()) throw new Error(`Unsupported bundle entry: site/${path}`);
    const targetStat = await entry(target);
    if (targetStat && (!sourceStat.isDirectory() || !targetStat.isDirectory() ||
      (parts.length === 0 && RESERVED_DIRECTORIES.has(name)))) {
      throw new Error(`Existing bakery path conflicts with the bundle: public/${path}`);
    }
    if (sourceStat.isFile()) {
      files.push({ source, target, path });
    } else {
      if (!targetStat) directories.push(target);
      const children = await inspectSite(root, dest, next);
      files.push(...children.files);
      directories.push(...children.directories);
    }
  }
  return { files, directories };
}

async function mergeHeaders(configPath, headersPath, files) {
  const configStat = await requireType(configPath, false);
  await requireType(headersPath, false);
  const original = await readFile(configPath, "utf8");
  const config = JSON.parse(original);
  const { headers: additions } = JSON.parse(await readFile(headersPath, "utf8"));
  if (!config || Array.isArray(config) || typeof config !== "object" ||
    (config.headers !== undefined && !Array.isArray(config.headers)) || !Array.isArray(additions)) {
    throw new Error("Expected Vercel configuration and bundle header rules.");
  }

  const paths = new Set(files.map(({ path }) => "/" + path));
  const keys = new Map();
  for (const { source, headers } of [...(config.headers ?? []), ...additions]) {
    if (typeof source !== "string" || !Array.isArray(headers) ||
      !headers.every(({ key, value }) => typeof key === "string" && typeof value === "string")) {
      throw new Error("Invalid Vercel header rule.");
    }
  }
  const headerKeys = (source) => {
    if (!keys.has(source)) keys.set(source, new Set());
    return keys.get(source);
  };
  for (const { source, headers } of config.headers ?? []) {
    const used = headerKeys(source);
    for (const { key } of headers) used.add(key.toLowerCase());
  }
  for (const { source, headers } of additions) {
    if (!paths.has(source)) throw new Error("Bundle header rule must name a file in site/.");
    const used = headerKeys(source);
    for (const { key } of headers) {
      const lower = key.toLowerCase();
      if (used.has(lower)) throw new Error(`Vercel header conflicts with an existing rule for ${source}.`);
      used.add(lower);
    }
  }
  return { original, mode: configStat.mode & 0o777, content: JSON.stringify({ ...config, headers: [...(config.headers ?? []), ...additions] }, null, 2) + "\n" };
}

async function applyInstall(bakery, configPath, installation, config) {
  const stage = await mkdtemp(join(bakery, ".retrofit-install-"));
  const created = [];
  try {
    const stagedConfig = join(stage, "vercel.json");
    await writeFile(stagedConfig, config.content, { mode: config.mode });
    for (const [index, { source }] of installation.files.entries()) await copyFile(source, join(stage, String(index)));
    for (const directory of installation.directories) {
      await mkdir(directory);
      created.push(() => rmdir(directory));
    }
    for (const [index, { target }] of installation.files.entries()) {
      // Linking on the target filesystem publishes complete bytes and refuses an existing path.
      await link(join(stage, String(index)), target);
      created.push(() => unlink(target));
    }
    if (await readFile(configPath, "utf8") !== config.original) throw new Error("The bakery's Vercel configuration changed during installation.");
    await rename(stagedConfig, configPath);
  } catch (error) {
    const failures = [error];
    for (const cleanup of created.reverse()) {
      try {
        await cleanup();
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length > 1) throw new AggregateError(failures, "Installation failed and could not remove every installed entry.");
    throw error;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

/** Install an already extracted Retrofit ZIP in a disposable copy of the bakery project. */
export async function installBundle(bundleRoot, bakeryProject) {
  const [bundle, bakery] = await Promise.all([realpath(bundleRoot), realpath(bakeryProject)]);
  if (bakery === await realpath(ORIGINAL_BAKERY) || contains(bundle, bakery) || contains(bakery, bundle)) {
    throw new Error("Use a separate temporary bakery copy and extracted bundle.");
  }
  const site = join(bundle, "site");
  const hosting = join(bundle, "hosting");
  const publicDir = join(bakery, "public");
  await requireType(site, true);
  await requireType(hosting, true);
  await requireType(publicDir, true);
  const lockPath = join(bakery, ".retrofit-install.lock");
  const lock = await open(lockPath, "wx");
  try {
    const installation = await inspectSite(site, publicDir);
    const configPath = join(bakery, "vercel.json");
    const config = await mergeHeaders(configPath, join(hosting, "vercel-headers.json"), installation.files);
    await applyInstall(bakery, configPath, installation, config);
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [bundle, bakery, ...extra] = process.argv.slice(2);
  if (!bundle || !bakery || extra.length) {
    console.error("Usage: node tools/demo/install-bundle.mjs <extracted-root> <temporary-bakery-project>");
    process.exitCode = 1;
  } else {
    try {
      await installBundle(bundle, bakery);
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Installation failed.");
      process.exitCode = 1;
    }
  }
}
