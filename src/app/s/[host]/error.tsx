"use client";

import { SitePage } from "@/components/SitePage";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { PUBLISHED_PAGE_TEXT as T } from "@/lib/site/publish-texts";

/** /s/<host> while the account data is unavailable: the fixed text and a retry, nothing of the error itself. */
export default function PublishedError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <SitePage title={T.unavailableTitle} form="Form R-03 · Public record">
      <Notice tone="action" role="alert" className="fi-published-recovery">
        <p>{T.unavailable}</p>
        <Button onClick={retry}>{T.tryAgain}</Button>
      </Notice>
    </SitePage>
  );
}
