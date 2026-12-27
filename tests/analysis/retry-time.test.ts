import { describe, expect, it } from "vitest";
import { localizeRetry, retryMessage } from "@/components/analysis/retry-time";

describe("localizeRetry", () => {
  it("shows a timed outage in local time with the date, rounding up to the next second", () => {
    const failure = { code: "home_unavailable", message: "The home page is temporarily unavailable.", retryAt: "2026-12-26T23:59:59.321Z" };
    const due = new Date("2026-12-27T00:00:00Z").toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium" });
    expect(retryMessage(failure, true, "en-GB")).toBe(`The home page is temporarily unavailable. Try again after ${due}.`);
    expect(retryMessage(failure, false, "en-GB")).toBe("You can try this address again now.");
  });

  // Fails if the client keeps showing a UTC time as if it were local.
  it("replaces the UTC time with the visitor's local time", () => {
    const at = "2026-11-15T15:00:00.000Z";
    const out = localizeRetry("You reached the limit of 20 analyses per hour. Try again at 15:00 UTC.", at, "en-GB");
    const expected = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    expect(out).toBe(`You reached the limit of 20 analyses per hour. Try again at ${expected}.`);
  });

  it("keeps the message when no retryAt is given or it is invalid", () => {
    expect(localizeRetry("Try again at 15:00 UTC.", undefined)).toBe("Try again at 15:00 UTC.");
    expect(localizeRetry("Try again at 15:00 UTC.", "nope")).toBe("Try again at 15:00 UTC.");
  });
});
