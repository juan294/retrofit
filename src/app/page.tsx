import { headers } from "next/headers";
import Link from "next/link";
import { connection } from "next/server";
import { AgentPanel } from "@/components/preview/AgentPanel";
import { ExampleSheet } from "@/components/home/ExampleSheet";
import { PageShell } from "@/components/PageShell";
import { UrlForm } from "@/components/UrlForm";
import { MonoLabel, Panel, Stripe } from "@/components/ui/Surface";
import { getConfig } from "@/lib/config";
import { HOME_TEXT } from "@/lib/site/home-texts";
import { LEAD_EMAIL, leadMailto, retrofitJsonLd } from "@/lib/site/own-site";

export default async function Home() {
  // Render per request so that each response carries its own CSP nonce.
  await connection();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // JSON-LD is data, not script; "<" is escaped so no value can close the element.
  const jsonLd = JSON.stringify(retrofitJsonLd(getConfig().publicOrigin)).replace(/</g, "\\u003c");
  const [firstLine, secondLine, lastLine] = HOME_TEXT.headlineLines;

  return (
    <PageShell form={HOME_TEXT.form}>
      <main className="fi-home">
        {/* eslint-disable-next-line react/no-danger -- JSON-LD is a data block built from constants with "<" escaped; React would entity-encode it as markup */}
        <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: jsonLd }} />
        <section className="fi-home-hero fi-on-accent">
          <MonoLabel>{HOME_TEXT.eyebrow}</MonoLabel>
          <h1 className="fi-display" aria-label={HOME_TEXT.headline}>
            {firstLine}<br /> {secondLine}<br /> {lastLine}
          </h1>
          <p className="fi-home-lead">{HOME_TEXT.lead}</p>
          <Panel raised className="fi-home-address">
            <UrlForm />
            <p className="fi-home-crawler">
              {HOME_TEXT.crawler} <Link href="/bot" className="underline">{HOME_TEXT.crawlerLink}</Link>.
            </p>
          </Panel>
        </section>
        <Stripe className="fi-home-stripe" />

        <section className="fi-home-section fi-home-outputs">
          <h2 className="fi-display fi-home-section-title">
            {HOME_TEXT.outputTitleLines[0]}<br /> {HOME_TEXT.outputTitleLines[1]}
          </h2>
          <ol className="fi-home-output-list" role="list">
            {HOME_TEXT.outputs.map(({ title, text }, index) => (
              <li key={title}>
                <span className="fi-display fi-home-output-index" aria-hidden="true">0{index + 1}</span>
                <h3 className="fi-display">{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="fi-home-section fi-home-split fi-home-inspection">
          <div className="fi-home-section-copy">
            <MonoLabel>{HOME_TEXT.sheetLabel}</MonoLabel>
            <h2 className="fi-display fi-home-section-title">{HOME_TEXT.sheetTitle}</h2>
            <p>{HOME_TEXT.sheetIntro}</p>
          </div>
          <ExampleSheet />
        </section>

        <section className="fi-home-section fi-home-split fi-on-ink">
          <div className="fi-home-section-copy">
            <MonoLabel>{HOME_TEXT.agentLabel}</MonoLabel>
            <h2 className="fi-display fi-home-section-title">{HOME_TEXT.agentTitle}</h2>
            <p>{HOME_TEXT.agentIntro}</p>
          </div>
          <div className="fi-home-agent">
            <AgentPanel basePath="" title="Retrofit agent" />
          </div>
        </section>

        <section className="fi-home-section">
          <div className="fi-home-work-order">
            <div className="fi-home-section-copy">
              <MonoLabel>{HOME_TEXT.installLabel}</MonoLabel>
              <h2 className="fi-display">{HOME_TEXT.installTitle}</h2>
              <p>{HOME_TEXT.installIntro}</p>
            </div>
            <a className="fi-on-accent fi-home-email" href={leadMailto()}>
              <MonoLabel aria-hidden="true">Email</MonoLabel>
              <span>{LEAD_EMAIL}</span>
            </a>
          </div>
        </section>
      </main>
    </PageShell>
  );
}
