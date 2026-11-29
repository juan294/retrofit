import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AnalysisView } from "@/components/analysis/AnalysisView";
import styles from "@/components/analysis/Scan.module.css";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteNav } from "@/components/SiteNav";
import { accountCookieName } from "@/lib/accounts/session";
import { findOwnedAnalysis } from "@/lib/analysis/owner";
import { VISITOR_COOKIE } from "@/lib/analysis/visitor";
import { getServerDeps } from "@/lib/server/runtime";

export const metadata: Metadata = { title: "Your analysis · Retrofit", robots: { index: false, follow: false } };

export default async function AnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const deps = getServerDeps();
  const jar = await cookies();
  const who = { visitorToken: jar.get(VISITOR_COOKIE)?.value ?? null, accountToken: jar.get(accountCookieName(deps.config))?.value ?? null };
  // Same page for another visitor's or account's analysis and for an id that does not exist.
  const { analysis, account } = await findOwnedAnalysis(id, who, deps);
  if (!analysis) notFound();
  // A signed-in visitor can save the report to the account.
  const signedIn = account !== null;
  return (
    <>
      <main className={`${styles.page} fi-inspection-page`}>
        <header className="fi-inspection-header">
          <SiteNav form="Form R-01 · Agent readiness inspection" />
        </header>
        <div className="fi-inspection-context">
          <h1 className="fi-display">
            <span className="fi-inspection-result-title">Agent readiness</span>
            <span className="fi-inspection-scan-title">Site inspection</span>
          </h1>
          <p>{analysis.inputOrigin}</p>
        </div>
        <AnalysisView key={id} id={id} inputOrigin={analysis.inputOrigin} canSave={signedIn} />
      </main>
      <SiteFooter />
    </>
  );
}
