"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { withDefaultScheme } from "@/lib/analysis/address";
import { retryMessage } from "./analysis/retry-time";
import { useRetryDeadline } from "./analysis/useRetryDeadline";
import type { RequestFailure } from "./analysis/request";
import { SignInForm } from "./SignInForm";
import { createStartController, type StartController, type StartState } from "./analysis/start-controller";
import { useHydrated } from "./useHydrated";
import { buttonState } from "./useOneAtATime";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { Notice } from "./ui/Notice";

/** Match the server's origin key. The server still validates every address. */
function originOf(raw: string): string {
  try {
    return new URL(withDefaultScheme(raw)).origin;
  } catch {
    return "";
  }
}

/**
 * The home page's address form. Before hydration the button is disabled (so is implicit submission with
 * Enter), and the form is a POST to the API, so an early click never reloads the page with the address in its URL.
 */
export function UrlForm() {
  const router = useRouter();
  const [error, setError] = useState<RequestFailure | null>(null);
  const [origin, setOrigin] = useState("");
  const [refusals, setRefusals] = useState<Record<string, RequestFailure>>({});
  const blocked = useRetryDeadline(refusals[origin]?.retryAt);
  const shown = blocked ? refusals[origin] : error;
  const [{ busy, waiting }, setState] = useState<StartState>({ busy: false, waiting: null });
  const starts = useRef<StartController | null>(null);
  const hydrated = useHydrated();

  // One start at a time; leaving the page aborts it, so a late answer never navigates.
  useEffect(() => {
    const controller = createStartController({
      onState: setState,
      onResult: (r, submitted) => {
        if (r.ok) return router.push(`/r/${r.id}`);
        const { failure } = r;
        if (failure.code === "home_unavailable" && failure.retryAt && Date.parse(failure.retryAt) > Date.now()) {
          setRefusals((previous) => ({ ...previous, [originOf(submitted)]: failure }));
        } else {
          setError(failure);
        }
      },
    });
    starts.current = controller;
    return () => controller.dispose();
  }, [router]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Also after a success: the page is leaving.
    if (busy) return;
    setError(null);
    const url = String(new FormData(event.currentTarget).get("url") ?? "").trim();
    const submitted = originOf(url);
    setOrigin(submitted);
    const retryAt = refusals[submitted]?.retryAt;
    if (retryAt && Date.parse(retryAt) > Date.now()) return;
    if (!url) {
      setError({ code: "empty", message: "Paste the address of a public website." });
      return;
    }
    starts.current?.start(url);
  }

  return (
    <>
      <form method="post" action="/api/analyze" onSubmit={submit} className="fi-address-form" noValidate>
        <label htmlFor="site-url" className="fi-mono">
          Your website address
        </label>
        <div className="fi-address-controls">
          <Field
            id="site-url"
            name="url"
            type="text"
            inputMode="url"
            autoComplete="url"
            placeholder="https://example.com"
            onChange={(event) => setOrigin(originOf(event.currentTarget.value))}
            aria-describedby={shown ? "site-url-error" : undefined}
          />
          <Button type="submit" display lift {...buttonState(hydrated, busy || blocked)}>
            {busy ? "Starting…" : "Score my site"}
            <span aria-hidden="true">→</span>
          </Button>
        </div>
        {/* Always mounted, so a screen reader announces the text when it appears. */}
        <p role="status">{waiting ?? ""}</p>
        {shown ? (
          <Notice tone="action" id="site-url-error" role="alert">
            {retryMessage(shown, blocked)}
          </Notice>
        ) : null}
      </form>
      {/* The free analyses are used up: signing in is the way on. */}
      {error?.code === "free_limit" ? <SignInForm returnTo="/" privacyHref="/privacy" /> : null}
    </>
  );
}
