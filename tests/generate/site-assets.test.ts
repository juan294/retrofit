import { statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { BUNDLE_BRIDGE_ASSETS, FORM_ASSET_DIR, FORM_ASSETS, WIDGET_STYLESHEET } from "@/lib/generate/site-assets";

it("ships each registered form, bridge and widget asset in the shared site assets directory", () => {
  expect(WIDGET_STYLESHEET).toBe("retrofit-widget.css");
  for (const name of [...FORM_ASSETS, ...BUNDLE_BRIDGE_ASSETS, WIDGET_STYLESHEET]) {
    expect(statSync(join("public", FORM_ASSET_DIR, name)).isFile(), name).toBe(true);
  }
});
