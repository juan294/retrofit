import { afterEach, expect, it, vi } from "vitest";
import { checkoutLease, startCheckout, type CheckoutResult } from "@/lib/billing/checkout";
import { captureConsole, TEST_ACCOUNT } from "../helpers/server-deps";
import { billingDeps, customer, OWNER, PRICES, START } from "./setup";

const account = { accountId: OWNER, email: TEST_ACCOUNT.email };
const key = checkoutLease(OWNER);
const busy = { ok: false, code: "busy" };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("keeps a validated checkout through a lost release reply, without masking refusals or provider failures", async () => {
  const { d } = billingDeps(0);
  const id = await customer(d);
  const lines: string[] = [];
  captureConsole(lines);
  const release = d.store.releaseLease;
  d.store.releaseLease = async (lease, token) => {
    if (!await release(lease, token)) throw new Error("lease was not held");
    throw new Error(`${OWNER} ${token} ${TEST_ACCOUNT.email}`);
  };
  const open = () => startCheckout(d, account, PRICES.pro);
  const first = await open();
  if (!first.ok) throw new Error("missing checkout");
  expect(new URL(first.url).origin).toBe(d.config.publicOrigin);
  expect(d.fixtureBilling.session(new URL(first.url).searchParams.get("session")!)).toMatchObject({ customerId: id, status: "open" });
  expect(await open()).toEqual(first);
  d.fixtureBilling.fail(true, "createCheckout");
  await expect(open()).rejects.toMatchObject({ code: "fixture_failure" });
  d.fixtureBilling.fail(false);
  d.billing.createCheckout = async () => "https://other.example/checkout";
  await expect(open()).rejects.toMatchObject({ code: "bad_url" });
  expect(lines).toHaveLength(4);
  for (const line of lines) {
    expect(line).toMatch(/checkout lease/i);
    for (const secret of [OWNER, id, first.url, TEST_ACCOUNT.email]) expect(line).not.toContain(secret);
  }
});

it("bounds cleanup even when release never replies and waits for expiry before reusing the checkout", async () => {
  vi.useFakeTimers();
  const { d, clock } = billingDeps(0);
  await d.accounts.ensureProfile(OWNER);
  const lines: string[] = [];
  captureConsole(lines);
  const release = d.store.releaseLease;
  d.store.releaseLease = () => new Promise(() => {});
  const open = () => startCheckout(d, account, PRICES.pro);
  const outcomes: CheckoutResult[] = [];
  void open().then(result => outcomes.push(result));
  await vi.advanceTimersByTimeAsync(1_000);
  expect(outcomes).toMatchObject([{ ok: true }]);
  expect(lines.join(" ")).toMatch(/checkout lease/i);
  d.store.releaseLease = release;
  expect(await open()).toEqual(busy);
  clock.advance(55_000);
  expect(await open()).toEqual(outcomes[0]);
});

it("leaves an unacknowledged provider creation alone until an explicit request reuses it", async () => {
  const { d } = billingDeps(0);
  await d.accounts.ensureProfile(OWNER);
  const create = d.billing.createCheckout;
  let url = "";
  d.billing.createCheckout = async input => {
    url = await create(input);
    throw new Error("reply lost");
  };
  await expect(startCheckout(d, account, PRICES.pro)).rejects.toThrow("reply lost");
  expect(d.fixtureBilling.calls.filter(call => call === "createCheckout")).toHaveLength(1);
  d.billing.createCheckout = create;
  expect(await startCheckout(d, account, PRICES.pro)).toEqual({ ok: true, url });
});

it("never reaches the provider when the lease arrives late, even before the deadline timer fires", async () => {
  const { d, clock } = billingDeps(0);
  await d.accounts.ensureProfile(OWNER);
  const acquire = d.store.acquireLease;
  d.store.acquireLease = async (...args) => {
    const token = await acquire(...args);
    clock.advance(5_001);
    return token;
  };
  expect(await startCheckout(d, account, PRICES.pro)).toEqual(busy);
  expect(d.fixtureBilling.calls).toEqual([]);
  expect(await acquire(key, 60)).toBeTruthy();
});

