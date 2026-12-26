import { AccountDataUnavailable, type AccountData } from "@/lib/accounts/data";

// Fixtures mode only: an account data outage that browser tests turn on and off (POST /test-fixtures/outage).
// Production never wraps its account data (getAccountData uses the adapter itself off fixtures mode).
let outage: "all" | "lists" | null = null;

export function setFixtureOutage(on: boolean, listsOnly = false): void {
  outage = on ? (listsOnly ? "lists" : "all") : null;
}

/** Simulate Supabase errors on each affected operation. */
export function fixtureOutage(data: AccountData): AccountData {
  return new Proxy(data, {
    get(target, name, receiver) {
      const value: unknown = Reflect.get(target, name, receiver);
      if (!outage || typeof value !== "function" || (outage === "lists" && !String(name).startsWith("list"))) return value;
      return async () => {
        throw new AccountDataUnavailable(String(name), "fixture_outage");
      };
    },
  });
}
