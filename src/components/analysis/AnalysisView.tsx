"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { visitorTexts } from "@/lib/analysis/texts";
import type { VisitorFailure as Failure } from "@/lib/analysis/record";
import type { StatusBody as Status } from "@/lib/api/status";
import { AgentPanel } from "@/components/preview/AgentPanel";
import { ScanField } from "./ScanField";
import { EMPTY_SCAN_MAP, recordScanTarget, scanTarget, type ScanMap } from "./scan-map";
import styles from "./Scan.module.css";
import { InstallPanel } from "./InstallPanel";
import { signInHref } from "@/lib/accounts/return-to";
import { SAVE_REPORT_TEXT } from "@/lib/site/account-texts";
import { SaveReportButton } from "./SaveReportButton";
import { SignInForm } from "../SignInForm";
import { buttonState } from "../useOneAtATime";
import { useHydrated } from "../useHydrated";
import { ScoreReport, type ReportView } from "./ScoreReport";
import { isUtcTime } from "./poll";
import { retryMessage } from "./retry-time";
import { useRetryDeadline } from "./useRetryDeadline";
import { countingDelayMs } from "./request";
import { createStartController, continuationFor, type StartController, type StartState } from "./start-controller";
import { watchAnalysis, type WatchUpdate } from "./watch";
import { scanStepText } from "./scan-steps";

interface Report extends ReportView {
  bundleReady: boolean;
}

/**
 * The one status region of the results page. It stays mounted from the first render to the report, so a
 * screen reader announces each step and then that the report is ready. A failure is an alert of its own (Notice).
 */
