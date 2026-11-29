import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ReferenceNumber, ReferencePage, ReferenceSection } from "@/components/ReferencePage";
import { AgentPanel } from "@/components/preview/AgentPanel";
import { CONFORMANCE_FIXTURES, CONFORMANCE_NETWORK } from "@/lib/peer/conformance";
import { PEER_ORIGIN, RETROFIT_ORIGIN } from "@/lib/peer/host";

export const metadata: Metadata = {
  title: "Conformance · Retrofit",
  description: "Retrofit's published open agentic web conformance fixtures, and a chat that runs them.",
};

/**
 * Retrofit's published conformance fixtures (phase-7.md, "Production peer"). Permanent and
 * public: the network, the peer and this page are the same for every visitor and every
 * deployment. The chat boots retrofit_conformance through Preview, so the page's fetch
 * guard and CSP apply as on every other agent page.
 */
export default async function Conformance() {
  // Render per request so that each response carries its own CSP nonce.
  await connection();
  return (
    <ReferencePage
      title="Conformance fixtures"
      intro={
        <>
          Retrofit publishes a small agent network, <code>{CONFORMANCE_NETWORK}</code>, that calls one working partner network and three that must fail safely.
          Other sites and the organizers&apos; partner check can read it at <code>{`${RETROFIT_ORIGIN}/${CONFORMANCE_NETWORK}`}</code>. The partner networks are on{" "}
          <a href={PEER_ORIGIN} className="underline">
            Harbor tours demo
          </a>
          , Retrofit&apos;s synthetic site with fictional tours. This network is separate from{" "}
          <Link href="/" className="underline">
            Retrofit&apos;s own agent
          </Link>
          .
        </>
      }
    >
      <ReferenceSection number={1} heading="The fixtures">
        <dl className="fi-conformance-sheet" data-testid="conformance-fixtures">
          {CONFORMANCE_FIXTURES.map(({ tool, label, url, expect }) => (
            <div key={tool}>
              <dt>{label} (<code>{tool}</code>)</dt>
              <dd><code>{url}</code><br />{expect}</dd>
            </div>
          ))}
        </dl>
        <p>The runtime also limits each message to 4 partner calls in total and 1 call per partner; a turn that asks for more shows a limit notice.</p>
      </ReferenceSection>
      <section className="fi-reference-runtime">
        <ReferenceNumber number={2} />
        <AgentPanel basePath="" network={CONFORMANCE_NETWORK} title="Run the fixtures" />
      </section>
    </ReferencePage>
  );
}
