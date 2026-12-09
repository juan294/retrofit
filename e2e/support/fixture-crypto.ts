import type { Page } from "@playwright/test";

/** Named HTTP fixtures need the one secure-context UUID method used by website actions. */
export async function enableFixtureActionIds(page: Page, fixtureOrigin: string) {
  await page.addInitScript(origin => {
    if (location.origin !== origin || typeof crypto.randomUUID === "function") return;
    Object.defineProperty(crypto, "randomUUID", {
      value: () => {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6]! & 0x0f) | 0x40;
        bytes[8] = (bytes[8]! & 0x3f) | 0x80;
        const hex = [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      },
    });
  }, fixtureOrigin);
}
