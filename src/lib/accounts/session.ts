import type { VerifiedAccount } from "@/lib/auth/gateway";
import type { Config } from "@/lib/config";
import { buildCookie, cookieValue, hostCookieName } from "@/lib/security/cookies";
import { newToken, sha256Hex, TOKEN_PATTERN } from "@/lib/security/tokens";
import type { AccountData } from "./data";
import type { Clock } from "@/lib/store/types";

/**
 * Retrofit's own account sessions (parent plan, "Accounts and sessions").
 * After Supabase Auth verifies the email link, Retrofit issues `retrofit_account` (`__Host-retrofit_account` over https):
 * a random 128-bit id. The account adapter keeps the record under the id's SHA-256 only,
 * so a Store dump signs nobody in, and no secret is needed to check a cookie.
 *
 * The record is the session: it lives 30 days after its last use (refreshed at
 * most once a day, so one account call per request). The
 * cookie itself carries the browser maximum lifetime; a cookie whose record is
 * gone or expired is simply not signed in. Each account keeps at most
 * MAX_SESSIONS_PER_ACCOUNT sessions. Deletion also sweeps sessions missing from an older index.
 */

/** The cookie's base name; accountCookieName gives the one in use. */
export const ACCOUNT_COOKIE = "retrofit_account";

type CookieConfig = Pick<Config, "publicOrigin">;
export const accountCookieName = (config: CookieConfig) => hostCookieName(ACCOUNT_COOKIE, config);
export const ACCOUNT_SESSION_TTL_S = 30 * 24 * 3600;
/** A record is rewritten (its TTL renewed) when it was last refreshed this long ago. */
export const ACCOUNT_SESSION_REFRESH_S = 24 * 3600;
/** The browser's limit for a cookie lifetime (400 days); the Store record decides the session's end. */
export const ACCOUNT_COOKIE_MAX_AGE_S = 400 * 24 * 3600;
export const MAX_SESSIONS_PER_ACCOUNT = 10;

/** The signed-in account of a request. */
export interface Account {
  readonly accountId: string;
  readonly email: string;
  /** SHA-256 of the session id: this session's Store key. */
  readonly sessionHash: string;
}

type SessionDeps = { readonly accounts: AccountData; readonly clock: Clock };
export const expectedSession = (hash: string, finish = false) => sha256Hex((finish ? "finish-deletion:" : "account-form:") + hash);

/** A sign-in for an account that is being, or was just, deleted. */
export class AccountDeleting extends Error {
  override readonly name = "AccountDeleting";
}

export const accountSetCookie = (token: string, config: CookieConfig, secure: boolean) => buildCookie(accountCookieName(config), token, { path: "/", maxAge: ACCOUNT_COOKIE_MAX_AGE_S, secure });
export const accountClearCookie = (config: CookieConfig, secure: boolean) => buildCookie(accountCookieName(config), "", { path: "/", maxAge: 0, secure });

/** The account cookie's session id, or null when absent or malformed. */
export function readAccountToken(request: Request, config: CookieConfig): string | null {
  const value = cookieValue(request.headers.get("cookie"), accountCookieName(config));
  return value !== null && TOKEN_PATTERN.test(value) ? value : null;
}

/** Only a fresh provider proof may replace a deletion grant. Ordinary readers never get one. */
export async function createAccountSession(deps: SessionDeps, account: VerifiedAccount, replace: Pick<Account, "accountId" | "sessionHash"> | null = null, verifiedAt = 0) {
  const token = newToken();
  const outcome = await deps.accounts.issueSession(sha256Hex(token), {
    accountId: account.userId, email: account.email, createdAt: deps.clock(), verifiedAt,
    replaceHash: replace?.sessionHash ?? null, replaceAccountId: replace?.accountId ?? null,
  });
  if (outcome === "refused") throw new AccountDeleting("the account is being deleted");
  return { token, recovery: outcome === "recovery" };
}

export async function readAccountAccess(token: string | null | undefined, deps: SessionDeps, renew = true) {
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const sessionHash = sha256Hex(token);
  const access = await deps.accounts.readSession(sessionHash, deps.clock(), renew);
  return access && { ...access, sessionHash };
}

export async function readAccountByToken(token: string | null | undefined, deps: SessionDeps): Promise<Account | null> {
  const account = await readAccountAccess(token, deps);
  return account && "email" in account ? account : null;
}

export function readAccount(request: Request, deps: SessionDeps & { readonly config: CookieConfig }): Promise<Account | null> {
  return readAccountByToken(readAccountToken(request, deps.config), deps);
}
