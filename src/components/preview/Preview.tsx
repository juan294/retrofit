"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { serveTopManifest, withTopNetwork } from "@/lib/peer/conformance";
import { friendlyRuntimeError } from "@/lib/preview/error-text";
import { iconElement, watchEmoji } from "../../../public/brand/runtime-icons.js";
import { noticeForTrace, type Notice as RuntimeNotice } from "@/lib/preview/notices";
import type { ConsentInfo } from "@/lib/preview/fetch-guard";
import { closePreviewAccess, installPageGuard } from "@/lib/preview/page-guard";

/** Router, key and model the runtime uses. The key never leaves the browser except to `router`. */
export interface Inference {
  readonly router: string;
  readonly key: string;
  readonly model: string;
}

interface ActionEntry {
  name: string;
  execute(...args: unknown[]): Promise<unknown>;
}

interface RuntimeEngine {
  actions: { entries: Map<string, ActionEntry> };
  requestConsent: (this: unknown, info: ConsentInfo) => unknown;
}
// Removing the widget does not dispose the pinned registry. Even a prepared call holds the original entry.
function bindCatalog(engine: RuntimeEngine, signal: AbortSignal) {
  const { entries } = engine.actions;
  for (const [ref, entry] of entries) {
    if (entry.name !== "get_site_records") continue;
    const execute = entry.execute;
    entry.execute = async function (...args) {
      signal.throwIfAborted();
      const result = await execute.apply(this, args);
      signal.throwIfAborted();
      return result;
    };
    signal.addEventListener("abort", () => entries.delete(ref), { once: true });
  }
}

interface RuntimeHandle {
  engine: RuntimeEngine;
  trace: EventTarget;
}
type SkippedForm = { pageUrl: string; reason: string };
interface FormDialogModule {
  installFormReview(engine: RuntimeEngine, options: { signal: AbortSignal }): Promise<() => void>;
  loadFormInventory(): Promise<{ skipped: SkippedForm[] }>;
}
interface RuntimeModule {
  boot(root: HTMLElement, opts: Record<string, unknown>): Promise<RuntimeHandle>;
}

export interface PreviewProps {
  /** Absolute base of the network: `<origin>/p/<id>` for a preview, `location.origin` for Retrofit's own agent. */
  readonly originUrl: string;
  readonly inference: Inference;
  readonly startedAt?: number;
  readonly onRetry?: () => void;
  /** Called for each new notice (the agent panel shows free-path notices as a banner). */
  readonly onNotice?: (notice: RuntimeNotice) => void;
  /**
   * A network of the manifest to run instead of networks[0] (the /conformance page). The
   * runtime always runs networks[0], so during boot it gets the manifest with this network first.
   */
  readonly network?: string;
}

const RUNTIME_URL = "/runtime/index.js";
let runtime: Promise<RuntimeModule> | undefined;
export function loadRuntime() {
  return runtime ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ RUNTIME_URL) as Promise<RuntimeModule>;
}

// The browser keeps content and form modules by URL for this document. Never reuse them for a known different snapshot.
const publications = new Map<string, string>();

/** An error whose message is already a visitor text. */
class VisitorError extends Error {}

type RuntimeWindow = { __nsweb?: { engine?: unknown } };
/** The `window.__nsweb` value of the preview that is mounted now (boot sets it for every runtime). */
let liveHandle: RuntimeWindow["__nsweb"];

/**
 * The only component that calls the vendored runtime's API. It installs the
 * fetch guard before `boot` (the runtime fetches the manifest, network and
 * action module during boot), configures the guard from the manifest, wraps
 * the engine's consent hook so approvals reach the guard, and shows trace
 * outcomes that the runtime reports only as tool results.
 */