it.each([false, true])("stops waiting at five seconds and releases only its own late token (successor %s)", async successor => {
  vi.useFakeTimers();
  captureConsole([]);
  const { d, clock } = billingDeps(0);
  await d.accounts.ensureProfile(OWNER);
  const acquire = d.store.acquireLease;
  const reply = Promise.withResolvers<string | null>();
  const token = await acquire(key, 60);
  d.store.acquireLease = () => reply.promise;
  const outcomes: CheckoutResult[] = [];
  void startCheckout(d, account, PRICES.pro).then(result => outcomes.push(result));
  await vi.advanceTimersByTimeAsync(4_999);
  expect(outcomes).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(outcomes).toEqual([busy]);
  if (successor) clock.advance(60_001);
  const next = successor ? await acquire(key, 60) : null;
  reply.resolve(token);
  await vi.advanceTimersByTimeAsync(0);
  expect(d.fixtureBilling.calls).toEqual([]);
  if (successor) expect(await d.store.renewLease(key, next!, 60)).toBe(true);
  else expect(await acquire(key, 60)).toBeTruthy();
  expect(vi.getTimerCount()).toBe(0);
});

// Original policy: 51 requests with a 100 ms sleep after each refusal. The store
// evaluates the lease at the end of each simulated RPC in both runs.
function originalWait(latency: number, unlock: number) {
  let elapsed = latency;
  let attempts = 1;
  while (elapsed < unlock && attempts < 51) {
    elapsed += 100 + latency;
    attempts++;
  }
  return { attempts, busy: elapsed < unlock };
}

it.each([0, 40, 180, 650])("matches contention outcomes within five seconds at %i ms RPC latency", async latency => {
  const held = 60_000;
  const unlocks = [0, 1, 150, 490, 730, 1_199, 2_055, 3_900, 4_510, 4_950, 4_999, 5_000, held];
  const refusals: number[] = [];
  for (const unlock of unlocks) {
    const { d, clock } = billingDeps(0);
    await d.accounts.ensureProfile(OWNER);
    if (unlock) await d.store.acquireLease(key, unlock / 1_000);
    const acquire = d.store.acquireLease;
    const starts: number[] = [];
    d.store.acquireLease = (...args) => {
      starts.push(clock.now() - START);
      clock.advance(latency);
      return acquire(...args);
    };
    const result = await startCheckout(d, account, PRICES.pro);
    expect(clock.now() - START).toBeLessThanOrEqual(5_000);
    if (!result.ok) {
      expect(result).toEqual(busy);
      refusals.push(unlock);
      expect(d.fixtureBilling.calls).toEqual([]);
    }
    if (!unlock) expect(starts).toEqual([0]);
    if (unlock === held) {
      expect(originalWait(latency, unlock).attempts).toBe(51);
      expect(starts.length).toBeLessThanOrEqual(9);
      if (!latency) expect(starts).toEqual([0, 100, 300, 700, 1_500, 2_500, 3_500, 4_500, 5_000]);
      if (latency === 180) expect(starts.slice(0, 3)).toEqual([0, 300, 700]);
    }
  }
  expect(refusals).toEqual(unlocks.filter(unlock => originalWait(latency, unlock).busy));
});

it.each([3000, 4510, 4950, 4999, 5000])("a first slow refusal leaves a chance after the store recovers and unlocks at %i ms", async unlock => {
  const { d, clock } = billingDeps(0);
  await d.accounts.ensureProfile(OWNER);
  await d.store.acquireLease(key, unlock / 1000);
  const acquire = d.store.acquireLease;
  let probes = 0;
  d.store.acquireLease = (...args) => {
    clock.advance(++probes === 1 ? 2600 : 40);
    return acquire(...args);
  };
  expect((await startCheckout(d, account, PRICES.pro)).ok).toBe(true);
  expect(clock.now() - START).toBeLessThanOrEqual(5000);
  expect(probes).toBeLessThanOrEqual(9);
});

it("reserves the latest RPC duration when store latency increases before the last probe", async () => {
  const { d, clock } = billingDeps(0);
  await d.accounts.ensureProfile(OWNER);
  await d.store.acquireLease(key, 4.7);
  const acquire = d.store.acquireLease;
  const starts: number[] = [];
  d.store.acquireLease = (...args) => {
    const elapsed = clock.now() - START;
    starts.push(elapsed);
    clock.advance(elapsed < 4000 ? 40 : 80);
    return acquire(...args);
  };
  expect((await startCheckout(d, account, PRICES.pro)).ok).toBe(true);
  expect(starts.at(-1)).toBe(4920);
  expect(clock.now() - START).toBe(5000);
});
