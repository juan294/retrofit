import type { Metadata } from "next";
import { headers } from "next/headers";
import { deletionReceipt } from "@/lib/accounts/receipt";
import { getConfig } from "@/lib/config";
import { ACCOUNT_TEXT } from "@/lib/site/account-texts";
import { SignInForm } from "@/components/SignInForm";
import { PageShell } from "@/components/PageShell";
import { Notice } from "@/components/ui/Notice";
import { safeReturnTo } from "@/lib/accounts/return-to";
import { SIGN_IN_TEXT as T } from "@/lib/site/sign-in-texts";

export const metadata: Metadata = { title: "Sign in · Retrofit", robots: { index: false, follow: false } };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * /sign-in[?returnTo=<path>][&link=expired|unavailable|busy][&account=deleted]: the email form. The
 * confirm route sends expired, used and malformed links here with `link=expired` ("This link has
 * expired" and the send-again form, prefilled with nothing).
 */
export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const deleted = one(params.account) === "deleted" && deletionReceipt((await headers()).get("cookie"), getConfig()) === "matched";
  const link = one(params.link);
  const expired = link === "expired";
  const page = { title: expired ? T.expiredTitle : T.title, intro: expired ? undefined : T.intro };
  return (
    <PageShell form="Form R-02 · Account">
      <SignInForm returnTo={safeReturnTo(one(params.returnTo))} privacyHref="/privacy" page={page}>
        {expired ? <Notice tone="action">{T.expired}</Notice> : null}
        {one(params.account) === "unknown" ? <Notice tone="action" role="alert">{ACCOUNT_TEXT.deleteUnknown}</Notice> : null}
        {deleted ? <Notice tone="info" role="status">{T.deleted}</Notice> : null}
        {link === "unavailable" ? <Notice tone="action" role="alert">{T.linkUnavailable}</Notice> : null}
        {link === "busy" ? <Notice tone="action" role="alert">{T.linkBusy}</Notice> : null}
      </SignInForm>
    </PageShell>
  );
}
