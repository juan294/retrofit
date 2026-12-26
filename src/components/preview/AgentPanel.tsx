"use client";

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { KeyPanel } from "@/components/key-panel/KeyPanel";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { Panel } from "@/components/ui/Surface";
import { pageGuard } from "@/lib/preview/page-guard";
import type { Notice as RuntimeNotice } from "@/lib/preview/notices";
import { loadRuntime, Preview } from "./Preview";
import { useFreeSession } from "./useFreeSession";
import { useOwnKey } from "./useOwnKey";

export interface AgentPanelProps {
  /** Path of the network base on this origin: `""` for Retrofit's own agent, `/p/<id>` for a preview. */
  readonly basePath: string;
  readonly label?: ReactNode;
  readonly title: string;
  /** A network of the manifest to run instead of networks[0] (Preview's `network`). */
  readonly network?: string;
}

/**
 * Key panel plus the runtime. Without a visitor key the agent runs on
 * Retrofit's free path; a connected key reboots the runtime with that
 * provider, and "Forget my key" returns to the free path.
 */
export function AgentPanel({ basePath, label, title, network }: AgentPanelProps) {
  const { ownKey, originUrl, hasStoredKey, onConnect, onForget } = useOwnKey(basePath);
  useEffect(() => {
    // The local module needs no credentials. Preview reports import errors when setup is ready.
    if (originUrl) void loadRuntime().catch(() => undefined);
  }, [originUrl]);
  const free = useFreeSession(originUrl !== null && ownKey === null && !hasStoredKey);
  const ready = !ownKey && free.status === "ready" ? free : null;
  const inference = ownKey ?? ready?.inference;
  // A free-path refusal seen in chat (cap, hold, provider error) also shows as a banner with the key offer.
  const [freeNotice, setFreeNotice] = useState<string | null>(null);
  const onNotice = useCallback((n: RuntimeNotice) => n.kind === "free" && setFreeNotice(n.text), []);
  const chatStartUnavailable = ownKey === null && free.status === "unavailable";
  const banner = ownKey ? null : chatStartUnavailable ? free.message : freeNotice;
  // The key panel renders only after mount (originUrl is set by the mount effect): the server and
  // the first client render match, and no key form exists before the page's scripts run.
  const guard = originUrl ? pageGuard() : null;
  const headingId = useId();

  return (
    <section
      className="fi-agent-panel"
      aria-labelledby={headingId}
      data-chat-start-unavailable={chatStartUnavailable ? "" : undefined}
    >
      <h2 id={headingId} className="fi-display fi-agent-heading">
        {title}
      </h2>
      {label ? <p data-testid="preview-label" className="fi-preview-label">{label}</p> : null}
      {banner ? (
        <Notice tone="action" role="status" data-testid="free-banner" className="fi-agent-notice">
          {banner} {chatStartUnavailable ? <Button tone="quiet" onClick={free.retry}>Retry chat</Button> : null} <a href="#key-panel" className="underline">Go to Advanced</a>
        </Notice>
      ) : null}
      {guard && originUrl ? (
        <Panel raised className="fi-agent-frame">
          {inference ? <Preview originUrl={originUrl} inference={inference} startedAt={ready?.startedAt} onRetry={ready?.retry} onNotice={onNotice} network={network} /> : null}
          <KeyPanel
            guard={guard}
            onConnect={onConnect}
            onForget={onForget}
            freeStatus={free.status}
            judgeAccess={free.status === "ready" && free.pool === "judge"}
          />
        </Panel>
      ) : null}
    </section>
  );
}
