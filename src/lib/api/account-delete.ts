import { deleteAccount } from "@/lib/accounts/delete";
import { deletionCookie } from "@/lib/accounts/receipt";
import { signInHref } from "@/lib/accounts/return-to";
import { expectedSession, readAccountAccess, readAccountToken } from "@/lib/accounts/session";
import { isSameOrigin } from "@/lib/analysis/run";
import { isSecureRequest } from "@/lib/analysis/visitor";
import type { ServerDeps } from "@/lib/server/runtime";
import { ACCOUNT_TEXT } from "@/lib/site/account-texts";
import { readSmallBody } from "./body";
import { json, seeOther } from "./json";

/** The account page's notice for each failure before and after a confirmed plan cancellation. */
const NOTICE = { subscription: ["subscription", "subscription"], data: ["failed", "cancelled"], user: ["partial", "partial-cancelled"], unknown: ["unknown", "unknown"] } as const;

/** A native same-origin form. A delayed response must never clear a more recent sign-in. */
export async function handleAccountDelete(request: Request, deps: Pick<ServerDeps, "config" | "store" | "accounts" | "auth" | "billing" | "clock">): Promise<Response> {
  if (!isSameOrigin(request, deps.config)) return json(403, { error: "cross_origin", message: ACCOUNT_TEXT.crossOrigin });
  try {
    const account = await readAccountAccess(readAccountToken(request, deps.config), deps, false);
    if (!account) return seeOther(deps, signInHref("/account"));
    const text = await readSmallBody(request);
    const fields = new URLSearchParams(text === "too large" ? "" : text);
    if (fields.get("confirm") !== "yes") return seeOther(deps, "/account?delete=confirm");
    if (fields.get("expectedSession") !== expectedSession(account.sessionHash, "cancelled" in account)) return seeOther(deps, "/account?delete=stale");

    const { stage, cancelled } = await deleteAccount(deps, account);
    if (stage === "deleted") return seeOther(deps, "/sign-in?account=deleted", [deletionCookie(deps.config, isSecureRequest(request, deps.config), account.sessionHash)]);
    return seeOther(deps, `/account?delete=${NOTICE[stage][cancelled ? 1 : 0]}`);
  } catch (e) {
    console.error("POST /api/account/delete failed:", e instanceof Error ? e.name : "unknown error");
    return seeOther(deps, "/account?delete=unknown");
  }
}
