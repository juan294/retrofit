import type { Metadata } from "next";
import { ReferencePage, ReferenceSection } from "@/components/ReferencePage";
import { CodeBlock } from "@/components/ui/Surface";
import { SCORE_ENDPOINT_TEXT } from "@/lib/analysis/texts";

export const metadata: Metadata = { title: "RetrofitBot · Retrofit" };

export default function BotPage() {
  return (
    <ReferencePage
      title={<>Retrofit<wbr />Bot</>}
      intro={
        <>
          RetrofitBot reads a public website when someone asks Retrofit to score it. It identifies itself with the user agent{" "}
          <code>RetrofitBot/0.1</code> and a link to this page.
        </>
      }
    >
      <ReferenceSection number={1} heading="What it reads">
        <ul className="fi-reference-list">
          <li>robots.txt, before anything else, on every host it contacts.</li>
          <li>The home page and at most 11 more pages linked from it on the same host.</li>
          <li>/agent-manifest.json, /llms.txt and /sitemap.xml, and the agent network file your manifest declares, which can be on another host.</li>
          <li>It never reads sign-in, account, cart, checkout or administration pages, and never submits a form.</li>
        </ul>
      </ReferenceSection>
      <ReferenceSection number={2} heading="Its limits">
        <ul className="fi-reference-list">
          <li>At most one request per second to a host, or your full Crawl-delay if it is longer. When the next request would not fit in the time limit of one crawl, it stops instead of waiting less.</li>
          <li>At most 2 MB per page, 8 seconds per request and 45 seconds per site.</li>
          <li>Results are usually kept for up to 24 hours; a site's verified owner can ask for a new read one hour after the last one. It sends no cookies and keeps no email addresses.</li>
          <li>It reads only public addresses on ports 80 and 443.</li>
        </ul>
      </ReferenceSection>
      <ReferenceSection number={3} heading="How to block it">
        <p>Add these lines to your robots.txt. RetrofitBot then stops and reads nothing else from your site.</p>
        <pre><CodeBlock>{"User-agent: RetrofitBot\nDisallow: /"}</CodeBlock></pre>
      </ReferenceSection>
      <ReferenceSection number={4} heading="For agents">
        <p id="score-api">{SCORE_ENDPOINT_TEXT}</p>
      </ReferenceSection>
    </ReferencePage>
  );
}
