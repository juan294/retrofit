"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { BILLING_TEXT as T } from "@/lib/site/billing-texts";
import { useSessionBinding } from "../AccountForms";
import { refused, unconfirmed, postJson } from "../post";
import { StatusMessage } from "../StatusMessage";
import { useHydrated } from "../useHydrated";
import { buttonState, useOneAtATime } from "../useOneAtATime";
import { billingStep, type BillingStep } from "./answer";

/**
 * One billing action (an upgrade, Manage billing): posts to Retrofit and then navigates to the hosted
 * page the answer names, with location.assign, so no form is ever posted to another origin. Disabled
 * until hydration; while it works another press does nothing. `returnTo`: where sign-in returns a signed-out visitor.
 * `fixtureOrigin`: fixtures mode only (urls.ts).
 */
export function BillingButton({ path, body = {}, label, returnTo, fixtureOrigin, primary = true }: { path: string; body?: Record<string, string>; label: string; returnTo: string; fixtureOrigin: string | null; primary?: boolean }) {
  const router = useRouter();
  const session = useSessionBinding();
  const { busy, run } = useOneAtATime();
  const [notice, setNotice] = useState<Exclude<BillingStep, { go: string }> | null>(null);
  const hydrated = useHydrated();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(path, async signal => {
      setNotice(null);
      const answer = await postJson(path, body, { signal, session, timeoutMs: 45_000 });
      if (signal.aborted) return;
      const step = billingStep(answer.status, answer.body, fixtureOrigin, returnTo);
      if ("go" in step) {
        window.location.assign(step.go);
        return "leaving";
      }
      if (refused(answer)) setNotice(step);
      else {
        setNotice(unconfirmed("Retrofit could not confirm the billing request. Check your plan and any open payment page before trying again."));
        if (returnTo === "/account") router.refresh();
      }
    });
  }

  return (
    <form method="post" action={path} onSubmit={submit} className="mt-3 flex flex-col items-start gap-2">
      <Button type="submit" tone={primary ? "primary" : "quiet"} {...buttonState(hydrated, busy !== null)}>
        {busy ? T.busy : label}
      </Button>
      <StatusMessage status={notice && { ...notice, ok: false }} testId="billing-message" />
    </form>
  );
}
