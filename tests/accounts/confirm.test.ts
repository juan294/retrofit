import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmAddressForm, ConfirmSignInForm } from "@/components/ConfirmSignInForm";
import { deleteAccount } from "@/lib/accounts/delete";
import { createAccountSession, readAccount, readAccountByToken, readAccountAccess } from "@/lib/accounts/session";
import { listAccountAnalyses } from "@/lib/analysis/account-list";
import { analysisKey, getAnalysis } from "@/lib/analysis/record";
import { handleAnalyze } from "@/lib/api/analyze";
import { confirmPageState, handleConfirm } from "@/lib/api/confirm";
import { handleSignIn, isRememberedBrowser, pendingSignIn, PENDING_TTL_S } from "@/lib/api/sign-in";
import { sha256Hex } from "@/lib/security/tokens";
import { SIGN_IN_TEXT } from "@/lib/site/sign-in-texts";
import { ACCOUNT_COOKIE, analyzeRequest, fakeClock, holdAllSlots, PENDING_COOKIE, postRequest, PUBLIC_ORIGIN, SIGN_IN_COOKIE, storeDump, testDeps, type TestDeps } from "../helpers/server-deps";

const VISITOR = `retrofit_visitor=${"a".repeat(32)}`;
const OTHER_VISITOR = `retrofit_visitor=${"b".repeat(32)}`;

/** The cookie values of every Set-Cookie header, by name. */
function setCookies(res: Response): Record<string, string> {
  return Object.fromEntries(res.headers.getSetCookie().map((c) => [c.slice(0, c.indexOf("=")), c]));
}
const valueOf = (setCookie: string | undefined) => setCookie?.split(";")[0]?.split("=")[1] ?? "";

/** Asks for a link as `visitor` and returns the emailed link and the sign-in cookie. */
async function askForLink(d: TestDeps, email: string, o: { visitor?: string; returnTo?: string } = {}) {
  const res = await handleSignIn(postRequest("/api/auth/sign-in", { email, returnTo: o.returnTo }, { cookie: o.visitor }), d);
  expect(res.status).toBe(200);
  const link = d.fixtureAuth.latestLink(email);
  if (!link) throw new Error("no link sent");
  return { link, signIn: `${SIGN_IN_COOKIE}=${valueOf(setCookies(res)[SIGN_IN_COOKIE])}` };
}

/** The confirm page's "Sign in" form post for `link` (its token_hash and type in the urlencoded body). */
function confirmPost(link: string, cookie?: string, o: { cross?: boolean } = {}): Request {
  const headers = new Headers({ "content-type": "application/x-www-form-urlencoded", "sec-fetch-site": o.cross ? "cross-site" : "same-origin" });
  if (o.cross) headers.set("origin", "https://evil.example");
  if (cookie) headers.set("cookie", cookie);
  return new Request(`${PUBLIC_ORIGIN}/auth/verify`, { method: "POST", headers, body: new URL(link).search.slice(1) });
}
const open = (d: TestDeps, link: string, cookie?: string) => handleConfirm(confirmPost(link, cookie), d);

const pendingToken = (cookie: string) => new RegExp(`${PENDING_COOKIE}=([^;]*)`).exec(cookie)?.[1] ?? "";
/** The address step's "Continue" (or Cancel) post. `shown`: the waiting sign-in whose address the page showed (default: the cookie's own). */
const proceed = (d: TestDeps, cookie: string, o: { cross?: boolean; shown?: string; action?: "continue" | "cancel" } = {}) =>
  handleConfirm(confirmPost(`${PUBLIC_ORIGIN}/auth/confirm?${o.action ?? "continue"}=yes&pending=${sha256Hex(pendingToken(o.shown ?? cookie))}`, cookie, o), d);
const ADDRESS_STEP = `${PUBLIC_ORIGIN}/auth/confirm?step=address`;
const pendingCookie = (res: Response) => `${PENDING_COOKIE}=${valueOf(setCookies(res)[PENDING_COOKIE])}`;

