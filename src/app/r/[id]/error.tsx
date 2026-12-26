"use client";

import { SitePage } from "@/components/SitePage";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

export default function AnalysisError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <SitePage title="Temporarily unavailable" form="Form R-01 · Agent readiness inspection">
      <Notice tone="action" role="alert">
        <p>Retrofit could not open this report. Retry when you’re connected.</p>
        <Button onClick={retry}>Retry</Button>
      </Notice>
    </SitePage>
  );
}
