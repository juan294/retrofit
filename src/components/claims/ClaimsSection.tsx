"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import type { ClaimOption } from "@/lib/claims/sources";
import type { AccountClaimView } from "@/lib/claims/view";
import { publishedPath } from "@/lib/publish/url";
import { matchesClaim, matchesSite, type Answer } from "./receipt";
import { PublishControls } from "../publish/PublishControls";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Field";
import { CodeBlock, MonoLabel, Panel } from "@/components/ui/Surface";
import { ACCOUNT_TEXT } from "@/lib/site/account-texts";
import { CLAIMS_TEXT as T } from "@/lib/site/claims-texts";
import { claimStage } from "./claim-stage";
import { ConfirmButton } from "../ConfirmButton";
import { useSessionBinding } from "../AccountForms";
import { refused, unconfirmed, postJson, statusOf, type Status } from "../post";
import { StatusMessage } from "../StatusMessage";
import { useFocusFallback } from "../useFocusFallback";
import { useHydrated } from "../useHydrated";
import { buttonState, useOneAtATime } from "../useOneAtATime";

/**
 * "Your sites" on /account: claim a site from a recent analysis or a saved report, and one panel per
 * claim with what to add, Check again, Start over, the other method, Remove, and the publish controls.
 * Every action is a POST sent as JSON to /api/claims/* or /api/publish, one at a time; buttons stay disabled
 * until hydration. Remove of a verified or published claim asks first (ConfirmButton). A new token (after a
 * claim or Start over) lives only in this component's state, so it is shown once: a reload shows only where
 * the record goes. Check again and Start over show the claim their answer carries, and Publish and Unpublish
 * the site theirs carries; a removed claim's panel goes at once, and its message is in the section's own
 * status; a new or removed claim reads the server data again (router.refresh).
 */