async function startAnalysis(d: TestDeps, cookie: string): Promise<string> {
  const res = await handleAnalyze(analyzeRequest({ url: "https://bakery.example.com" }, { cookie }), d);
  return ((await res.json()) as { id: string }).id;
}

afterEach(() => vi.restoreAllMocks());

describe("POST /auth/verify (the confirm page's Sign in button)", () => {
  it("does not restore an Auth identity removed between verification and issuance", async () => {
    const d = testDeps();
    const { link, signIn } = await askForLink(d, "gone@example.test");
    const auth = { ...d.auth, verifyOtp: async (...args: Parameters<typeof d.auth.verifyOtp>) => {
      const proof = await d.auth.verifyOtp(...args);
      if (proof.ok) await d.auth.deleteUser(proof.userId);
      return proof;
    } };
    const res = await handleConfirm(confirmPost(link, signIn), { ...d, auth });
    expect(setCookies(res)[ACCOUNT_COOKIE]).toBeUndefined();
  });

  it.each([true, false])("fresh proof after failed Auth removal only grants recovery, direct=%s", async (direct) => {
    const clock = fakeClock();
    const d = testDeps({ clock: clock.clock });
    const email = "recover@example.test";
    const first = await askForLink(d, email);
    const stale = pendingCookie(await open(d, first.link));
    const userId = d.fixtureAuth.userIdOf(email)!;
    const { token } = await createAccountSession(d, { userId, email }, null, d.clock());
    const account = (await readAccountByToken(token, d))!;
    clock.advance(1000);
    d.fixtureAuth.fail("deleteUser");
    expect(await deleteAccount(d, account)).toMatchObject({ stage: "user" });
    expect(setCookies(await proceed(d, stale))[ACCOUNT_COOKIE]).toBeUndefined();
    expect(await readAccountAccess(token, d)).toMatchObject({ cancelled: false });
    clock.advance(61_000);
    const fresh = await askForLink(d, email, { visitor: VISITOR, returnTo: "/pricing" });
    const old = await createAccountSession(d, { userId: crypto.randomUUID(), email: "other@example.test" }, null, d.clock());
    const reply = await open(d, fresh.link, direct ? `${VISITOR}; ${fresh.signIn}; ${ACCOUNT_COOKIE}=${old.token}` : OTHER_VISITOR);
    const res = direct ? reply : await proceed(d, pendingCookie(reply));
    expect(res.headers.get("location")).toBe(PUBLIC_ORIGIN + "/account");
    const replacement = valueOf(setCookies(res)[ACCOUNT_COOKIE]);
    if (direct) expect(await readAccountByToken(old.token, d)).toBeNull();
    else expect(await readAccountByToken(old.token, d)).not.toBeNull();
    expect(await readAccountByToken(replacement, d)).toBeNull();
    expect(await readAccountAccess(token, d)).toBeNull();
    const recovery = await readAccountAccess(replacement, d);
    expect(recovery).toMatchObject({ accountId: userId, cancelled: false });
    expect(await d.accounts.getProfile(userId)).toBeNull();
    d.fixtureAuth.heal();
    if (direct) {
      expect(await deleteAccount(d, recovery!)).toMatchObject({ stage: "deleted" });
    } else {
      const another = await askForLink(d, "switched@example.test");
      const next = await open(d, another.link, `${another.signIn}; ${ACCOUNT_COOKIE}=${replacement}`);
      expect(await readAccountByToken(valueOf(setCookies(next)[ACCOUNT_COOKIE]), d)).not.toBeNull();
      expect(await readAccountAccess(replacement, d)).toBeNull();
    }
  });

  // Fails if a confirmed link does not sign in (cookie, session), return to the starting page, or attach the visitor's analyses.
  it("sets retrofit_account, returns to the page sign-in started from and attaches the visitor's analyses", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    await holdAllSlots(d);
    const ids = [await startAnalysis(d, VISITOR), await startAnalysis(d, VISITOR)];
    const { link, signIn } = await askForLink(d, "person@example.test", { visitor: VISITOR, returnTo: `/r/${ids[0]}` });

    const res = await open(d, link, `${VISITOR}; ${signIn}`);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/r/${ids[0]}`);
    const cookies = setCookies(res);
    expect(cookies[ACCOUNT_COOKIE]?.split("; ")).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax", "Path=/", "Secure"]));
    expect(cookies[SIGN_IN_COOKIE]).toMatch(/Max-Age=0/);

    const account = await readAccount(new Request(PUBLIC_ORIGIN, { headers: { cookie: `${ACCOUNT_COOKIE}=${valueOf(cookies[ACCOUNT_COOKIE])}` } }), d);
    expect(account?.email).toBe("person@example.test");
    expect(account?.accountId).toBe(d.fixtureAuth.userIdOf("person@example.test"));
    for (const id of ids) {
      const a = await getAnalysis(d.store, id);
      expect(a?.accountId).toBe(account?.accountId);
      expect(a?.ownerHash).toEqual(expect.any(String));
    }
    expect(await d.accounts.getProfile(account!.accountId)).not.toBeNull();
  });

  it("lists both confirmed attachments despite a failed middle read and fills the gap on a later sign-in", async () => {
    const clock = fakeClock();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let failedKey = "";
    let failures = 0;
    const d = testDeps({ clock: clock.clock, instrument(op, key) {
      if (op === "get" && key === failedKey) {
        failures++;
        failedKey = "";
        throw Object.assign(new Error(key), { name: key });
      }
    } });
    await holdAllSlots(d);
    const ids = [await startAnalysis(d, VISITOR), await startAnalysis(d, VISITOR), await startAnalysis(d, VISITOR)];
    const foreign = await startAnalysis(d, OTHER_VISITOR);
    const signInAgain = async () => {
      const { link, signIn } = await askForLink(d, "recover@example.test", { visitor: VISITOR });
      const res = await open(d, link, `${VISITOR}; ${signIn}`);
      expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account`);
      const session = await readAccountByToken(valueOf(setCookies(res)[ACCOUNT_COOKIE]), d);
      expect(session?.email).toBe("recover@example.test");
      return session!.accountId;
    };
    failedKey = analysisKey(ids[1]!);
    const account = await signInAgain();
    expect(failures).toBe(1);
    const owners = () => Promise.all([...ids, foreign].map(async id => (await getAnalysis(d.store, id))?.accountId));
    const listed = async () => (await listAccountAnalyses(d, account, 50)).map(entry => entry.id);
    expect(await owners()).toEqual([account, undefined, account, undefined]);
    expect.soft(await listed()).toEqual([ids[2], ids[0]]);
    expect(log).toHaveBeenCalledTimes(1);
    for (const secret of [...ids, account, sha256Hex("a".repeat(32))]) expect.soft(JSON.stringify(log.mock.calls)).not.toContain(secret);

    clock.advance(61_000);
    expect(await signInAgain()).toBe(account);
    expect(await owners()).toEqual([account, account, account, undefined]);
    expect(await listed()).toEqual([ids[1], ids[2], ids[0]]);
  });

  it("keeps the session and omits the visitor hash from the log when the index cannot be read", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const d = testDeps({ instrument(op, key) {
      if (op === "get" && key.startsWith("visitor-analyses:")) throw Object.assign(new Error(key), { name: key });
    } });
    const { link, signIn } = await askForLink(d, "index@example.test", { visitor: VISITOR });
    const res = await open(d, link, `${VISITOR}; ${signIn}`);
    const session = await readAccountByToken(valueOf(setCookies(res)[ACCOUNT_COOKIE]), d);
    expect(session?.email).toBe("index@example.test");
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain(sha256Hex("a".repeat(32)));
  });

  // Fails if another visitor's analyses are attached, or analyses are attached for a link opened in a browser that did not ask for it.
  it("attaches nothing and returns to /account when the browser that opens the link did not ask for it", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    await holdAllSlots(d);
    const mine = await startAnalysis(d, OTHER_VISITOR);
    const { link } = await askForLink(d, "person@example.test", { visitor: VISITOR, returnTo: "/pricing" });
    const step = await open(d, link, OTHER_VISITOR);
    expect(step.headers.get("location")).toBe(ADDRESS_STEP);
    const res = await proceed(d, `${OTHER_VISITOR}; ${pendingCookie(step)}`);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account`);
    expect(setCookies(res)[ACCOUNT_COOKIE]).toBeDefined();
    expect((await getAnalysis(d.store, mine))?.accountId).toBeUndefined();
  });

  // Fails if a link for one address attaches analyses when the browser asked for a different address (a link sent by someone else).
  it("attaches nothing when the browser asked for a link to a different address", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    await holdAllSlots(d);
    const mine = await startAnalysis(d, VISITOR);
    const { signIn } = await askForLink(d, "victim@example.test", { visitor: VISITOR });
    const { link: attackerLink } = await askForLink(d, "attacker@example.test", { visitor: OTHER_VISITOR });
    const step = await open(d, attackerLink, `${VISITOR}; ${signIn}`);
    expect(step.headers.get("location")).toBe(ADDRESS_STEP);
    const res = await proceed(d, `${VISITOR}; ${pendingCookie(step)}`);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/account`);
    expect((await getAnalysis(d.store, mine))?.accountId).toBeUndefined();
  });

  // Strix 2026-11-25 (login CSRF). Fails if a link that this browser did not ask for (none, for another address, or with a made-up
  // cookie) signs in before its address was shown and confirmed, or changes the browser's session or the account before that.
  it("shows the address of a link this browser did not ask for, and signs in only after Continue", async () => {
    const clock = fakeClock();
    const d = testDeps({ clock: clock.clock });
    const old = (await createAccountSession(d, { userId: "5f1c2b8e-1d2a-4e55-9c3b-2a1b0c9d8e7f", email: "me@example.test" }, null, d.clock())).token;
    for (const kind of ["none", "other address", "made up"] as const) {
      const asked = kind === "none" ? "" : kind === "made up" ? `${SIGN_IN_COOKIE}=${"0".repeat(32)}` : (await askForLink(d, "me@example.test", { visitor: VISITOR })).signIn;
      const { link } = await askForLink(d, "attacker@example.test", { visitor: OTHER_VISITOR });
      const step = await open(d, link, `${VISITOR}; ${asked}; ${ACCOUNT_COOKIE}=${old}`);
      expect([step.status, step.headers.get("location")], kind).toEqual([303, ADDRESS_STEP]);
      expect(setCookies(step)[ACCOUNT_COOKIE]).toBeUndefined();
      expect(setCookies(step)[PENDING_COOKIE]?.split("; ")).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax", "Path=/", "Secure", `Max-Age=${PENDING_TTL_S}`]));
      expect((await readAccountByToken(old, d))?.email).toBe("me@example.test");
      const token = valueOf(setCookies(step)[PENDING_COOKIE]);
      expect(await pendingSignIn(d.store, token)).toEqual({ email: "attacker@example.test", ref: sha256Hex(token) });
      expect(storeDump(d.backing)).not.toContain(token);
      clock.advance(3600_000);
    }
    expect(await d.accounts.getProfile(d.fixtureAuth.userIdOf("attacker@example.test")!)).toBeNull();
  });

  // Fails if Continue works twice, after its ten minutes, from another site, without the cookie, or with another browser's one.
  it("Continue works once, for ten minutes, on that browser and from Retrofit's own page only", async () => {
    const clock = fakeClock();
    const d = testDeps({ clock: clock.clock });
    const start = async (email: string) => {
      const { link } = await askForLink(d, email, { visitor: OTHER_VISITOR });
      return pendingCookie(await open(d, link, VISITOR));
    };
    const pending = await start("p1@example.test");
    expect((await proceed(d, pending, { cross: true })).status).toBe(403);
    for (const cookie of ["", `${PENDING_COOKIE}=${"0".repeat(32)}`]) {
      const none = await proceed(d, cookie);
      expect(none.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
      expect(setCookies(none)[ACCOUNT_COOKIE]).toBeUndefined();
    }
    const ok = await proceed(d, pending);
    expect(setCookies(ok)[ACCOUNT_COOKIE]).toBeDefined();
    expect(setCookies(ok)[PENDING_COOKIE]).toMatch(/Max-Age=0/);
    expect((await proceed(d, pending)).headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
    const late = await start("p2@example.test");
    clock.advance(PENDING_TTL_S * 1000 + 1);
    expect((await proceed(d, late)).headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
  });

  // Fails if Continue signs in to another address than its page showed: a second link, opened in another tab, replaced the waiting one.
  it("Continue signs in only to the address its page showed; Cancel ends the wait", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    const opened = async (email: string) => pendingCookie(await open(d, (await askForLink(d, email, { visitor: OTHER_VISITOR })).link, VISITOR));
    const mine = await opened("victim@example.test");
    const theirs = await opened("attacker@example.test");
    // The browser now holds the second cookie; the first tab still shows the first address.
    const wrong = await proceed(d, theirs, { shown: mine });
    expect(wrong.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
    expect(setCookies(wrong)[ACCOUNT_COOKIE]).toBeUndefined();
    const cancelled = await proceed(d, theirs, { action: "cancel" });
    expect([cancelled.status, cancelled.headers.get("location")]).toEqual([303, `${PUBLIC_ORIGIN}/`]);
    expect(setCookies(cancelled)[PENDING_COOKIE]).toMatch(/Max-Age=0/);
    expect(await pendingSignIn(d.store, pendingToken(theirs))).toBeNull();
    expect(setCookies(await proceed(d, theirs))[ACCOUNT_COOKIE]).toBeUndefined();
    expect((await proceed(d, mine, { action: "cancel", cross: true })).status).toBe(403);
    expect(await pendingSignIn(d.store, pendingToken(mine))).not.toBeNull();
  });

  // Fails if two posts at once each get a session from one verified link.
  it("two Continue posts at once sign in once", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    const pending = pendingCookie(await open(d, (await askForLink(d, "twice@example.test", { visitor: OTHER_VISITOR })).link, VISITOR));
    const both = await Promise.all([proceed(d, pending), proceed(d, pending)]);
    expect(both.filter((r) => setCookies(r)[ACCOUNT_COOKIE] !== undefined)).toHaveLength(1);
  });

  // Fails if a link that somebody else sent uses up this browser's own request: its own link would then attach nothing and forget the page.
  it("a link for another address leaves this browser's own request in place", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    const own = await askForLink(d, "me@example.test", { visitor: VISITOR, returnTo: "/pricing" });
    const { link } = await askForLink(d, "attacker@example.test", { visitor: OTHER_VISITOR });
    const step = await open(d, link, `${VISITOR}; ${own.signIn}`);
    expect(setCookies(step)[SIGN_IN_COOKIE]).toBeUndefined();
    const res = await open(d, own.link, `${VISITOR}; ${own.signIn}; ${pendingCookie(step)}`);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/pricing`);
    expect(setCookies(res)[ACCOUNT_COOKIE]).toBeDefined();
  });

  // Fails if a browser that never analyzed a site is not remembered, or a present cookie (which another subdomain may have set) is prolonged.
  it("gives a browser without a visitor cookie one, and leaves a present one as it is", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    const { link, signIn } = await askForLink(d, "new@example.test");
    const res = await open(d, link, signIn);
    const visitor = valueOf(setCookies(res)["retrofit_visitor"]);
    expect(visitor).toMatch(/^[0-9a-f]{32}$/);
    expect(await isRememberedBrowser(d, "new@example.test", visitor)).toBe(true);
    const again = await askForLink(d, "new@example.test", { visitor: `retrofit_visitor=${visitor}` });
    const cookies = setCookies(await open(d, again.link, `retrofit_visitor=${visitor}; ${again.signIn}`));
    expect(cookies[ACCOUNT_COOKIE]).toBeDefined();
    expect(cookies["retrofit_visitor"]).toBeUndefined();
  });

  // Fails if a browser that signed in is not remembered for the sign-in limits, or one that only opened a link is.
  it("remembers the browser for the address after a sign-in, not before", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    const known = (email: string, visitor: string) => isRememberedBrowser(d, email, visitor);
    const own = await askForLink(d, "own@example.test", { visitor: VISITOR });
    await open(d, own.link, `${VISITOR}; ${own.signIn}`);
    expect(await known("own@example.test", "a".repeat(32))).toBe(true);
    expect(await known("own@example.test", "b".repeat(32))).toBe(false);
    const other = await askForLink(d, "else@example.test", { visitor: VISITOR });
    const step = await open(d, other.link, OTHER_VISITOR);
    expect(await known("else@example.test", "b".repeat(32))).toBe(false);
    await proceed(d, `${OTHER_VISITOR}; ${pendingCookie(step)}`);
    expect(await known("else@example.test", "b".repeat(32))).toBe(true);
  });

  // Fails if an expired link signs in, or the visitor does not reach the send-again page.
  it("sends an expired link to the expired page without signing in", async () => {
    const clock = fakeClock();
    const d = testDeps({ clock: clock.clock });
    const { link, signIn } = await askForLink(d, "late@example.test", { visitor: VISITOR });
    clock.advance(3600 * 1000);
    const res = await open(d, link, `${VISITOR}; ${signIn}`);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
    expect(setCookies(res)[ACCOUNT_COOKIE]).toBeUndefined();
  });

  // Fails if a used link signs in a second time (a forwarded or scanned link would open the account).
  it("sends a reused link to the expired page and keeps the first session", async () => {
    const d = testDeps();
    const { link, signIn } = await askForLink(d, "once@example.test", { visitor: VISITOR });
    const first = await open(d, link, `${VISITOR}; ${signIn}`);
    expect(setCookies(first)[ACCOUNT_COOKIE]).toBeDefined();
    const second = await open(d, link, VISITOR);
    expect(second.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
    expect(setCookies(second)[ACCOUNT_COOKIE]).toBeUndefined();
    const account = await readAccount(new Request(PUBLIC_ORIGIN, { headers: { cookie: `${ACCOUNT_COOKIE}=${valueOf(setCookies(first)[ACCOUNT_COOKIE])}` } }), d);
    expect(account?.email).toBe("once@example.test");
  });

  // Fails if a malformed query reaches the provider, or is not shown the send-again page.
  it.each([["?type=email"], ["?token_hash=abc&type=magiclink"], ["?token_hash=%3Cscript%3E&type=email"], [""]])("sends the malformed query %j to the expired page without asking the provider", async (query) => {
    const d = testDeps();
    const res = await open(d, `${PUBLIC_ORIGIN}/auth/confirm${query}`);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
    expect(d.fixtureAuth.calls).toEqual([]);
  });

  // Fails if a provider outage is shown as an expired link (the visitor would ask for links that cannot be checked).
  it("sends a provider outage to the unavailable page without signing in", async () => {
    const d = testDeps();
    const { link } = await askForLink(d, "a@example.test");
    d.fixtureAuth.fail("verifyOtp");
    const res = await open(d, link);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=unavailable`);
    expect(setCookies(res)[ACCOUNT_COOKIE]).toBeUndefined();
  });

  // Fails if the confirm answer is cacheable or leaks the token through the Referer of the next page.
  it("answers no-store with no referrer", async () => {
    const d = testDeps();
    const { link } = await askForLink(d, "a@example.test");
    const res = await open(d, link);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });
});

