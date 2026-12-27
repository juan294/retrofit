"use client";

import { useRouter } from "next/navigation";
import { isUuid } from "@/lib/accounts/id";
import { useState, useTransition, type FormEvent } from "react";
import type { ApiKeyView } from "@/lib/api/api-keys";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { CodeBlock, MonoLabel } from "@/components/ui/Surface";
import { API_KEY_TEXT as T } from "@/lib/site/billing-texts";
import { ConfirmButton } from "../ConfirmButton";
import { useSessionBinding } from "../AccountForms";
import { refused, unconfirmed, postJson, statusOf, type Status } from "../post";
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
export function ApiKeysSection({ keys }: { keys: readonly (ApiKeyView & { createdAt?: string })[] }) {
  const router = useRouter();
  const [reading, refresh] = useTransition();
  const [fromServer, setFromServer] = useState(keys);
  const [list, setList] = useState(keys);
  // Only a new ID can be the key whose receipt was lost. Keep the prior IDs
  // until a fresh list rules it out or the owner revokes the outstanding key.
  const [unknown, setUnknown] = useState<{ before: Set<string> } | { target: string } | null>(null);
  const affected = (id: string) => unknown && ("target" in unknown ? id === unknown.target : !unknown.before.has(id));
  const [shown, setShown] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const session = useSessionBinding();
  const { busy, run } = useOneAtATime();
  const { heading, section } = useFocusFallback();
  const hydrated = useHydrated();

  if (keys !== fromServer) {
    setFromServer(keys);
    setList(keys);
    if (unknown && !keys.some(k => affected(k.id))) {
      setUnknown(null);
      setStatus({ ok: false, text: "target" in unknown
        ? "Retrofit could not confirm revocation from the reply. The key is no longer active."
        : "Retrofit could not confirm the request. No new key is active in the refreshed list." });
    }
  }

  const send = (keyId?: string) => {
    const path = keyId ? "/api/account/keys/revoke" : "/api/account/keys";
    return run(path, async signal => {
      if (reading) return;
      setStatus(null);
      setShown(null);
      const answer = await postJson<Answer>(path, keyId ? { keyId } : {}, { session, signal });
      if (signal.aborted) return;
      const { key, apiKey } = answer.body ?? {};
      if (refused(answer)) {
        setStatus(statusOf(answer, T.unavailable, "/account"));
      } else if (keyId && answer.ok && answer.status === 200 && answer.body?.message === T.revoked) {
        setList(l => l.filter(k => k.id !== keyId));
        setStatus({ ok: true, text: T.revoked });
        if (affected(keyId)) setUnknown(null);
      } else if (!keyId && answer.ok && answer.status === 201 && typeof key === "string" && /^rk_retrofit_[a-f0-9]{32}$/.test(key) &&
          apiKey && isUuid(apiKey.id) && !list.some(k => k.id === apiKey.id) && apiKey.hint === key.slice(-4) &&
          typeof apiKey.createdOn === "string" && apiKey.createdOn.trim()) {
        setShown(key);
        setList(l => [...l, apiKey]);
        setStatus({ ok: true, text: T.created });
      } else {
        if (keyId) {
          if (!unknown || affected(keyId)) setUnknown({ target: keyId });
        } else setUnknown({ before: new Set(list.map(k => k.id)) });
        setStatus(unconfirmed(keyId
          ? "Retrofit could not confirm revocation. Check whether this key is still active before revoking it again."
          : "Retrofit could not confirm key creation. Check the date and last four characters. Revoke the lost key before creating a replacement."));
        refresh(() => router.refresh());
      }
    });
  };

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!unknown) void send();
  }

  return (
    <section className="fi-account-section fi-account-keys" data-testid="api-keys" {...section}>
      <div className="fi-account-keys-part">
        <MonoLabel aria-hidden="true" className="fi-account-label">{T.heading}</MonoLabel>
        <h2 ref={heading} tabIndex={-1} className="fi-display fi-account-section-title">{T.heading}</h2>
        <p>{T.intro}</p>
        <form method="post" action="/api/account/keys" onSubmit={create}>
          <Button type="submit" {...buttonState(hydrated && !unknown, busy !== null)}>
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
                <span>
                  {T.item(k.hint, k.createdOn)}
                  {unknown && "before" in unknown && affected(k.id) && k.createdAt ? (
                    <small className="block">New since your request, {new Date(k.createdAt).toISOString().slice(11, 19)} UTC. Check before revoking.</small>
                  ) : null}
                </span>
                <ConfirmButton label={T.revoke} question={T.revokeQuestion(k.hint)} confirm={T.revokeConfirm} cancel={T.revokeCancel} name={(label) => T.buttonName(label, T.item(k.hint, k.createdOn))} hydrated={hydrated} busy={reading || busy !== null} onConfirm={() => void send(k.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
