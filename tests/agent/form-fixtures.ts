import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { load } from "cheerio";
import { expect, vi } from "vitest";
import { FORM_ASSETS } from "@/lib/generate/site-assets";

// Cheerio supplies the inert DOM query boundary in Node. Browser specs use native
// template parsing, labels, constraint validation and the dialog.
export function mockDocument() {
  vi.stubGlobal("document", {
    createElement(tag: string) {
      expect(tag).toBe("template");
      return {
        innerHTML: "",
        get content() {
          const $ = load(this.innerHTML);
          type Node = ReturnType<ReturnType<typeof $.root>["contents"]>["0"];
          interface InertNode {
            nodeType: number;
            nodeValue?: string;
            localName?: string;
            textContent?: string;
            value?: string;
            checked?: boolean;
            checkValidity?: () => boolean;
            childNodes?: InertNode[];
            getAttribute?: (name: string) => string | null;
            hasAttribute?: (name: string) => boolean;
            querySelectorAll?: (selector: string) => InertNode[];
            matches?: (selector: string) => boolean;
            closest?: (selector: string) => InertNode | null;
          }
          const wrap = (node: Node): InertNode => {
            if (node.type === "text") return { nodeType: 3, nodeValue: node.data };
            if (node.type === "comment") return { nodeType: 8, childNodes: [] };
            const handle = $(node);
            const selector = (q: string) => q.replaceAll(":disabled", "[disabled]");
            let value = handle.attr("value") ?? (handle.attr("type") === "radio" ? "on" : "");
            let checked = false;
            return {
              nodeType: 1,
              localName: "name" in node ? String(node.name) : "",
              textContent: handle.text(),
              get value() { return value; },
              set value(input: string) { value = input; },
              get checked() { return checked; },
              set checked(input: boolean) { checked = input; },
              checkValidity: () => handle.attr("type") === "number" && value !== "" ? Number.isInteger(Number(value)) : true,
              getAttribute: (name: string) => handle.attr(name) ?? null,
              hasAttribute: (name: string) => handle.attr(name) !== undefined,
              querySelectorAll: (q: string) => handle.find(selector(q)).toArray().map(wrap),
              matches: (q: string) => handle.is(selector(q)),
              closest: (q: string) => {
                const found = handle.closest(selector(q)).get(0);
                return found ? wrap(found) : null;
              },
              get childNodes() {
                return handle.contents().toArray().map(wrap);
              },
            };
          };
          return {
            querySelectorAll: (q: string) => $(q).toArray().map(wrap),
          };
        },
      };
    },
  });
}

// Run the actual browser modules from the file layout used on a published page or an install bundle.
export async function withBridgeAssets<T>(files: "read" | "write", run: (assetUrl: (name: string) => string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), "retrofit-bridge-unit-"));
  const publicDir = new URL("../../public/", import.meta.url);
  const copies = [
    ["preview-assets/content-actions.js", "content-actions.js"],
    ...FORM_ASSETS.filter(name => name.endsWith(".js")).map(name => ["site-assets/" + name, name]),
    ["site-assets/bridge-actions.js", "bridge/bridge-actions.js"],
  ];
  if (files === "write") {
    copies.push(
      ["runtime/actions.js", "runtime/actions.js"],
      ["site-assets/bridge-partners.js", "bridge/bridge-partners.js"],
      ["site-assets/write-window.js", "bridge/write-window.js"],
    );
  }
  try {
    await mkdir(join(root, "bridge"));
    await mkdir(join(root, "runtime"));
    for (const [source, target] of copies) {
      await copyFile(new URL(source!, publicDir), join(root, target!));
    }
    return await run(name => pathToFileURL(join(root, "bridge", name)).href);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
