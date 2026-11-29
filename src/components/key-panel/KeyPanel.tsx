"use client";

// The key goes only to the provider (lib/keys/test-key.ts) and to this browser's storage. It is
// never sent to Retrofit's origin, never put in a URL and never rendered back after submit: the
// field is uncontrolled and cleared on every submit, and React state never holds the key.

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { connectKey, priceText, type Connection, type KeyGuard } from "@/lib/keys/connect";
import { detectProvider } from "@/lib/keys/detect";
import { BUTTON_PROVIDERS, providerForRouter, type Provider } from "@/lib/keys/providers";
import { forgetAll, loadUsableKey, saveKey } from "@/lib/keys/storage";

export type KeyPanelProps = {
  guard: KeyGuard;
  /** Called with a validated key; the caller reboots the preview, then setRouter and revokeProvider. */
  onConnect: (connection: Connection) => void;
  /** Called after "Forget my key" cleared storage and revoked the provider. */
  onForget: () => void;
  /** When this page offers free chat, the key form starts under Advanced. */
  freeStatus?: "starting" | "ready" | "unavailable";
  /** The free AI in use is the judges' share (the session's pool is "judge"). */
  judgeAccess?: boolean;
  /**
   * A saved key waits for a click on "Use your saved key", on every page load, instead of connecting by itself.
   * For pages whose agent another site's owner published: a key saved elsewhere on Retrofit must not run there unasked.
   */
  askForSavedKey?: boolean;
};

type Connected = { provider: string; price: string; note: string | null };

