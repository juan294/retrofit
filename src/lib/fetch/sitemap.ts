import robotsParser from "robots-parser";
import type { Probe } from "../snapshot/types";
import { MAX_URL_LENGTH } from "./url";

/** First HTTP(S) sitemap declaration that can be retained as a public URL in a probe. */
export function declaredSitemapUrl(robots: Probe): URL | null {
  if (robots.status === null || robots.status < 200 || robots.status >= 300 || !robots.body) return null;
  for (const declaration of robotsParser(robots.url, robots.body).getSitemaps()) {
    const url = URL.parse(declaration);
    if (url && (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && url.href.length <= MAX_URL_LENGTH) return url;
  }
  return null;
}
