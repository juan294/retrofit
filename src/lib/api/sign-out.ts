import { accountClearCookie, readAccountToken } from "@/lib/accounts/session";
import { sha256Hex } from "@/lib/security/tokens";
import { isSameOrigin } from "@/lib/analysis/run";
import { isSecureRequest } from "@/lib/analysis/visitor";
import type { ServerDeps } from "@/lib/server/runtime";
import { SIGN_IN_TEXT } from "@/lib/site/sign-in-texts";
import { json, seeOther } from "./json";

/**
 * POST /api/auth/sign-out (the account page's form) -> 303 to the home page. Same-origin only (403).
 * Deletes this session's Store record and clears the cookie. When the Store fails, the cookie is
 * still cleared, so the browser is signed out; the record then expires on its own.
 */
export async function handleSignOut(request: Request, deps: Pick<ServerDeps, "config" | "accounts">): Promise<Response> {
  if (!isSameOrigin(request, deps.config)) return json(403, { error: "cross_origin", message: SIGN_IN_TEXT.crossOrigin });
  try {
    const token = readAccountToken(request, deps.config);
    if (token) await deps.accounts.endSession(sha256Hex(token));
  } catch (e) {
    console.error("POST /api/auth/sign-out failed:", e instanceof Error ? e.name : "unknown error");
  }
  return seeOther(deps, "/", [accountClearCookie(deps.config, isSecureRequest(request, deps.config))]);
}
