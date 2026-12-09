// Source paths for Retrofit's form actions, shared by the preview, publication and install bundle.
export const FORM_ASSETS: readonly string[] = [
  "site-actions.js",
  "form-dialog.js",
  "form-dialog.css",
  "form-submit.js",
];

export const FORM_ASSET_DIR = "site-assets";

/** Shared by the hosted preview, the installed assistant and Harbor. */
export const WIDGET_STYLESHEET = "retrofit-widget.css";

export const BRIDGE_ACTION_ASSET = "bridge-actions.js";
export const BUNDLE_BRIDGE_ASSETS = [BRIDGE_ACTION_ASSET, "bridge-partners.js", "write-window.js"] as const;
