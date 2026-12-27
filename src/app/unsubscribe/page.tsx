import type { Metadata } from "next";
import { SitePage } from "@/components/SitePage";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { unsubscribePageState } from "@/lib/api/unsubscribe";
import { UNSUBSCRIBE_TEXT } from "@/lib/site/pricing-texts";

export const metadata: Metadata = {
  title: "Unsubscribe · Retrofit",
  robots: { index: false, follow: false },
};

/**
 * GET /unsubscribe?t=<token>: the link every message carries. Opening it changes nothing; the
 * button posts the token to /api/unsubscribe, which redirects back with ?result=.
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = unsubscribePageState(await searchParams);
  return (
    <SitePage title={UNSUBSCRIBE_TEXT.title}>
      {state.kind === "confirm" ? (
        <Notice tone="action" className="fi-unsubscribe-notice">
          <form method="post" action="/api/unsubscribe" className="flex flex-col items-start gap-3">
            <p>{UNSUBSCRIBE_TEXT.confirm}</p>
            <p>If interrupted before confirmation, reopen this unsubscribe link and try again.</p>
            <input type="hidden" name="t" value={state.token} />
            <Button type="submit">{UNSUBSCRIBE_TEXT.confirmButton}</Button>
          </form>
        </Notice>
      ) : (
        <Notice
          tone={state.outcome === "done" ? "info" : "action"}
          role={state.outcome === "done" ? "status" : "alert"}
          className="fi-unsubscribe-notice"
        >
          {UNSUBSCRIBE_TEXT[state.outcome]}
        </Notice>
      )}
    </SitePage>
  );
}