export function KeyPanel({ guard, onConnect, onForget, freeStatus, judgeAccess = false, askForSavedKey = false }: KeyPanelProps) {
  const ids = useId();
  const keyRef = useRef<HTMLInputElement>(null);
  const attempt = useRef(0);
  const [detected, setDetected] = useState<Provider | null>(null);
  const [router, setRouter] = useState("");
  const [model, setModel] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState<Connected | null>(null);

  const advancedProvider = router ? providerForRouter(router) : null;
  const keyPage = advancedProvider ?? detected;

  // The provider of a saved key that waits for the visitor's click (askForSavedKey). Never the key itself.
  const [offered, setOffered] = useState<string | null>(null);

  // Restore a key saved earlier in this tab (or remembered on this device) once on mount, or only offer it.
  const restored = useRef(false);
  const connectSaved = useCallback(
    ({ saved, provider }: NonNullable<ReturnType<typeof loadUsableKey>>) => {
      setConnected({ provider: provider.name, price: priceText(undefined), note: null });
      onConnect({ provider: provider.name, router: provider.router, model: saved.model, key: saved.key });
    },
    [onConnect],
  );
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const usable = loadUsableKey();
    if (!usable) return;
    setRemember(usable.saved.remembered);
    if (askForSavedKey) setOffered(usable.provider.name);
    else connectSaved(usable);
  }, [connectSaved, askForSavedKey]);

  /** The visitor chose the saved key: read it from storage now and connect. */
  function takeSavedKey() {
    setOffered(null);
    const usable = loadUsableKey();
    if (!usable) return;
    attempt.current += 1;
    setBusy(false);
    setError(null);
    connectSaved(usable);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = keyRef.current;
    const key = input?.value ?? "";
    if (input) input.value = "";
    setDetected(null);
    setError(null);
    setBusy(true);
    const mine = ++attempt.current;
    const result = await connectKey({ guard, key, router: router || undefined, model: model || undefined });
    if (mine !== attempt.current) return;
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    saveKey(result.connection, { remember });
    setOffered(null);
    setConnected({ provider: result.connection.provider, price: result.price, note: result.note });
    onConnect(result.connection);
  }

  function forget() {
    attempt.current += 1;
    forgetAll();
    guard.revokeProvider();
    if (keyRef.current) keyRef.current.value = "";
    setBusy(false);
    setDetected(null);
    setError(null);
    setConnected(null);
    setRemember(false);
    onForget();
  }

  const body = (
    <>
      <h3 id={`${ids}-heading`} className="fi-display text-2xl">Use your own AI key</h3>
      <p className="text-sm">
        Use your provider account to test a specific model with this agent. Your provider may charge you for that usage.
      </p>
      <p id={`${ids}-privacy`} className="text-sm">
        Your browser sends your key and chat messages directly to your AI provider over HTTPS.
        Retrofit’s servers never receive your key. This page blocks scripts from other sites.{" "}
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">Retrofit privacy notice</a>
      </p>
      <p className="text-sm">
        For a quick test, <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer" className="underline">create an OpenRouter test key</a> with a short expiry and a small spending limit.
        Leave “Remember on this device” off. When you finish, use “Forget my key” here and revoke the key in your provider’s dashboard to disable it.
      </p>

      {connected ? (
        <div role="status" className="flex flex-col gap-1">
          <p className="font-semibold">
            Connected to {connected.provider}
          </p>
          {connected.note ? <p className="text-sm">{connected.note}</p> : null}
          <p className="text-sm">
            {connected.price}
          </p>
        </div>
      ) : null}

      {offered ? (
        <div className="flex flex-col items-start gap-1" data-testid="saved-key">
          <Button onClick={takeSavedKey}>Use your saved key</Button>
          <p className="text-sm">
            A key for {offered} is saved in this browser. This page does not use it unless you choose to.
          </p>
        </div>
      ) : null}

      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <label htmlFor={`${ids}-key`} className="fi-mono">
          {connected ? "Paste a different key" : "Paste your key"}
        </label>
        <div className="fi-key-row">
          <input
            id={`${ids}-key`}
            ref={keyRef}
            type="password"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="fi-field"
            aria-describedby={`${ids}-privacy${detected ? ` ${ids}-hint` : ""}${error ? ` ${ids}-error` : ""}`}
            onChange={(e) => setDetected(detectProvider(e.currentTarget.value))}
          />
          <Button type="submit" disabled={busy}>
            {busy ? "Checking…" : "Connect"}
          </Button>
        </div>
        {detected ? <p id={`${ids}-hint`} className="text-sm">Detected: {detected.name}.</p> : null}
        {keyPage ? (
          <p className="text-sm">
            <a href={keyPage.keyUrl} target="_blank" rel="noopener noreferrer" className="underline">
              Get or check a {keyPage.name} key
            </a>{" "}
            ({keyPage.accessNote})
          </p>
        ) : null}
        {error ? <Notice id={`${ids}-error`} tone="action" role="alert">{error}</Notice> : null}

        <label className="fi-choice text-sm">
          <input type="checkbox" checked={remember} aria-describedby={`${ids}-remember`} onChange={(e) => setRemember(e.currentTarget.checked)} />
          Remember on this device
        </label>
        <p id={`${ids}-remember`} className="text-sm">
          By default, your browser keeps the key only in this tab. Turn this on to reuse it on later visits in this browser.
        </p>

        <details className="text-sm">
          <summary className="fi-key-summary">Advanced provider settings</summary>
          <div className="mt-2 flex flex-col gap-2">
            <label htmlFor={`${ids}-router`} className="fi-mono">Provider and router</label>
            <Select
              id={`${ids}-router`}
              value={router}
              onChange={(e) => setRouter(e.currentTarget.value)}
            >
              <option value="">Match my key</option>
              {BUTTON_PROVIDERS.map((p) => (
                <option key={p.router} value={p.router}>
                  {p.name} ({p.router})
                </option>
              ))}
            </Select>
            <label htmlFor={`${ids}-model`} className="fi-mono">Model</label>
            <Field
              id={`${ids}-model`}
              type="text"
              value={model}
              onChange={(e) => setModel(e.currentTarget.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder={advancedProvider?.model ?? "Provider default"}
            />
          </div>
        </details>
      </form>

      {connected ? (
        <Button tone="quiet" onClick={forget} className="self-start">Forget my key</Button>
      ) : null}
    </>
  );

  const freeFirst = freeStatus !== undefined && !connected;

  return (
    <section aria-labelledby={`${ids}-heading`} className="fi-key-panel">
      {freeFirst && freeStatus !== "unavailable" ? (
        <p className="fi-mono fi-key-status" role="status">
          {freeStatus === "ready" ? <>{judgeAccess ? "Judge access is on. " : ""}Using Retrofit&apos;s free AI</> : <>Starting Retrofit&apos;s free AI…</>}
        </p>
      ) : null}
      <details data-testid="own-key" open={!freeFirst}>
        <summary className="fi-key-summary">{freeStatus ? "Advanced" : "Your AI key"}</summary>
        <div id={freeStatus ? "key-panel" : undefined} className="mt-3 flex flex-col gap-3">{body}</div>
      </details>
    </section>
  );
}