export function Preview({ originUrl, inference, onNotice, network, startedAt, onRetry }: PreviewProps) {
  const onNoticeRef = useRef(onNotice);
  onNoticeRef.current = onNotice;
  const mountRef = useRef<HTMLDivElement>(null);
  const [notices, setNotices] = useState<RuntimeNotice[]>([]);
  const [bootError, setBootError] = useState<{ message: string; retry: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [skippedForms, setSkippedForms] = useState<SkippedForm[]>([]);

  // The runtime prints a router error as "<warning emoji> LLM HTTP 429: {json}". Show the JSON error's message
  // instead, after Retrofit's warning icon. Only that bubble changes; a non-JSON body (for example HTML) stays as
  // the runtime escaped it. Then every emoji the runtime writes becomes a Retrofit icon (public/brand/runtime-icons.js).
  // The rewrite observer is created first, so it reads each bubble before its emoji is replaced.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const rewrite = () => {
      for (const bubble of mount.querySelectorAll<HTMLElement>(".ns-msg.bot")) {
        const friendly = friendlyRuntimeError(bubble.textContent ?? "");
        if (friendly !== null) bubble.replaceChildren(iconElement("warning"), ` ${friendly}`);
      }
    };
    const observer = new MutationObserver(rewrite);
    observer.observe(mount, { childList: true, subtree: true, characterData: true });
    const stopIcons = watchEmoji(mount);
    return () => {
      observer.disconnect();
      stopIcons();
    };
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let cancelled = false;
    let retryable = true;
    let release = () => {};
    let detachTrace = () => {};
    let detachFormReview = () => {};
    const formReview = new AbortController();
    const guard = installPageGuard();
    setNotices([]);
    setBootError(null);
    setSkippedForms([]);

    const timeout = setTimeout(() => {
      retire();
      setBootError({ message: "Chat took too long to start.", retry: false });
    }, Math.max(0, 30_000 - (startedAt && !attempt ? Date.now() - startedAt : 0)));

    function retire() {
      if (cancelled) return;
      cancelled = true;
      clearTimeout(timeout);
      release();
      detachTrace();
      formReview.abort();
      detachFormReview();
      mount?.replaceChildren();
      liveHandle = undefined;
      closePreviewAccess(guard);
    }

    (async () => {
      try {
        guard.clearApprovals();
        // This runtime's own base under the router: the guard retires it when the preview unmounts,
        // so a runtime that outlives its preview cannot reach the router (even a same-origin one).
        const runtimeRouter = guard.setRouter(inference.router)!;
        guard.revokeProvider();
        const res = await fetch(`${originUrl}/agent-manifest.json`, { cache: "no-store", credentials: "same-origin" });
        if (!res.ok) {
          // The preview route answers with a visitor text (generation failed, expired, other browser).
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new VisitorError(typeof body?.message === "string" ? body.message : `The agent manifest answered HTTP ${res.status}.`);
        }
        const manifest = (await res.json()) as { allowed_peers?: unknown; networks: { name?: unknown }[]; actions?: { module?: unknown } };
        const top = network ? withTopNetwork(manifest, network) : manifest;
        if (!top) throw new VisitorError(`This site's agent manifest does not list the network ${network}.`);
        // A cancelled boot must not write its peers into the guard the next preview uses.
        if (cancelled) return;
        const artifactPath = new URL(originUrl).pathname;
        const version = res.headers.get("X-Retrofit-Snapshot");
        if (artifactPath.startsWith("/s/") && version) {
          const previous = publications.get(originUrl);
          if (previous && previous !== version) {
            retryable = false;
            throw new VisitorError("The published site has changed. Check its current options before choosing again.");
          }
          publications.set(originUrl, version);
        }
        guard.setPolicyPeers(Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers.filter((x): x is string => typeof x === "string") : []);

        // Each boot renders into its own root: a boot that finishes after its preview was replaced
        // renders into a detached root and never takes over the next runtime's slots.
        const root = document.createElement("div");
        root.classList.add("rf-widget", "rf-widget-fi");
        const chat = document.createElement("div");
        chat.dataset.nsSlot = "chat";
        const agents = document.createElement("div");
        agents.dataset.nsSlot = "agents";
        // The runtime never stores a key profile here: its settings slot stays mounted but hidden.
        const settings = document.createElement("details");
        settings.dataset.nsSlot = "settings";
        settings.hidden = true;
        root.append(chat, agents, settings);
        root.hidden = true;
        mount.replaceChildren(root);

        retryable = false;
        const runtime = await loadRuntime();
        if (cancelled) return;
        // The root manifest already uses a different module with the same filename.
        const hasFormArtifacts = /^\/[ps]\//.test(artifactPath) && manifest.actions?.module === "./site-actions.js";
        const formDialogUrl = `${originUrl}/form-dialog.js`;
        const formDialog = hasFormArtifacts
          ? (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ formDialogUrl)) as FormDialogModule
          : null;
        if (cancelled) return;
        // Only this module clears its cached promise after a failed read.
        retryable = true;
        const inventory = formDialog ? await formDialog.loadFormInventory() : null;
        retryable = false;
        if (cancelled) return;
        // boot fetches the manifest once (runtime/engine.js loadTop); the reordered copy answers only that fetch.
        release = network ? serveTopManifest(window, `${originUrl}/agent-manifest.json`, top) : () => {};
        let handle: RuntimeHandle;
        try {
          handle = await runtime.boot(root, {
            originUrl,
            sandboxWorkerUrl: "/runtime/sandbox-worker.js",
            byokKey: inference.key,
            router: runtimeRouter,
            model: inference.model,
          });
        } finally {
          release();
        }
        const w = window as RuntimeWindow;
        if (cancelled) {
          // A boot that finished after unmount re-exposed its engine (and key) on window.__nsweb,
          // possibly over the live preview's handle: put the live one back, or remove it.
          if (w.__nsweb?.engine === handle.engine) {
            if (liveHandle) w.__nsweb = liveHandle;
            else delete w.__nsweb;
          }
          return;
        }
        liveHandle = w.__nsweb;
        if (hasFormArtifacts) bindCatalog(handle.engine, formReview.signal);
        handle.engine.requestConsent = guard.wrapRequestConsent(handle.engine.requestConsent);
        const onTrace = (e: Event) => {
          const notice = noticeForTrace((e as CustomEvent<Record<string, unknown>>).detail);
          if (!notice) return;
          onNoticeRef.current?.(notice);
          setNotices((list) => (list.some((n) => n.text === notice.text) ? list : [...list, notice]));
        };
        handle.trace.addEventListener("event", onTrace);
        // A retired runtime's trace (its refused calls) must not reach the next preview's notices.
        detachTrace = () => handle.trace.removeEventListener("event", onTrace);
        if (formDialog && inventory) {
          const detach = await formDialog.installFormReview(handle.engine, { signal: formReview.signal });
          if (cancelled) {
            detach();
            return;
          }
          detachFormReview = detach;
          if (artifactPath.startsWith("/p/")) setSkippedForms(inventory.skipped);
        }
        root.hidden = false;
        clearTimeout(timeout);
      } catch (e) {
        if (cancelled) return;
        retire();
        setBootError({ message: e instanceof VisitorError ? e.message : "Retrofit could not start this agent.", retry: retryable });
      }
    })();

    return retire;
  }, [originUrl, inference.router, inference.key, inference.model, network, startedAt, attempt]);

  return (
    <section className="fi-agent-runtime" aria-label="Agent">
      {bootError ? (
        <Notice tone="action" role="alert">
          {bootError.message} {bootError.retry ? (
            <Button tone="quiet" onClick={onRetry ?? (() => setAttempt(n => n + 1))}>Retry chat</Button>
          ) : (
            <>You may lose unsent text. <Button tone="quiet" onClick={() => window.location.reload()}>Reload this page</Button></>
          )}
        </Notice>
      ) : null}
      <div ref={mountRef} className="runtime-surface" data-testid="preview-mount" hidden={bootError !== null} />
      {skippedForms.length > 0 ? (
        <details className="fi-runtime-notices">
          <summary>Forms the preview could not use</summary>
          <ul>
            {skippedForms.map(({ pageUrl, reason }, index) => (
              <li key={`${pageUrl}-${index}`}>{reason} <a href={pageUrl}>Open the source page</a></li>
            ))}
          </ul>
        </details>
      ) : null}
      {notices.length ? (
        <ul data-testid="preview-notices" aria-live="polite" className="fi-runtime-notices">
          {notices.map((n) => <li key={n.text} data-kind={n.kind}>{n.text}</li>)}
        </ul>
      ) : null}
    </section>
  );
}
