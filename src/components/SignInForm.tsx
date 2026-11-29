"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { SIGN_IN_TEXT as T } from "@/lib/site/sign-in-texts";
import { postJson, statusOf, type Status } from "./post";
import { SignInLayout } from "./SignInLayout";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { Panel } from "./ui/Surface";
import { StatusMessage } from "./StatusMessage";
import { useHydrated } from "./useHydrated";
import { buttonState, useOneAtATime } from "./useOneAtATime";

/**
 * The sign-in form: one email field. It posts JSON to /api/auth/sign-in and then offers
 * "Send the link again". Before hydration the button is disabled (so is implicit submission
 * with Enter), and the form is a POST to the API, so the address can never reach a page URL.
 */
export function SignInForm({ returnTo, privacyHref, page, children }: {
  returnTo: string;
  privacyHref: string;
  page?: { title: string; intro?: string };
  children?: ReactNode;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, run } = useOneAtATime();
  const [sent, setSent] = useState(false);
  const hydrated = useHydrated();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    if (!email) {
      setStatus({ ok: false, text: T.emptyEmail });
      return;
    }
    void run("send", async () => {
      setStatus(null);
      const answer = await postJson("/api/auth/sign-in", { email, returnTo });
      setStatus(statusOf(answer, T.unavailable, returnTo));
      if (answer.ok) setSent(true);
    });
  }

  const form = (
    <form method="post" action="/api/auth/sign-in" onSubmit={submit} className="fi-auth-form" noValidate>
      <label htmlFor="sign-in-email" className="fi-mono">{T.emailLabel}</label>
      <Field
        id="sign-in-email"
        name="email"
        type="email"
        autoComplete="email"
        aria-describedby={status ? "sign-in-status" : undefined}
      />
      <Button type="submit" tone={sent ? "quiet" : "primary"} display lift {...buttonState(hydrated, busy !== null)}>
        {busy ? T.busy : sent ? T.sendAgain : T.submit}
      </Button>
      <p>{T.sameBrowser}</p>
      <p className="fi-auth-privacy">
        {T.privacyBefore}
        <a href={privacyHref} className="underline">{T.privacyLink}</a>
        {T.privacyAfter}
      </p>
      <StatusMessage status={status} id="sign-in-status" />
    </form>
  );

  return page ? (
    <SignInLayout step={sent ? "link" : "address"} {...page}>
      {children}
      <Panel raised>{form}</Panel>
    </SignInLayout>
  ) : form;
}
