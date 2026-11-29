import type { ReactNode } from "react";
import { PageShell } from "./PageShell";
import { MonoLabel } from "./ui/Surface";

export function ReferencePage({ title, intro, children }: { title: ReactNode; intro: ReactNode; children: ReactNode }) {
  return (
    <PageShell form="Form R-06 · Reference">
      <main className="fi-reference">
        <header className="fi-reference-header fi-on-accent">
          <h1 className="fi-display">{title}</h1>
          <p>{intro}</p>
        </header>
        <div className="fi-reference-body">{children}</div>
      </main>
    </PageShell>
  );
}

export function ReferenceNumber({ number }: { number: number }) {
  return <MonoLabel className="fi-reference-number" aria-hidden="true">{String(number).padStart(2, "0")}</MonoLabel>;
}

export function ReferenceSection({ number, heading, children }: { number: number; heading: string; children: ReactNode }) {
  return (
    <section className="fi-reference-section">
      <div className="fi-reference-heading">
        <ReferenceNumber number={number} />
        <h2 className="fi-display">{heading}</h2>
      </div>
      <div className="fi-reference-copy">{children}</div>
    </section>
  );
}
