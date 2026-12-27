import { signInHref } from "@/lib/accounts/return-to";
import { PLAN_TEXT } from "@/lib/site/plan-texts";
import { localizeRetry } from "./analysis/retry-time";

/** The fields that Retrofit's own JSON answers share. */
interface AnswerFields {
  readonly error?: unknown;
  readonly message?: unknown;
  readonly retryAt?: unknown;
  readonly href?: unknown;
}

export interface PostAnswer<T> {
  /** 0 when there is no usable response. The server may have committed the request. */
  readonly status: number;
  readonly ok: boolean;
  readonly body: (T & AnswerFields) | null;
}

/** What a page shows of an answer (StatusMessage). */
export interface Status {
  readonly ok: boolean;
  readonly text: string;
  readonly href?: string;
  readonly linkText?: string;
}

interface Submission {
  signal?: AbortSignal;
  session?: string | null;
  timeoutMs?: number;
}

/** One deadline for headers and the entire JSON object. No replay, including on redirects. */
async function requestJson<T>(path: string, payload: { body: unknown } | null, options: Submission): Promise<PostAnswer<T>> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), options.timeoutMs ?? 30_000);
  const { session } = options;
  const signal = options.signal ? AbortSignal.any([options.signal, deadline.signal]) : deadline.signal;
  try {
    const headers = new Headers();
    if (session) headers.set("x-retrofit-session", session);
    if (payload) headers.set("content-type", "application/json");
    const init = payload ? { method: "POST", body: JSON.stringify(payload.body) } : { method: "GET" };
    const res = await fetch(path, { ...init, headers, signal, credentials: "same-origin", redirect: "error", cache: "no-store" });
    const data: unknown = await res.json().catch(() => null);
    signal.throwIfAborted();
    const body = data && typeof data === "object" && !Array.isArray(data) ? data as PostAnswer<T>["body"] : null;
    return { status: res.status, ok: res.ok && body !== null && body.error === undefined, body };
  } catch {
    return { status: 0, ok: false, body: null };
  } finally {
    clearTimeout(timer);
  }
}

/** Transport only. The caller checks the operation's status and proof before showing success. */
export function postJson<T = object>(path: string, body: unknown, options: Submission = {}): Promise<PostAnswer<T>> {
  return requestJson(path, { body }, options);
}

export function checkJson<T>(path: string, options: Submission): Promise<PostAnswer<T>> {
  return requestJson<T>(path, null, { timeoutMs: 10_000, ...options });
}

export function refused({ status, body }: PostAnswer<unknown>): boolean {
  return ((status >= 400 && status < 500 && status !== 408) || (status === 503 && body?.error === "billing_unavailable")) && typeof body?.error === "string" && !!body.error &&
    typeof body.message === "string" && !!body.message.trim();
}

export const unconfirmed = (text: string): Status => ({
  ok: false, text, href: "/account", linkText: "Check account",
});

/**
 * The answer's message (`unavailable` without one), with a refusal's retry time in the visitor's own zone and
 * its next step: the sign-in page for a signed-out visitor, returning to `returnTo`, or the plans link it names.
 */
export function statusOf({ status, ok, body }: PostAnswer<unknown>, unavailable: string, returnTo: string): Status {
  const message = typeof body?.message === "string" ? body.message : unavailable;
  const text = ok ? message : localizeRetry(message, typeof body?.retryAt === "string" ? body.retryAt : undefined);
  if (body?.error === "stale_session") return { ok: false, text, href: returnTo, linkText: "Reopen page" };
  if (status === 401) return { ok, text, href: signInHref(returnTo), linkText: PLAN_TEXT.signIn };
  return { ok, text, ...(body?.href === "/pricing" ? { href: "/pricing", linkText: PLAN_TEXT.seePlans } : {}) };
}
