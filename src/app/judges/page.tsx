import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { JudgeForm } from "@/components/JudgeForm";
import { PageShell } from "@/components/PageShell";
import { MonoLabel, Panel, Stripe } from "@/components/ui/Surface";

export const metadata: Metadata = {
  title: "Judges · Retrofit",
  robots: { index: false, follow: false },
};

export default async function JudgesPage() {
  // Render per request so that each response carries its own CSP nonce.
  await connection();
  return (
    <PageShell form="Form R-05 · Judge pass">
      <main className="fi-auth-page fi-judges">
        <div className="fi-auth-copy fi-on-ink">
          <MonoLabel className="fi-judge-event">Open Agentic Web Challenge</MonoLabel>
          <h1 className="fi-display">Judges</h1>
          <p>
            Enter the judge code to use the judges&apos; share of Retrofit&apos;s free AI in this browser.
            To use your own AI key, open <strong>Advanced</strong> below the chat.
          </p>
          <p>
            You enter the code once. Judge access then stays on in this browser until judging ends, and the panel next to an agent shows that it is on.
          </p>
        </div>
        <div className="fi-auth-content">
          <Panel raised className="fi-judge-panel">
            <Stripe />
            <JudgeForm />
          </Panel>
          <Link href="/" className="fi-judge-home underline">Go to the home page and analyze a site</Link>
        </div>
      </main>
    </PageShell>
  );
}
