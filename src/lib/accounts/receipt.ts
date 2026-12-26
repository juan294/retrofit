import { createHmac } from "node:crypto";
import { sameHash } from "@/lib/analysis/visitor";
import type { Config } from "@/lib/config";
import { buildCookie, cookieValue, hostCookieName } from "@/lib/security/cookies";
import { sha256Hex, TOKEN_PATTERN } from "@/lib/security/tokens";
import { accountCookieName } from "./session";

export const DELETION_COOKIE = "retrofit_deleted";
export const DELETION_TTL_S = 300;
type ReceiptConfig = Pick<Config, "publicOrigin" | "sessionSecret">;

function signature(hash: string, expires: number, config: ReceiptConfig): string {
  return createHmac("sha256", config.sessionSecret).update(`retrofit-deleted-v1.${hash}.${expires}`).digest("base64url");
}

/** A notice for this browser only. Never put the account ID, session hash or token in it. */
export function deletionCookie(config: ReceiptConfig, secure: boolean, hash?: string): string {
  const expires = Date.now() + DELETION_TTL_S * 1000;
  const value = hash ? `${expires}.${signature(hash, expires, config)}` : "";
  return buildCookie(hostCookieName(DELETION_COOKIE, config), value, { path: "/", maxAge: hash ? DELETION_TTL_S : 0, secure });
}

/** Only a matching receipt can clear a cookie or display success. A stale one is still consumed. */
export function deletionReceipt(header: string | null, config: ReceiptConfig): "absent" | "stale" | "matched" {
  const receipt = cookieValue(header, hostCookieName(DELETION_COOKIE, config));
  if (receipt === null) return "absent";
  const token = cookieValue(header, accountCookieName(config));
  const expires = Number(receipt.split(".", 1)[0]);
  if (!token || !TOKEN_PATTERN.test(token) || !Number.isSafeInteger(expires) || expires <= Date.now()) return "stale";
  return sameHash(receipt, `${expires}.${signature(sha256Hex(token), expires, config)}`) ? "matched" : "stale";
}
