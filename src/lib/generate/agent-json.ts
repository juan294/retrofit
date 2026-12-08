// The agent's JSON files as the organizers' build writes them, shared by the install bundle, the private
// preview and the published page.

import type { GeneratedPreview } from "./network";
import { BRIDGE_ACTION_ASSET } from "./site-assets";

/** Two-space JSON with a final newline: the bytes the organizers' build writes. */
export const asJson = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

/** No published links: what the runtime's links loader reads, `doc.networks[<name>]` (runtime/engine.js `_loadPublishedLinks`). */
export const EMPTY_LINKS = { version: 1, networks: {} } as const;

/** Private previews have an empty bridge. The published and installed bridges load their own action module. */
export const bridgeManifest = (networkName: string, sharesReads = false) => ({
  networks: [{ name: networkName }],
  actions: { version: 1, ...(sharesReads ? { module: `./${BRIDGE_ACTION_ASSET}` } : {}) },
});

/** The agent's JSON files by path. */
export function agentJsonFiles({ network, manifest, networkName, siteContent, siteForms }: GeneratedPreview): Record<string, string> {
  return {
    "agent-manifest.json": asJson(manifest),
    [networkName + ".network.json"]: asJson(network),
    "site-content.json": asJson(siteContent),
    "site-forms.json": asJson(siteForms),
    "links.json": asJson(EMPTY_LINKS),
    "bridge/agent-manifest.json": asJson(bridgeManifest(networkName, siteForms.mode === "installed")),
  };
}
