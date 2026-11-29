"use client";

import { useState, type FormEvent } from "react";
import type { ApiKeyView } from "@/lib/api/api-keys";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { CodeBlock, MonoLabel } from "@/components/ui/Surface";
import { API_KEY_TEXT as T } from "@/lib/site/billing-texts";
import { ConfirmButton } from "../ConfirmButton";
import { postJson, statusOf, type Status } from "../post";
import { StatusMessage } from "../StatusMessage";
import { useFocusFallback } from "../useFocusFallback";
import { useHydrated } from "../useHydrated";
import { buttonState, useOneAtATime } from "../useOneAtATime";

interface Answer {
  readonly key?: unknown;
  readonly apiKey?: ApiKeyView;
}

/**
 * "API keys" on /account: the active keys (their last characters only), create and revoke (which asks first). A new key
 * lives only in this component's state, so it is shown once: a reload shows only its last characters.
 */
export function ApiKeysSection({ keys }: { keys: readonly ApiKeyView[] }) {
  const [list, setList] = useState(keys);
  const [shown, setShown] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, run } = useOneAtATime();
  const { heading, section } = useFocusFallback();
  const hydrated = useHydrated();

  const send = (path: string, body: Record<string, string>, done: (answer: Answer) => void) =>
    run(path, async () => {
      setStatus(null);
      setShown(null);
      const answer = await postJson<Answer>(path, body);
      setStatus(statusOf(answer, T.unavailable, "/account"));
      if (answer.ok && answer.body) done(answer.body);
    });

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send("/api/account/keys", {}, ({ key, apiKey }) => {
      if (typeof key === "string") setShown(key);
      if (apiKey) setList((l) => [...l, apiKey]);
    });
  }
  const revoke = (keyId: string) => send("/api/account/keys/revoke", { keyId }, () => setList((l) => l.filter((k) => k.id !== keyId)));

  return (
    <section className="fi-account-section fi-account-keys" data-testid="api-keys" {...section}>
      <div className="fi-account-keys-part">
        <MonoLabel aria-hidden="true" className="fi-account-label">{T.heading}</MonoLabel>
        <h2 ref={heading} tabIndex={-1} className="fi-display fi-account-section-title">{T.heading}</h2>
        <p>{T.intro}</p>
        <form method="post" action="/api/account/keys" onSubmit={create}>
          <Button type="submit" {...buttonState(hydrated, busy !== null)}>
            {busy === "/api/account/keys" ? T.busy : T.create}
          </Button>
        </form>
      </div>
      <div className="fi-account-keys-part">
        <StatusMessage status={status} testId="api-keys-message" />
        {shown ? (
          <Notice tone="info" title="New API key">
            <CodeBlock data-testid="api-key">{shown}</CodeBlock>
          </Notice>
        ) : null}
        {list.length === 0 ? (
          <p>{T.none}</p>
        ) : (
          <ul className="fi-account-rows">
            {list.map((k) => (
              <li key={k.id} className="fi-account-key" data-testid="api-key-item">
                <span>{T.item(k.hint, k.createdOn)}</span>
                <ConfirmButton label={T.revoke} question={T.revokeQuestion(k.hint)} confirm={T.revokeConfirm} cancel={T.revokeCancel} name={(label) => T.buttonName(label, T.item(k.hint, k.createdOn))} hydrated={hydrated} busy={busy !== null} onConfirm={() => void revoke(k.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
