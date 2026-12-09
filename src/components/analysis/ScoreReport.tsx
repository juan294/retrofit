import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { MonoLabel, Panel, Stamp } from "@/components/ui/Surface";
import type { CheckId } from "@/lib/score/definitions";
import { FIX_HINTS, fixFirst } from "@/lib/score/fixes";
import { groupPoints } from "@/lib/score/group-points";

export interface CheckView {
  id: string;
  group: string;
  weight: number;
  result: "pass" | "fail" | "not-checked";
  rule: string;
  evidence: string;
}

/** The score report fields the page shows. */
export interface ReportView {
  host: string;
  score: number | null;
  scoreVersion?: string;
  summary: string;
  webmcp: string;
  fetchedAt: string;
  checks: CheckView[];
}

/** A stored report (saved or published) as the page shows it: a stored value, so a missing check list is empty. */
export function storedReportView(report: Record<string, unknown>): ReportView {
  const view = report as unknown as ReportView;
  return { ...view, checks: Array.isArray(view.checks) ? view.checks : [] };
}

interface ReportActions {
  agent: ReactNode;
  install: ReactNode;
  save: ReactNode;
  bundleReady: boolean;
}

const RESULT_TEXT = { pass: "pass", fail: "fail", "not-checked": "not checked" } as const;
// Saved and published v1 reports keep the rules from when they were scored.
const LEGACY_FIX_HINTS: Partial<Record<CheckId, string>> = {
  "disc.sitemap": "Add a sitemap.xml and declare it in robots.txt with a Sitemap: line.",
  "read.server-text": "Put your main text in the HTML the server sends, because many agents do not run JavaScript.",
  "read.lang": 'Declare the page language, for example <html lang="en">.',
  "data.business": "Describe your business in JSON-LD: an Organization or LocalBusiness with its name and its URL or address.",
  "data.offers": "List what you offer in JSON-LD as Product, Offer, MenuItem, Event or Service.",
  "act.task-links": "Link from the home page to the pages where people act: contact, booking, ordering or the menu.",
};

function fixFor(check: CheckView, scoreVersion: ReportView["scoreVersion"]) {
  const id = check.id as CheckId;
  const legacy = scoreVersion === "score/v1" ? LEGACY_FIX_HINTS[id] : undefined;
  return legacy ?? FIX_HINTS[id] ?? check.rule;
}

function CheckRow({ check, scoreVersion }: { check: CheckView; scoreVersion: ReportView["scoreVersion"] }) {
  return (
    <details data-testid={`check-${check.id}`} className="fi-report-check" open={check.result === "fail"}>
      <summary>
        <strong className="fi-mono" data-result={check.result}>{RESULT_TEXT[check.result]}</strong>
        <span>{check.rule}</span>
        <span className="fi-mono fi-report-check-points">({check.weight} points)</span>
        <span className="fi-report-check-toggle" aria-hidden="true">+</span>
      </summary>
      <div className="fi-report-evidence">
        <p>{check.evidence}</p>
        {check.result === "fail" ? <p className="fi-on-accent"><b>Fix:</b> {fixFor(check, scoreVersion)}</p> : null}
      </div>
    </details>
  );
}

/** Count the stored outcomes even when an older report has no summary counters. */
export function ChecksPassed({ checks, className }: { checks: CheckView[]; className: string }) {
  let checked = 0;
  let passed = 0;
  for (const check of checks) {
    if (check.result !== "not-checked") checked++;
    if (check.result === "pass") passed++;
  }
  return <p className={className} data-testid="score-passed">{passed} of {checked} checks passed.</p>;
}

