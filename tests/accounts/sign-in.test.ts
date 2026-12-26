import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RETURN, safeReturnTo } from "@/lib/accounts/return-to";
import { handleSignIn, rememberBrowser } from "@/lib/api/sign-in";
import { SIGN_IN_TEXT } from "@/lib/site/sign-in-texts";
import { captureConsole, fakeClock, postRequest, PUBLIC_ORIGIN, SIGN_IN_COOKIE, storeDump, testDeps } from "../helpers/server-deps";

const signIn = (body: unknown, o: Parameters<typeof postRequest>[2] = {}) => postRequest("/api/auth/sign-in", body, o);
// 10:20 UTC (fakeClock's start): the hourly windows end at 11:00 UTC.
const WINDOW_END = "2026-11-15T11:00:00.000Z";

afterEach(() => vi.restoreAllMocks());

describe("POST /api/auth/sign-in", () => {
  // Fails if the answer tells whether an address already has an account (status, body or cookie shape).
  it("gives the same answer for a known and an unknown address", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    await d.auth.signInWithOtp("known@example.test", `${PUBLIC_ORIGIN}/auth/confirm`);
    const known = await handleSignIn(signIn({ email: "known@example.test" }, { ip: "203.0.113.1" }), d);
    const unknown = await handleSignIn(signIn({ email: "new@example.test" }, { ip: "203.0.113.2" }), d);
    expect([known.status, unknown.status]).toEqual([200, 200]);
    expect(await known.json()).toEqual(await unknown.json());
    expect(known.headers.get("set-cookie")?.replace(/=[0-9a-f]{32}/, "=x")).toBe(unknown.headers.get("set-cookie")?.replace(/=[0-9a-f]{32}/, "=x"));
    expect(d.fixtureAuth.latestLink("new@example.test")).toMatch(/\/auth\/confirm\?token_hash=/);
  });

  // Fails if the provider receives a redirect target other than Retrofit's own confirm route.
  it("asks the provider for a link to PUBLIC_ORIGIN/auth/confirm whatever returnTo says", async () => {
    const d = testDeps();
    await handleSignIn(signIn({ email: "a@example.test", returnTo: "https://evil.example/" }), d);
    expect(d.fixtureAuth.sent.map((s) => s.redirectTo)).toEqual([`${PUBLIC_ORIGIN}/auth/confirm`]);
  });

  // Fails if the per-network limit is missing, counts wrong, or the 429 lacks the window's end.
  it("limits one network to 5 links an hour and answers 429 with retryAt", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    for (let i = 0; i < 5; i++) expect((await handleSignIn(signIn({ email: `n${i}@example.test` }), d)).status).toBe(200);
    const refused = await handleSignIn(signIn({ email: "n6@example.test" }), d);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "limit", message: SIGN_IN_TEXT.limit(new Date(WINDOW_END)), retryAt: WINDOW_END });
    expect(d.fixtureAuth.latestLink("n6@example.test")).toBeNull();
  });

  // SE-M1. Fails if one IPv6 host counts as many networks: it could use up the project's email limit alone.
  it("counts an IPv6 /64 as one network", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    const ask = async (n: number, ip: string) => (await handleSignIn(signIn({ email: `v${n}@example.test` }, { ip }), d)).status;
    for (let n = 0; n < 5; n++) expect(await ask(n, `2001:db8:a:b::${n + 1}`)).toBe(200);
    expect(await ask(6, "2001:db8:a:b:c::9")).toBe(429);
    expect(await ask(7, "2001:db8:a:c::1")).toBe(200);
  });

  // Fails if one address can be sent more than 3 links an hour by spreading the requests over networks.
  it("limits one address to 3 links an hour across networks, in any letter case", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    for (let i = 0; i < 3; i++) expect((await handleSignIn(signIn({ email: i === 1 ? "Target@Example.test" : "target@example.test" }, { ip: `198.51.100.${i}` }), d)).status).toBe(200);
    const refused = await handleSignIn(signIn({ email: "target@example.test" }, { ip: "198.51.100.9" }), d);
    expect(refused.status).toBe(429);
    expect(((await refused.json()) as { retryAt: string }).retryAt).toBe(WINDOW_END);
    expect(d.fixtureAuth.sent).toHaveLength(3);
  });

  // Strix 2026-11-25. Fails if one network can use up an address's hourly links, so that its owner cannot ask for one elsewhere.
  it("limits one network to 2 links an hour for one address; another network still gets one", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    const ask = async (ip: string) => (await handleSignIn(signIn({ email: "target@example.test" }, { ip }), d)).status;
    expect([await ask("198.51.100.1"), await ask("198.51.100.1"), await ask("198.51.100.1"), await ask("198.51.100.1")]).toEqual([200, 200, 429, 429]);
    expect(await ask("203.0.113.9")).toBe(200);
  });

  // Strix 2026-11-25. Fails if strangers who use up an address's links lock out its owner on a browser that signed in before, if the reserve
  // is more than one link an hour for the address, or another browser, or the same browser for another address, gets it.
  it("keeps one more link for a browser that signed in to the address before", async () => {
    const clock = fakeClock();
    const d = testDeps({ clock: clock.clock });
    const [mine, phone] = ["a", "c"].map((c) => c.repeat(32)) as [string, string];
    for (const token of [mine, phone]) await rememberBrowser(d, "target@example.test", token);
    const useUp = async () => {
      for (let i = 0; i < 4; i++) await handleSignIn(signIn({ email: "target@example.test" }, { ip: `198.51.100.${i}` }), d);
    };
    const ask = async (token: string | null, ip: string, email = "target@example.test") => (await handleSignIn(signIn({ email }, { ip, cookie: token ? `retrofit_visitor=${token}` : "" }), d)).status;
    await useUp();
    expect([await ask(null, "203.0.113.1"), await ask("b".repeat(32), "203.0.113.1")]).toEqual([429, 429]);
    expect([await ask(mine, "203.0.113.2"), await ask(mine, "203.0.113.3"), await ask(phone, "203.0.113.4")]).toEqual([200, 429, 429]);
    // Amazon SES was told 3 an hour for an address; its own browser can get one more, and no more.
    expect(d.fixtureAuth.sent.filter((m) => m.email === "target@example.test")).toHaveLength(4);
    expect([await ask(mine, "203.0.113.6", "x@example.test"), await ask(mine, "203.0.113.6", "x@example.test"), await ask(mine, "203.0.113.6", "x@example.test")]).toEqual([200, 200, 429]);
    // The browser is forgotten with the visitor cookie's life.
    clock.advance(31 * 86_400_000);
    await useUp();
    expect(await ask(mine, "203.0.113.7")).toBe(429);
    expect(storeDump(d.backing)).not.toContain("target@example.test");
  });

  // Fails if the raw address is used as a Store key or value, or reaches a log line.
  it("keeps the address out of the Store and the logs", async () => {
    const lines: string[] = [];
    captureConsole(lines);
    const d = testDeps();
    await handleSignIn(signIn({ email: "private.person@example.test" }), d);
    d.fixtureAuth.fail("signInWithOtp");
    await handleSignIn(signIn({ email: "private.person@example.test" }), d);
    expect(storeDump(d.backing)).not.toContain("private.person");
    expect(lines.join("\n")).not.toContain("private.person");
  });

  // Fails if a provider failure is reported as success, or the visitor loses the fallback address.
  it("answers 503 with the mail-unavailable text when the provider cannot send", async () => {
    const d = testDeps();
    d.fixtureAuth.fail("signInWithOtp");
    const res = await handleSignIn(signIn({ email: "a@example.test" }), d);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "mail_unavailable", message: "Retrofit could not confirm delivery. Check your email first. If the link is missing or fails, try again or email retrofit@thecreativetoken.com." });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  // Fails if the provider's own resend limit is shown as an outage instead of a short wait.
  it("answers 429 with a one-minute wait when the provider refuses to send again so soon", async () => {
    const clock = fakeClock();
    const d = testDeps({ clock: clock.clock });
    d.fixtureAuth.fail("signInWithOtp", "rate_limited");
    const res = await handleSignIn(signIn({ email: "a@example.test" }), d);
    expect(res.status).toBe(429);
    const retryAt = new Date(clock.now() + 60_000);
    expect(await res.json()).toEqual({ error: "wait", message: SIGN_IN_TEXT.wait(retryAt), retryAt: retryAt.toISOString() });
  });

  // P2-R2. Fails if the project-wide email limit is shown as a one-minute wait, or the visitor loses the fallback address.
  it("answers the project-wide email limit with try-again-later text and the lead address, without a retry time", async () => {
    const d = testDeps();
    d.fixtureAuth.fail("signInWithOtp", "project_limited");
    const res = await handleSignIn(signIn({ email: "a@example.test" }), d);
    expect(res.status).toBe(429);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ error: "mail_busy", message: SIGN_IN_TEXT.mailBusy });
    expect(SIGN_IN_TEXT.mailBusy).toContain("retrofit@thecreativetoken.com");
    expect(SIGN_IN_TEXT.mailBusy).not.toMatch(/minute/);
  });

  // Fails if another site can make Retrofit email people, or a bad body reaches the provider.
  it("refuses a cross-origin post, an invalid address and a large body before sending anything", async () => {
    const d = testDeps();
    expect((await handleSignIn(signIn({ email: "a@example.test" }, { fetchSite: "cross-site", origin: "https://evil.example" }), d)).status).toBe(403);
    const bad = await handleSignIn(signIn({ email: "not an email" }), d);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_email", message: SIGN_IN_TEXT.invalidEmail });
    expect((await handleSignIn(signIn("{not json"), d)).status).toBe(400);
    expect((await handleSignIn(signIn({ email: `${"a".repeat(3000)}@example.test` }), d)).status).toBe(413);
    expect(d.fixtureAuth.calls).toEqual([]);
  });

  // Fails if the browser that asked is not marked (confirm would attach analyses for any browser that opens the link).
  it("marks the asking browser with an HttpOnly, host-locked cookie for one hour", async () => {
    const d = testDeps();
    const res = await handleSignIn(signIn({ email: "a@example.test", returnTo: "/r/0123" }), d);
    const cookie = (res.headers.get("set-cookie") ?? "").split("; ");
    expect(cookie[0]).toMatch(new RegExp(`^${SIGN_IN_COOKIE}=[0-9a-f]{32}$`));
    expect(cookie).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=3600", "Secure"]));
  });
});

