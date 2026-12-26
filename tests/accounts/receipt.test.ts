import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAccountSession, readAccountByToken } from "@/lib/accounts/session";
import { handleAccountDelete } from "@/lib/api/account-delete";
import { sha256Hex } from "@/lib/security/tokens";
import { proxy } from "@/proxy";
import { ACCOUNT_COOKIE, cookieFrom, postRequest, PUBLIC_ORIGIN, testDeps } from "../helpers/server-deps";

await vi.hoisted(async () => {
  Object.assign(globalThis, { AsyncLocalStorage: (await import("node:async_hooks")).AsyncLocalStorage });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function prepared() {
  const d = testDeps();
  vi.stubEnv("PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  vi.stubEnv("SESSION_SECRET", d.config.sessionSecret);
  const email = "owner@example.test";
  await d.auth.signInWithOtp(email, `${PUBLIC_ORIGIN}/auth/confirm`);
  const userId = d.fixtureAuth.userIdOf(email)!;
  await d.accounts.ensureProfile(userId);
  const { token } = await createAccountSession(d, { userId, email });
  const cookie = `${ACCOUNT_COOKIE}=${token}`;
  const post = (body: string) => handleAccountDelete(postRequest("/api/account/delete", body, { cookie }), d);
  return { d, cookie, email, userId, token, post };
}

describe("account deletion confirmation", () => {
  it.each(["confirm=yes", `confirm=yes&expectedSession=${"f".repeat(64)}`])("rejects a missing or stale form binding before contacting providers (%s)", async (body) => {
    const { d, userId, token, post } = await prepared();
    const res = await post(body);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account?delete=stale`);
    expect(res.headers.has("set-cookie")).toBe(false);
    expect(d.fixtureAuth.calls).toEqual(["signInWithOtp"]);
    expect(await d.accounts.getProfile(userId)).not.toBeNull();
    expect(await readAccountByToken(token, d)).toMatchObject({ accountId: userId });
  });

  it("only clears the revoked session on a matching return within five minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { token, userId, email, cookie, post } = await prepared();
    const hash = sha256Hex(token);
    const res = await post(`confirm=yes&expectedSession=${sha256Hex("account-form:" + hash)}`);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?account=deleted`);
    const value = res.headers.get("set-cookie") ?? "";
    expect(value).toMatch(/^__Host-retrofit_deleted=[^;]+; HttpOnly; SameSite=Lax; Path=\/; Max-Age=300; Secure$/);
    for (const secret of [token, hash, email, userId]) expect(value).not.toContain(secret);
    const receipt = cookieFrom(res);
    const returning = (account: string, proof = receipt, path = "/sign-in?account=deleted") =>
      proxy(new NextRequest(PUBLIC_ORIGIN + path, { headers: { cookie: `${account}; ${proof}` } })).headers.get("set-cookie") ?? "";
    expect(returning(cookie)).toContain(`${ACCOUNT_COOKIE}=;`);
    expect(returning(cookie)).toContain("__Host-retrofit_deleted=;");
    expect(returning(cookie, receipt, "/sign-in")).toBe("");
    expect(returning(`${ACCOUNT_COOKIE}=${"e".repeat(32)}`)).not.toContain(ACCOUNT_COOKIE);
    expect(returning("")).not.toContain(ACCOUNT_COOKIE);
    expect(returning(cookie, receipt + "x")).not.toContain(ACCOUNT_COOKIE);
    vi.advanceTimersByTime(300_000);
    expect(returning(cookie)).not.toContain(ACCOUNT_COOKIE);
  });
});
