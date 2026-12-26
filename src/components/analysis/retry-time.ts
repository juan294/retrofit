import type { RequestFailure } from "./request";

/**
 * Server texts give retry times as "HH:MM UTC". When the body also carries
 * `retryAt`, show that moment in the visitor's own time zone instead.
 */
export function localizeRetry(message: string, retryAt: string | undefined, locale?: string): string {
  if (!retryAt) return message;
  const at = new Date(retryAt);
  if (Number.isNaN(at.getTime())) return message;
  const local = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return message.replace(/\b\d{2}:\d{2} UTC\b/, local);
}

/** A home outage can span days. Never round its deadline down to an earlier second. */
export function retryMessage(failure: RequestFailure, waiting: boolean, locale?: string): string {
  const { code, message, retryAt } = failure;
  if (code !== "home_unavailable" || !retryAt) return localizeRetry(message, retryAt, locale);
  const at = Date.parse(retryAt);
  if (!Number.isFinite(at)) return message;
  if (!waiting) return "You can try this address again now.";
  const local = new Date(Math.ceil(at / 1000) * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "medium" });
  return `${message} Try again after ${local}.`;
}
