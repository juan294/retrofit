import type { AccountClaimView } from "@/lib/claims/view";

/** The sheet heading describes the next step while the existing status states the result. */
export function claimStage({ status, site }: Pick<AccountClaimView, "status" | "site">): { label: string; tone: "info" | "accent" | "action" } {
  switch (status) {
    case "pending":
      return { label: "Step 1 · Prove it", tone: "info" };
    case "verified":
      return site ? { label: "Step 3 · Live", tone: "accent" } : { label: "Step 2 · Publish it", tone: "info" };
    case "lapsed":
    case "superseded":
      return { label: "Needs attention", tone: "action" };
  }
}
