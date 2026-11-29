import { describe, expect, it } from "vitest";
import { claimStage } from "@/components/claims/claim-stage";
import type { PublishedView } from "@/lib/publish/view";

const site: PublishedView = {
  host: "shop.example",
  url: "https://retrofit.example/s/shop.example",
  savedOn: "26 November 2026",
  error: null,
  snippet: "",
};

describe("claim stage", () => {
  it("labels a pending claim as the proof step even when a site is paused", () => {
    expect(claimStage({ status: "pending", site: null })).toEqual({ label: "Step 1 · Prove it", tone: "info" });
    expect(claimStage({ status: "pending", site })).toEqual({ label: "Step 1 · Prove it", tone: "info" });
  });

  it("distinguishes a verified claim from a published site", () => {
    expect(claimStage({ status: "verified", site: null })).toEqual({ label: "Step 2 · Publish it", tone: "info" });
    expect(claimStage({ status: "verified", site })).toEqual({ label: "Step 3 · Live", tone: "accent" });
  });

  it("marks both lapsed and superseded claims as needing attention", () => {
    expect(claimStage({ status: "lapsed", site })).toEqual({ label: "Needs attention", tone: "action" });
    expect(claimStage({ status: "superseded", site: null })).toEqual({ label: "Needs attention", tone: "action" });
  });
});
