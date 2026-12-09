import { ChecksPassed, storedReportView } from "@/components/analysis/ScoreReport";
import { MonoLabel, Panel, Stamp, Stripe } from "@/components/ui/Surface";
import type { PublicReport } from "@/lib/accounts/data";
import { publishedPath } from "@/lib/publish/url";
import { dateText } from "@/lib/site/account-texts";
import { PUBLISHED_PAGE_TEXT } from "@/lib/site/publish-texts";
import { SCORE_VIEW_TEXT } from "@/lib/site/score-view-texts";
import { PublishedHost } from "./PublishedHost";

export function ScoreCertificate({ site }: { site: PublicReport }) {
  const { score, scoreVersion, checks } = storedReportView(site.report);
  return (
    <main className="fi-score-view">
      <header className="fi-header">
        <nav className="fi-nav" aria-label="Retrofit">
          <a className="fi-wordmark" href="/">Retrofit</a>
          <MonoLabel>Form R-03 · Public record</MonoLabel>
        </nav>
      </header>
      <Panel raised className="fi-score-certificate fi-on-accent">
        <div className="fi-score-identity">
          <MonoLabel>Agent readiness of</MonoLabel>
          <h1 className="fi-display" aria-label={site.host}><PublishedHost host={site.host} /></h1>
        </div>
        <Stamp className="fi-score-stamp">
          <span className="fi-display">Inspected</span>
          {scoreVersion && <MonoLabel>{scoreVersion}</MonoLabel>}
        </Stamp>
        {score === null ? (
          <p className="fi-display fi-score-empty">{SCORE_VIEW_TEXT.noScore}</p>
        ) : (
          <p className="fi-display fi-score-result"><span data-testid="score-total">{score}</span> <small>/ 100</small></p>
        )}
        <ChecksPassed checks={checks} className="fi-display fi-score-checks" />
        <footer className="fi-score-record">
          <p>{PUBLISHED_PAGE_TEXT.publishedBy(site.host, dateText(site.fetchedAt))}</p>
          <a href={publishedPath(site.host)}>{SCORE_VIEW_TEXT.fullReport}</a>
        </footer>
      </Panel>
      <Stripe />
    </main>
  );
}
