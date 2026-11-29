import type { ReactNode } from "react";
import { CodeBlock } from "@/components/ui/Surface";
import { Notice } from "@/components/ui/Notice";
import { badgeUrl } from "@/lib/publish/url";
import type { PublishedView } from "@/lib/publish/view";
import { PUBLISH_TEXT as T } from "@/lib/site/publish-texts";

/**
 * The publish part of one claim panel: Publish for a verified claim, then the public link, the saved
 * date, the last refresh error, Refresh, Unpublish and the badge snippet. While the claim is not
 * verified a publication is paused: its link would answer 404, so only Unpublish stays. `button` makes
 * one POST form (ClaimsSection), which sends the claim's host.
 */
export function PublishControls({ verified, site, button }: { verified: boolean; site: PublishedView | null; button: (label: string, path: string, primary?: boolean) => ReactNode }) {
  if (!site && !verified) return null;
  const unpublish = button(T.unpublish, "/api/publish/remove");
  return (
    <div className="fi-claim-publish" data-testid="publish">
      {!site ? (
        <>
          <p>{T.intro}</p>
          <div className="fi-account-actions">{button(T.publish, "/api/publish", true)}</div>
        </>
      ) : !verified ? (
        <>
          <Notice tone="action" data-testid="publish-paused">{T.paused}</Notice>
          <div className="fi-account-actions">{unpublish}</div>
        </>
      ) : (
        <>
          <p>
            {T.publicPage}{" "}
            <a href={site.url} className="underline" data-testid="publish-link">{site.url}</a>
          </p>
          <p className="fi-account-date" data-testid="publish-saved">{T.savedOn(site.savedOn)}</p>
          {site.error ? (
            <Notice tone="action" data-testid="publish-error">{T.lastRefreshFailed} {site.error}</Notice>
          ) : null}
          <div className="fi-account-actions">
            {button(site.error ? T.tryAgain : T.refresh, "/api/publish", true)}
            {unpublish}
          </div>
          <p className="font-semibold">{T.badgeHeading}</p>
          <div className="fi-claim-badge">
            <img src={badgeUrl("", site.host)} alt="Agent-ready score by Retrofit" />
            <CodeBlock data-testid="badge-snippet">{site.snippet}</CodeBlock>
          </div>
        </>
      )}
    </div>
  );
}