describe("returnTo", () => {
  // Fails if any form of another origin, a scheme, a protocol-relative or backslash path, or a control character passes.
  it.each([
    ["https://evil.example/r/x"],
    ["//evil.example/r/x"],
    ["/\\evil.example"],
    ["\\\\evil.example"],
    ["javascript:alert(1)"],
    ["/r/x\nSet-Cookie: a=b"],
    ["/r/\u0000x"],
    ["r/relative"],
    ["/api/account/delete"],
    ["/auth/confirm?token_hash=x"],
    [""],
    [`/${"a".repeat(600)}`],
  ])("refuses %j and falls back to /account", (raw) => {
    expect(safeReturnTo(raw)).toBe(DEFAULT_RETURN);
    expect(DEFAULT_RETURN).toBe("/account");
  });

  // Fails if a same-origin page the visitor started from is not kept (with its query).
  it.each([["/r/0123456789abcdef0123456789abcdef"], ["/account"], ["/pricing?plan=pro"]])("keeps %j", (raw) => {
    expect(safeReturnTo(raw)).toBe(raw);
  });

  it("refuses a value that is not a string", () => {
    expect(safeReturnTo(undefined)).toBe(DEFAULT_RETURN);
    expect(safeReturnTo(["/r/x"])).toBe(DEFAULT_RETURN);
  });
});
