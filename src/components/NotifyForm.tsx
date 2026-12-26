"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { NOTIFY_FORM_TEXT as T, REQUEST_TEXT } from "@/lib/site/pricing-texts";
import { postJson, refused, statusOf, type Status } from "./post";
import { StatusMessage } from "./StatusMessage";
import { useHydrated } from "./useHydrated";
import { buttonState, useOneAtATime } from "./useOneAtATime";

/**
 * "Notify me": an email field, an unticked product-news box and the privacy link.
 * Without a privacy link the form is not shown (the plan refuses it then).
 * Before hydration the button is disabled (so is implicit submission with Enter), and the form is
 * a POST to the API, so the address can never reach a page URL.
 */
export function NotifyForm({ privacyHref }: { privacyHref: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, run } = useOneAtATime();
  const hydrated = useHydrated();
  if (!privacyHref) return null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    if (!email) {
      setStatus({ ok: false, text: T.emptyEmail });
      return;
    }
    void run("send", async signal => {
      setStatus(null);
      const answer = await postJson<{ ok?: unknown }>("/api/notify", { email, consent: data.get("consent") === "yes" }, { signal });
      if (signal.aborted) return;
      const confirmed = answer.status === 200 && answer.ok && answer.body?.ok === true;
      if (!confirmed && !refused(answer)) {
        setStatus({ ok: false, text: "Retrofit could not confirm your signup. Check your connection and submit again." });
        return;
      }
      setStatus(statusOf(answer, REQUEST_TEXT.unavailable, "/pricing"));
      const current = new FormData(form);
      if (confirmed && current.get("email") === data.get("email") && current.get("consent") === data.get("consent")) form.reset();
    });
  }

  return (
    <form method="post" action="/api/notify" onSubmit={submit} className="fi-rates-notify-form" noValidate>
      <label htmlFor="notify-email" className="fi-mono">{T.emailLabel}</label>
      <div className="fi-rates-notify-controls">
        <Field
          id="notify-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          aria-describedby={status ? "notify-status" : undefined}
        />
        <Button type="submit" {...buttonState(hydrated, busy !== null)}>{busy ? T.busy : T.submit}</Button>
      </div>
      <label className="fi-choice">
        <input type="checkbox" name="consent" value="yes" />
        {T.consentLabel}
      </label>
      <p className="fi-rates-notify-privacy">
        {T.privacyBefore}
        <a href={privacyHref} className="underline">{T.privacyLink}</a>
        {T.privacyAfter}
      </p>
      <StatusMessage status={status} id="notify-status" />
    </form>
  );
}
