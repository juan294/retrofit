import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ScoreReport, storedReportView } from "@/components/analysis/ScoreReport";
import { PageShell } from "@/components/PageShell";
import { PublishedAgent } from "@/components/publish/PublishedAgent";
import { PublishedHost } from "@/components/publish/PublishedHost";
import { ButtonLink } from "@/components/ui/Button";
import { MonoLabel } from "@/components/ui/Surface";
import { readPublishedPage } from "@/lib/publish/page";
import { publishedUrl } from "@/lib/publish/url";
import { getServerDeps } from "@/lib/server/runtime";
import { dateText } from "@/lib/site/account-texts";
import { HOME_TEXT } from "@/lib/site/home-texts";
import { PUBLISHED_PAGE_TEXT as T } from "@/lib/site/publish-texts";

export const dynamic = "force-dynamic";

/** The metadata and the page share one read per request. An outage throws, so the page answers an error, never a 404. */
const load = cache((rawHost: string) => readPublishedPage(getServerDeps(), rawHost));

type Props = { params: Promise<{ host: string }> };

/** Indexable (no robots rule) while it is public; the 404 below adds noindex, and so does an outage (the page then throws). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const site = await load((await params).host).catch(() => "unavailable" as const);
  if (site === "unavailable") return { title: `${T.unavailableTitle} · Retrofit`, robots: { index: false } };
  if (!site) return { title: `${T.notFoundTitle} · Retrofit` };
  return { title: T.metaTitle(site.host), description: T.metaDescription(site.host), alternates: { canonical: publishedUrl(getServerDeps().config.publicOrigin, site.host) } };
}

/** /s/<host>: the public report and agent of a site its verified owner published. 404 for any host that is not public now, or not in its exact form. */
export default async function PublishedPage({ params }: Props) {
  const site = await load((await params).host);
  if (!site) notFound();
  const saved = dateText(site.fetchedAt);
  const overviewHeader = (
    <header className="fi-published-intro">
      <MonoLabel aria-hidden="true">Agent readiness of</MonoLabel>
      <h1 className="fi-display fi-published-title" aria-label={T.title(site.host)}>
        <PublishedHost host={site.host} />
      </h1>
      <p className="fi-published-by" data-testid="published-by">
        <span className="fi-published-tick" aria-hidden="true" />
        {T.publishedBy(site.host, saved)}
      </p>
    </header>
  );
  return (
    <PageShell form="Form R-03 · Public record">
      <main className="fi-published">
        <ScoreReport report={storedReportView(site.report)} readOn={saved} overviewHeader={overviewHeader}>
          <PublishedAgent key={site.host} host={site.host} />
        </ScoreReport>
        <section className="fi-published-cta fi-on-accent" aria-labelledby="published-cta">
          <h2 className="fi-display" id="published-cta">{HOME_TEXT.publicReportTitle}</h2>
          <ButtonLink href="/" display lift>{HOME_TEXT.publicReportAction}</ButtonLink>
        </section>
      </main>
    </PageShell>
  );
}