export function ClaimsSection({ claims, options }: { claims: readonly AccountClaimView[]; options: readonly ClaimOption[] }) {
  const router = useRouter();
  const [reading, refresh] = useTransition();
  const hydrated = useHydrated();
  const session = useSessionBinding();
  const { busy, run } = useOneAtATime();
  const { heading, section } = useFocusFallback();
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, Status | null>>({});
  // Start with the first site. A redirect clears the choice until the owner selects a host again.
  const [choice, setChoice] = useState<ClaimOption | null>();
  const selected = choice === undefined ? options[0] : choice && options.find(o => o.value === choice.value && o.host === choice.host);
  // The server's claims, with the claims and sites later answers carried; new server data (after a refresh) replaces them.
  const [views, setViews] = useState(claims);
  const [fromServer, setFromServer] = useState(claims);
  if (claims !== fromServer) {
    setFromServer(claims);
    setTokens(t => Object.fromEntries(claims.filter(c => c.canStartOver && t[c.id]).map(c => [c.id, t[c.id]!])));
    setViews(claims);
  }

  /** Puts what an answer carried into the claim's panel. */
  const merge = (claimId: string, change: Partial<AccountClaimView>) => setViews((vs) => vs.map((v) => (v.id === claimId ? { ...v, ...change } : v)));

  /** Posts `body` to `path`; shows the answer's message under `key` (a claim id, or "new": the section); keeps a returned token. */
  const send = (path: string, body: Record<string, string>, key: string) =>
    run(key, async signal => {
      if (reading) return;
      const prior = views.find(v => v.id === key);
      const host = prior?.host ?? body.expectedHost;
      if (!host) return;
      const publishing = path.startsWith("/api/publish");
      const rotating = key === "new" || path === "/api/claims/start-over";
      setStatuses((s) => ({ ...s, new: null, [key]: null }));
      const timeoutMs = publishing || path === "/api/claims/check" ? 45_000 : 30_000;
      const res = await postJson<Answer>(path, body, { signal, session, timeoutMs });
      if (signal.aborted) return;
      const status = statusOf(res, T.unavailable, "/account");
      const answer = res.body;
      const view = matchesClaim(answer?.claim, host, prior?.id) ? answer.claim : null;
      const site = matchesSite(answer?.site, host, window.location.origin) ? answer.site : undefined;
      const token = answer?.token;
      const success = res.ok && res.status === (key === "new" ? 201 : 200) && (
        rotating ? view?.status === "pending" && view.method === (body.method ?? prior?.method) && typeof token === "string" && /^[a-f0-9]{32}$/.test(token) :
        path === "/api/claims/check" ? !!view && view.method === prior?.method :
        path === "/api/claims/remove" ? answer?.removed === true :
        path === "/api/publish" ? !!site && !site.error :
        path === "/api/publish/remove" && answer?.site === null
      );
      if (!success && !refused(res)) {
        if (rotating) setTokens(t => ({ ...t, [key]: "" }));
        const text = publishing ? "Retrofit could not confirm the change. Check the publication in your account and open the public page." :
          rotating ? "Retrofit could not confirm the token. Check this site in your account. Choose Start over if you need a new token." :
          "Retrofit could not confirm the change. Check your sites before trying again.";
        setStatuses(s => ({ ...s, new: publishing ? { ok: false, text, href: publishedPath(host), linkText: "Check public page" } : unconfirmed(text) }));
        refresh(() => router.refresh());
        return;
      }
      const shown: Record<string, Status> = { [key]: status };
      if (key === "new" && res.status === 409 && answer?.error === "host_changed") {
        setChoice(null);
        if (body.source?.startsWith("analysis:")) {
          shown.new = { ...status, href: `/r/${body.source.slice("analysis:".length)}`, linkText: T.reopen };
        }
        router.refresh();
      }
      // A publish answer (`key` is the claim's id).
      if (path === "/api/publish" && site && (success || ["not_newer", "generation_failed", "no_analysis", "too_large"].includes(String(answer?.error)))) merge(key, { site });
      if (path === "/api/publish/remove" && (success || (res.status === 404 && answer?.error === "not_found"))) merge(key, { site: null });
      if (success && rotating && view && typeof token === "string") {
        setTokens((t) => ({ ...t, [view.id]: token }));
        // The panel says what to do with the token; that it is there is the section's message (a new claim) or the panel's own.
        shown[view.id] = { ok: true, text: key === "new" ? T.addShown[view.method] : `${status.text} ${T.addShown[view.method]}` };
      }
      if (success && path === "/api/claims/remove") {
        setTokens(t => ({ ...t, [key]: "" }));
        setViews((vs) => vs.filter((v) => v.id !== key));
        shown.new = { ...status, text: `${host}: ${status.text}` };
      } else if (!publishing && view && prior && (success || (res.status === 409 &&
          (view.status === "verified" || view.status === "superseded") && answer?.error === view.status))) {
        if (!view.canStartOver) setTokens(t => ({ ...t, [key]: "" }));
        merge(view.id, { ...view, site: prior.site });
      }
      if (success && key === "new") setChoice(undefined);
      if (success && (key === "new" || path === "/api/claims/remove")) refresh(() => router.refresh());
      setStatuses((s) => ({ ...s, ...shown }));
    });

  function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    void send("/api/claims", { source: selected.value, expectedHost: selected.host, method: String(form.get("method") ?? "meta") }, "new");
  }

  return (
    <section className="fi-account-section fi-account-claims" data-testid="claims" {...section}>
      <MonoLabel aria-hidden="true" className="fi-account-label">{T.heading}</MonoLabel>
      <div className="fi-account-claims-intro">
        <h2 ref={heading} tabIndex={-1} className="fi-display fi-account-section-title">{T.heading}</h2>
        <p>{T.intro}</p>
      </div>
      {options.length === 0 ? (
        <p className="mt-2">
          {views.length === 0 ? T.noSources : T.noMoreSources}{" "}
          <a href="/" className="underline">
            {ACCOUNT_TEXT.analyze}
          </a>
        </p>
      ) : (
        <Panel>
          <form method="post" action="/api/claims" onSubmit={onCreate} className="fi-claim-form">
            <label className="fi-claim-source">
              <MonoLabel>{T.sourceLabel}</MonoLabel>
              <Select name="source" required value={selected?.value ?? ""} onChange={event => setChoice(options.find(o => o.value === event.target.value) ?? null)}>
                {!selected ? <option value="" disabled>{T.chooseSite}</option> : null}
                {options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </label>
            <fieldset>
              <legend className="fi-mono">{T.methodLegend}</legend>
              <label className="fi-choice">
                <input type="radio" name="method" value="meta" defaultChecked /> {T.methodMeta}
              </label>
              <label className="fi-choice">
                <input type="radio" name="method" value="dns" /> {T.methodDns}
              </label>
            </fieldset>
            <Button type="submit" display {...buttonState(hydrated && !!selected, reading || busy !== null)}>
              {busy === "new" ? T.busy : T.claimButton}
            </Button>
          </form>
        </Panel>
      )}
      <StatusMessage status={statuses.new ?? null} testId="claims-message" className="mt-2" />

      {views.length === 0 ? (
        <p className="mt-4">{T.noClaims}</p>
      ) : (
        <ul className="fi-claim-cards">
          {views.map((c) => (
            <ClaimPanel key={c.id} claim={c} token={tokens[c.id] ?? null} status={statuses[c.id] ?? null} working={busy === c.id} hydrated={hydrated} busy={reading || busy !== null} send={(path, body) => send(path, { claimId: c.id, ...body }, c.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ClaimPanel(p: { claim: AccountClaimView; token: string | null; status: Status | null; working: boolean; hydrated: boolean; busy: boolean; send: (path: string, body?: Record<string, string>) => Promise<void> }) {
  const { claim: c, token } = p;
  const action = (path: string, body: Record<string, string> = {}) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void p.send(path, body);
  };
  const name = (label: string) => T.buttonName(label, c.host);
  const button = (label: string, path: string, body?: Record<string, string>, primary = false) => (
    <form method="post" action={path} onSubmit={action(path, body)}>
      <Button type="submit" aria-label={name(label)} tone={primary ? "primary" : "quiet"} {...buttonState(p.hydrated, p.busy)}>
        {label}
      </Button>
    </form>
  );
  const stage = claimStage(c);

  return (
    <li className="fi-claim-sheet" data-testid="claim" data-host={c.host} data-claim-state={c.status}>
      <MonoLabel className="fi-claim-stage" data-testid="claim-stage" data-tone={stage.tone} aria-hidden="true">{stage.label}</MonoLabel>
      <div className="fi-claim-body">
        <p tabIndex={-1} className="fi-display fi-claim-host">{c.host}</p>
        <p className="fi-claim-status" data-testid="claim-status">
          {c.statusText}
          {c.status === "lapsed" && c.site ? ` ${T.lapsedPaused}` : null}
        </p>
        {token ? (
          <div className="fi-claim-token" data-testid="claim-token">
            <p>{c.method === "meta" ? T.addTag(c.url) : T.addRecord(c.recordName)}</p>
            <CodeBlock>{c.method === "meta" ? T.metaTag(token) : T.txtValue(token)}</CodeBlock>
            <p>{T.tokenOnce}</p>
          </div>
        ) : c.canStartOver ? (
          <p>{c.where}</p>
        ) : null}
        {c.reason ? <p data-testid="claim-reason">{c.reason}</p> : null}
        <p className="fi-account-date">{c.lastChecked}</p>
        <div className="fi-account-actions">
          {c.canCheck ? button(p.working ? T.busy : T.checkAgain, "/api/claims/check", {}, true) : null}
          {c.canStartOver ? button(T.startOver, "/api/claims/start-over") : null}
          {c.canStartOver ? button(c.method === "meta" ? T.useDns : T.useMeta, "/api/claims/start-over", { method: c.method === "meta" ? "dns" : "meta" }) : null}
          {c.status === "verified" || c.site ? (
            <ConfirmButton label={T.remove} question={T.removeQuestion(c.host, c.site !== null)} confirm={T.removeConfirm} cancel={T.removeCancel} name={name} hydrated={p.hydrated} busy={p.busy} onConfirm={() => void p.send("/api/claims/remove")} />
          ) : (
            button(T.remove, "/api/claims/remove")
          )}
        </div>
        <PublishControls verified={c.status === "verified"} site={c.site} button={(label, path, primary) => button(label, path, { host: c.host }, primary)} />
        <StatusMessage status={p.status} testId="claim-message" />
      </div>
    </li>
  );
}
