import type { LegalDocument } from "@/lib/site/legal-texts";
import { ReferencePage, ReferenceSection } from "./ReferencePage";

/** Renders a privacy or terms document from src/lib/site/legal-texts.ts. */
export function LegalPage({ doc }: { doc: LegalDocument }) {
  return (
    <ReferencePage title={doc.title} intro={doc.intro}>
      {doc.sections.map(({ heading, body }, index) => (
        <ReferenceSection key={heading} number={index + 1} heading={heading}>
          {body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </ReferenceSection>
      ))}
    </ReferencePage>
  );
}
