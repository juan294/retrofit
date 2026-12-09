import { WIDGET_STYLESHEET } from "../generate/site-assets";
import vendor from "../../../vendor/agentic-web.json";

/** Exact files that Harbor serves from the application instead of its own static folder. */
export const PEER_SHARED_ASSETS: ReadonlyMap<string, string> = new Map([
  ...Object.keys(vendor.files).filter((file) => file.startsWith("public/runtime/"))
    .map((file): [string, string] => [file.slice("public".length), file]),
  ["/site-assets/runtime-icons.js", "public/brand/runtime-icons.js"],
  [`/site-assets/${WIDGET_STYLESHEET}`, `public/site-assets/${WIDGET_STYLESHEET}`],
  ["/site-assets/demo-ai.js", "public/site-assets/demo-ai.js"],
]);
