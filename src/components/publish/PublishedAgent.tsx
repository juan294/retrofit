"use client";

import { useId } from "react";
import { KeyPanel } from "@/components/key-panel/KeyPanel";
import { Preview } from "@/components/preview/Preview";
import { useOwnKey } from "@/components/preview/useOwnKey";
import { Panel } from "@/components/ui/Surface";
import { PublishedHost } from "./PublishedHost";
import { pageGuard } from "@/lib/preview/page-guard";
import { publishedPath } from "@/lib/publish/url";
import { PUBLISHED_PAGE_TEXT as T } from "@/lib/site/publish-texts";

/**
 * The agent on /s/<host>: the key panel and the runtime on the visitor's own key. It is not AgentPanel,
 * because a published page never uses Retrofit's free AI: nothing here imports the free session. A key
 * saved elsewhere on Retrofit connects only after a click, on every page load: the page's owner is not the visitor.
 */
export function PublishedAgent({ host }: { host: string }) {
  const { ownKey, originUrl, onConnect, onForget } = useOwnKey(publishedPath(host));
  // As in AgentPanel: the key form exists only after mount, so no key is typed before the page's scripts run.
  const guard = originUrl ? pageGuard() : null;
  const headingId = useId();
  return (
    <section className="fi-published-agent" aria-labelledby={headingId} data-testid="published-agent">
      <div className="fi-published-agent-intro">
        <h2 id={headingId} className="fi-display" aria-label={T.agentTitle(host)}>
          Ask <PublishedHost host={host} />
        </h2>
        <p>{T.ownKey}</p>
      </div>
      <Panel raised className="fi-agent-frame fi-published-agent-frame">
        {guard ? (
          <div id="key-panel">
            <KeyPanel guard={guard} onConnect={onConnect} onForget={onForget} askForSavedKey />
          </div>
        ) : null}
        {ownKey && originUrl ? (
          <Preview originUrl={originUrl} inference={ownKey} />
        ) : (
          <div className="fi-published-agent-empty">
            <p className="fi-display">The agent starts here</p>
            <p>Connect a key to open the chat.</p>
          </div>
        )}
      </Panel>
    </section>
  );
}