// SE-H1: every link is checked from Retrofit's own few addresses, so the provider's limit is shared by all visitors.
describe("the limit of link checks per network", () => {
  const from = (ip: string, link: string) => {
    const request = confirmPost(link, VISITOR);
    request.headers.set("x-real-ip", ip);
    return request;
  };
  const guess = `${PUBLIC_ORIGIN}/auth/confirm?token_hash=${"a".repeat(56)}&type=email`;

  // Fails if one client can use up the provider's shared limit, the refused link is consumed, or another network is refused too.
  it("refuses past the limit before asking the provider, and the link still works afterwards", async () => {
    const clock = fakeClock();
    const d = testDeps({ clock: clock.clock });
    const { link } = await askForLink(d, "busy@example.test", { visitor: VISITOR });
    for (let n = 0; n < 20; n++) expect((await handleConfirm(from("198.51.100.7", guess), d)).headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
    const asked = d.fixtureAuth.calls.length;
    const refused = await handleConfirm(from("198.51.100.7", link), d);
    expect([refused.status, refused.headers.get("location")]).toEqual([303, `${PUBLIC_ORIGIN}/sign-in?link=busy`]);
    expect(d.fixtureAuth.calls).toHaveLength(asked);
    expect(refused.headers.get("set-cookie")).toBeNull();
    const elsewhere = await handleConfirm(from("203.0.113.9", link), d);
    expect(elsewhere.headers.get("location")).toBe(ADDRESS_STEP);
    // Continue and Cancel ask the provider nothing and are never refused.
    expect(setCookies(await proceed(d, pendingCookie(elsewhere)))[ACCOUNT_COOKIE]).toBeDefined();
  });

  // Fails if one IPv6 host counts as many networks.
  it("counts an IPv6 /64 as one network", async () => {
    const d = testDeps({ clock: fakeClock().clock });
    for (let n = 0; n < 20; n++) await handleConfirm(from(`2001:db8:1:2::${n.toString(16)}`, guess), d);
    expect((await handleConfirm(from("2001:db8:1:2:ffff::1", guess), d)).headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=busy`);
    expect((await handleConfirm(from("2001:db8:1:3::1", guess), d)).headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=expired`);
  });

  // BE-M2. Fails if a link is used up while the account data cannot be read (a deployment before its migrations burns every link).
  it("does not use up the link while the account data is unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const d = testDeps({ clock: fakeClock().clock });
    const { link, signIn } = await askForLink(d, "outage@example.test", { visitor: VISITOR });
    const broken = { ...d, accounts: { ...d.accounts, getProfile: () => Promise.reject(new Error("down")) } };
    const res = await handleConfirm(confirmPost(link, `${VISITOR}; ${signIn}`), broken);
    expect(res.headers.get("location")).toBe(`${PUBLIC_ORIGIN}/sign-in?link=unavailable`);
    expect(setCookies(await open(d, link, `${VISITOR}; ${signIn}`))[ACCOUNT_COOKIE]).toBeDefined();
  });
});

