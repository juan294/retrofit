import { SitePage } from "@/components/SitePage";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { PUBLISHED_PAGE_TEXT as T } from "@/lib/site/publish-texts";

export default function PublishedNotFound() {
  return (
    <SitePage title={T.notFoundTitle} form="Form R-03 · Public record">
      <Notice tone="info" className="fi-published-recovery">
        <p>{T.notFound}</p>
        <ButtonLink href="/">{T.analyze}</ButtonLink>
      </Notice>
    </SitePage>
  );
}