/** The live, saved and published report use the same stored score and checks. Only the live report has install and save actions. */
export function ScoreReport({ report, readOn, actions, overviewHeader, children }: {
  report: ReportView;
  readOn: string;
  actions?: ReportActions;
  overviewHeader?: ReactNode;
  children?: ReactNode;
}) {
  const groups = groupPoints(report.checks);
  const fixes = fixFirst(report.checks);
  return (
    <section className="fi-report">
      {actions ? (
        <nav className="fi-report-nav fi-desk fi-mono" aria-label="Report sections">
          <a href="#report-score">01 Score</a>
          {fixes.length ? <a href="#report-fixes">02 Fix first</a> : null}
          <a href="#report-agent">03 The agent</a>
          {actions.bundleReady ? <a href="#report-install">04 Install</a> : null}
          <a href="#report-checks">05 All checks</a>
        </nav>
      ) : null}
      <section id="report-score" tabIndex={-1} aria-labelledby="score-heading" className="fi-report-section">
        {overviewHeader ? null : <p className="fi-mono fi-report-date">Read on {readOn}.</p>}
        <div className="fi-report-overview">
          {overviewHeader}
          <Panel raised className="fi-report-score fi-on-accent">
            <h2 id="score-heading" className="fi-mono">Score</h2>
            {report.score === null ? (
              <p className="fi-display fi-report-no-score">No score</p>
            ) : (
              <p className="fi-display fi-report-number">
                <span data-testid="score-total">{report.score}</span> <span>/ 100</span>
              </p>
            )}
            <Stamp className="fi-report-stamp" aria-hidden="true">
              <span className="fi-display">Inspected</span>
              {report.scoreVersion ? <MonoLabel>{report.scoreVersion}</MonoLabel> : null}
            </Stamp>
          </Panel>
          <div className="fi-report-breakdown">
            <ChecksPassed checks={report.checks} className="fi-display fi-report-checked" />
            <ul className="fi-report-groups">
              {groups.map(({ group, checked, earned, total }) => (
                <li key={group}>
                  <span>{group}</span>
                  <span className="fi-report-meter" data-checked={checked > 0} aria-hidden="true">
                    {checked > 0 && total > 0 ? <span style={{ width: `${100 * earned / total}%` }} /> : null}
                  </span>
                  <MonoLabel className="fi-report-points">{checked > 0 ? `${earned} / ${total}` : "Not checked"}</MonoLabel>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {fixes.length ? (
        <section id="report-fixes" tabIndex={-1} aria-labelledby="report-fixes-heading" className="fi-report-section fi-on-ink" data-testid="fix-first">
          <h2 id="report-fixes-heading" className="fi-display fi-report-heading">Fix these first</h2>
          <ol className="fi-report-fixes" role="list">
            {fixes.map((check, index) => (
              <li key={check.id}>
                <span className="fi-display fi-report-rank" aria-hidden="true">{index + 1}</span>
                <span>{fixFor(check, report.scoreVersion)}</span>{" "}
                <MonoLabel className="fi-on-accent">({check.weight} points)</MonoLabel>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {children}
      {actions ? (
        <>
          <section id="report-agent" tabIndex={-1} aria-label="The agent" className="fi-report-section fi-on-accent">{actions.agent}</section>
          {actions.install}
          <div className="fi-report-save">{actions.save}</div>
        </>
      ) : null}

      <section id="report-checks" tabIndex={-1} aria-labelledby="report-checks-heading" className="fi-report-section">
        <h2 id="report-checks-heading" className="fi-display fi-report-heading">All checks</h2>
        <p className="fi-report-summary">{report.summary} WebMCP tools: {report.webmcp}.</p>
        {groups.map(({ group }) => (
          <div key={group} className="fi-report-check-group">
            <h3 className="fi-display">{group}</h3>
            <div>
              {report.checks.filter((check) => check.group === group).map((check) => <CheckRow key={check.id} check={check} scoreVersion={report.scoreVersion} />)}
            </div>
          </div>
        ))}
      </section>

      {actions ? (
        <nav className="fi-phone-actions" aria-label="Report actions">
          <ButtonLink href="#report-agent" tone="accent" display>Try the agent</ButtonLink>
          {actions.bundleReady ? <ButtonLink href="#report-install" display>Get the files</ButtonLink> : null}
        </nav>
      ) : null}
    </section>
  );
}
