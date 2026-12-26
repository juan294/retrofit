import { isUuid } from "@/lib/accounts/id";
import { badgeSnippet } from "@/lib/badge/snippet";
import { CLAIM_TXT_LABEL } from "@/lib/claims/names";
import type { ClaimView } from "@/lib/claims/view";
import { publishedUrl } from "@/lib/publish/url";
import type { PublishedView } from "@/lib/publish/view";

export interface Answer {
  token?: unknown;
  claim?: ClaimView;
  site?: PublishedView | null;
  removed?: unknown;
}

const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;

export function matchesClaim(view: ClaimView | undefined, host: string, id?: string): view is ClaimView {
  if (!view || !isUuid(view.id) || (id && view.id !== id) || view.host !== host) return false;
  return (view.method === "meta" || view.method === "dns") &&
    (view.status === "pending" || view.status === "verified" || view.status === "lapsed" || view.status === "superseded") &&
    view.canCheck === (view.status !== "superseded") && view.canStartOver === (view.status === "pending" || view.status === "lapsed") &&
    text(view.statusText) && text(view.lastChecked) && text(view.where) && (view.reason === null || text(view.reason)) &&
    (view.url === `https://${host}/` || view.url === `http://${host}/`) &&
    view.recordName === `${CLAIM_TXT_LABEL}.${new URL(`https://${host}`).hostname}`;
}

export function matchesSite(site: PublishedView | null | undefined, host: string, origin: string): site is PublishedView {
  return !!site && site.host === host && site.url === publishedUrl(origin, host) && site.snippet === badgeSnippet(origin, host) &&
    text(site.savedOn) && (site.error === null || text(site.error));
}
