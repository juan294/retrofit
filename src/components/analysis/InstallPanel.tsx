import { ButtonLink } from "@/components/ui/Button";
import { MonoLabel, Panel } from "@/components/ui/Surface";
import { LEAD_EMAIL, leadMailto } from "@/lib/site/own-site";

interface InstallProps {
  id: string;
  host: string;
  score: number | null;
  available: boolean;
}

export function InstallPanel({ id, host, score, available }: InstallProps) {
  const contact = (
    <div className="fi-report-work-order">
      <MonoLabel>Work order</MonoLabel>
      <strong>Rather have us do it?</strong>
      <a className="underline" href={leadMailto(host, score)}>Email {LEAD_EMAIL}</a>
    </div>
  );
  return (
    <section id="report-install" tabIndex={-1} aria-labelledby={available ? "install-heading" : undefined} className="fi-report-section">
      {available ? <h2 id="install-heading" className="fi-display fi-report-heading">Put this agent on your site</h2> : null}
      <Panel raised className="fi-report-install-card">
        {available ? (
          <div className="fi-report-download">
            <strong>Download a copy that runs on your own website.</strong>
            <ButtonLink href={`/p/${id}/bundle.zip`} download display lift>Download the files</ButtonLink>
            <p>If interrupted, discard the partial ZIP and download the files again here.</p>
            <p>For a site you own. Unzip, copy the contents of the <code>site</code> folder to your web root, then open <code>/assistant/</code>. The README has the details.</p>
          </div>
        ) : null}
        {contact}
      </Panel>
    </section>
  );
}
