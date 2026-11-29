import { SitePage } from "@/components/SitePage";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { visitorTexts } from "@/lib/analysis/texts";

export default function AnalysisNotFound() {
  return (
    <SitePage title="Analysis not available" form="Form R-01 · Agent readiness inspection">
      <Notice tone="action" title="Open a new analysis" className="mt-6">
        <p>{visitorTexts.otherBrowser}</p>
        <div className="fi-analysis-recovery">
          <ButtonLink href="/">Analyze a site</ButtonLink>
        </div>
      </Notice>
    </SitePage>
  );
}