describe("sign-in confirm page review repairs", () => {
  // P2-R1. Fails if another site can post a stolen or attacker link to sign a visitor in (login CSRF), or the provider is asked.
  it("refuses a cross-origin post before asking the provider", async () => {
    const d = testDeps();
    const { link, signIn } = await askForLink(d, "a@example.test", { visitor: VISITOR });
    const res = await handleConfirm(confirmPost(link, `${VISITOR}; ${signIn}`, { cross: true }), d);
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(d.fixtureAuth.calls).toEqual(["signInWithOtp"]);
    expect(setCookies(await open(d, link, `${VISITOR}; ${signIn}`))[ACCOUNT_COOKIE]).toBeDefined();
  });

  // P2-R1. Fails if the page that the emailed link opens would verify the link itself (mail scanners would use it up).
  it("the confirm page state needs no provider and offers the button only for a well-formed link", () => {
    const hash = "0123456789abcdef0123456789abcdef";
    expect(confirmPageState({ token_hash: hash, type: "email" })).toEqual({ kind: "confirm", tokenHash: hash });
    expect(confirmPageState({ step: "address" })).toEqual({ kind: "address" });
    for (const bad of [{ type: "email" }, { token_hash: hash, type: "magiclink" }, { token_hash: "<script>", type: "email" }, { token_hash: [hash, hash], type: "email" }]) {
      expect(confirmPageState(bad)).toEqual({ kind: "invalid" });
    }
  });

  // P2-R1. Fails if the form can submit as GET before hydration, or loses the token.
  it("the confirm form posts the token to /auth/verify with its button disabled until hydration", () => {
    const html = renderToStaticMarkup(createElement(ConfirmSignInForm, { tokenHash: "abc0123456789abcdef" }));
    const form = /<form[^>]*>/.exec(html)?.[0] ?? "";
    expect(form).toMatch(/method="post"/);
    expect(form).toMatch(/action="\/auth\/verify"/);
    expect(html).toMatch(/<input[^>]*name="token_hash"[^>]*value="abc0123456789abcdef"/);
    expect(html).toMatch(/<input[^>]*name="type"[^>]*value="email"/);
    expect(/<button[^>]*type="submit"[^>]*>/.exec(html)?.[0]).toMatch(/disabled=""/);
  });

  // Fails if the address step hides the address or the warning, renders the address as HTML, or its form is not a POST without a token.
  it("the address step names the address, warns, and posts only Continue or Cancel", () => {
    const html = renderToStaticMarkup(createElement(ConfirmAddressForm, { email: "<b>x</b>@example.test", pending: "f".repeat(64) }));
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;@example.test");
    expect(html).toContain(SIGN_IN_TEXT.otherBrowser.replaceAll("'", "&#x27;"));
    const forms = [...html.matchAll(/<form[^>]*>/g)].map((m) => m[0]);
    expect(forms).toHaveLength(2);
    for (const form of forms) expect(form).toMatch(/(?=.*method="post")(?=.*action="\/auth\/verify")/);
    for (const action of ["continue", "cancel"]) expect(html).toMatch(new RegExp(`<input[^>]*name="${action}"[^>]*value="yes"`));
    expect([...html.matchAll(/<input[^>]*name="pending"[^>]*value="f{64}"/g)]).toHaveLength(2);
    expect(html).not.toContain("token_hash");
    expect(/<button[^>]*type="submit"[^>]*>/.exec(html)?.[0]).toMatch(/disabled=""/);
  });

  // P2-R4. Fails if signing in on a browser that already has a session leaves that older session usable.
  it("ends the browser's current session before issuing the new one", async () => {
    const d = testDeps();
    const old = (await createAccountSession(d, { userId: "5f1c2b8e-1d2a-4e55-9c3b-2a1b0c9d8e7f", email: "previous@example.test" }, null, d.clock())).token;
    const { link, signIn } = await askForLink(d, "next@example.test", { visitor: VISITOR });
    const res = await open(d, link, `${VISITOR}; ${signIn}; ${ACCOUNT_COOKIE}=${old}`);
    expect(setCookies(res)[ACCOUNT_COOKIE]).toBeDefined();
    expect(await readAccountByToken(old, d)).toBeNull();
    expect((await readAccountByToken(valueOf(setCookies(res)[ACCOUNT_COOKIE]), d))?.email).toBe("next@example.test");
  });
});