export function AnalysisStatus({ state, status, map = EMPTY_SCAN_MAP }: { state: "working" | "ready" | "failed"; status: Status | null; map?: ScanMap }) {
  return (
    <div role="status">
      {state === "ready" ? <p className="sr-only">The report is ready.</p> : null}
      {state === "working" ? (
        <div className={`${styles.scan} fi-analysis-scan`} data-testid="analysis-progress">
          <ScanField map={map} target={scanTarget(status)} />
          <div className={styles.readout}>
            <p>{scanStepText(status)}</p>
            {status?.status === "queued" ? <p>{visitorTexts.queued}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface AnalysisProps {
  id: string;
  inputOrigin: string;
  canSave?: boolean;
  initialReport?: Report;
  initialFailure?: Failure;
}

/** A copied or expired analysis arrives complete. Only pending work needs a watcher. */
export function AnalysisView({ id, inputOrigin, canSave = false, initialReport, initialFailure }: AnalysisProps) {
  const [{ status, map }, setProgress] = useState<{ status: Status | null; map: ScanMap }>({ status: null, map: EMPTY_SCAN_MAP });
  const [outcome, setOutcome] = useState<Exclude<WatchUpdate, { kind: "progress" }> | null>(null);
  const report = initialReport ?? (outcome?.kind === "ready" ? outcome.report : undefined);
  const failure = initialFailure ?? (outcome?.kind === "failed" ? outcome.failure : undefined);
  const working = !initialReport && !initialFailure && !outcome;

  useEffect(() => {
    if (!working) return;
    return watchAnalysis(id, (event) => {
      if (event.kind !== "progress") return setOutcome(event);
      const { status } = event;
      setProgress((previous) => ({ status, map: recordScanTarget(previous.map, scanTarget(status)) }));
    });
  }, [id, working]);

  return (
    <>
      <AnalysisStatus state={working ? "working" : report && !failure ? "ready" : "failed"} status={status} map={map} />
      {working ? <a href="/bot" className="fi-analysis-bot">How RetrofitBot reads your site</a> : null}
      {failure ? (
        <AnalysisFailure id={id} failure={failure} inputOrigin={inputOrigin} />
      ) : report ? (
        <ReadyReport id={id} report={report} canSave={canSave} />
      ) : outcome?.kind === "paused" ? (
        <PausedAnalysis status={status} retryAt={outcome.retryAt} resume={() => setOutcome(null)} />
      ) : null}
    </>
  );
}

function PausedAnalysis({ status, retryAt, resume }: { status: Status | null; retryAt?: string; resume: () => void }) {
  const blocked = useRetryDeadline(retryAt);
  return (
    <div className="fi-analysis-failure">
      <Notice tone="action" title="Analysis paused" role="alert">
        <p>Retrofit could not get an update. You can resume this analysis without starting over.</p>
        {status ? <p>The last update was “{scanStepText(status)}”.</p> : null}
        {blocked && retryAt ? <p>Resume after {new Date(Math.ceil(Date.parse(retryAt) / 1000) * 1000).toLocaleString()}.</p> : null}
        <div className="fi-analysis-recovery">
          <Button onClick={() => { if (!retryAt || Date.parse(retryAt) <= Date.now()) resume(); }} disabled={blocked}>Resume</Button>
        </div>
      </Notice>
    </div>
  );
}

function ReadyReport({ id, report, canSave }: { id: string; report: Report; canSave: boolean }) {
  const hydrated = useHydrated();
  const readAt = new Date(report.fetchedAt);
  return (
    <ScoreReport
      report={report}
      readOn={hydrated ? readAt.toLocaleString() : `${readAt.toISOString().slice(0, 16).replace("T", " ")} UTC`}
      actions={{
        agent: (
          <AgentPanel
            basePath={`/p/${id}`}
            title="Try the agent Retrofit built"
            label={`Private preview. Unofficial. Built by Retrofit from public pages of ${report.host} on ${report.fetchedAt.slice(0, 10)}. Not affiliated with ${report.host}.`}
          />
        ),
        install: <InstallPanel id={id} host={report.host} score={report.score} available={report.bundleReady} />,
        save: canSave ? (
          <SaveReportButton analysisId={id} />
        ) : (
          <a href={signInHref(`/r/${id}`)} className="fi-report-save-link underline">
            {SAVE_REPORT_TEXT.signIn}
          </a>
        ),
        bundleReady: report.bundleReady,
      }}
    />
  );
}

/** Failures that a new analysis of the same address can fix. An address error needs a correction first. */
const RETRYABLE = new Set(["stale", "queue_expired", "crawl_error", "home_unavailable", "robots_unavailable", "unavailable", "unknown", "expired", "counting"]);

function AnalysisFailure({ id, failure, inputOrigin }: { id: string; failure: Failure; inputOrigin: string }) {
  const router = useRouter();
  const [retryError, setRetryError] = useState<Failure | null>(null);
  const [{ busy, waiting }, setState] = useState<StartState>({ busy: false, waiting: null });
  const starts = useRef<StartController | null>(null);
  const hydrated = useHydrated();
  const delay = retryError ? null : countingDelayMs(failure, "code");
  // Leaving the page aborts a pending start so a late answer cannot navigate.
  useEffect(() => {
    const controller = createStartController({
      onState: setState,
      onResult: (r) => (r.ok ? router.push(`/r/${r.id}`) : setRetryError(r.failure)),
    });
    starts.current = controller;
    // A job held back while the site's daily count was undecided: start again by itself after a moment.
    const next = continuationFor(id);
    if (delay !== null && next) controller.schedule(inputOrigin, delay, visitorTexts.countingRetry, next.remaining, next.deadline);
    return () => controller.dispose();
  }, [delay, id, inputOrigin, router]);
  const shown = retryError ?? failure;
  const blocked = useRetryDeadline(shown.retryAt);
  const timedLimit = isUtcTime(shown.retryAt) && ["client_limit", "account_limit", "daily_limit"].includes(shown.code);
  return (
    <div className="fi-analysis-failure">
      <Notice tone="action" title="Analysis stopped" role="alert">
        <p>{waiting ?? (hydrated ? retryMessage(shown, blocked) : shown.message)}</p>
        <div className="fi-analysis-recovery">
          {RETRYABLE.has(shown.code) || timedLimit ? (
            <Button onClick={() => busy || blocked || starts.current?.start(inputOrigin)} {...buttonState(hydrated, busy || blocked)}>
              {busy ? "Starting…" : shown.code === "expired" ? "Analyze again" : "Retry"}
            </Button>
          ) : null}
          <ButtonLink href="/" tone="quiet">Analyze another site</ButtonLink>
        </div>
      </Notice>
      {shown.code === "free_limit" ? <SignInForm returnTo="/" privacyHref="/privacy" /> : null}
    </div>
  );
}
