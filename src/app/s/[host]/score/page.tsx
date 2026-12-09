import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ScoreCertificate } from "@/components/publish/ScoreCertificate";
import { publishedUrl } from "@/lib/publish/url";
import { getServerDeps } from "@/lib/server/runtime";
import { PUBLISHED_PAGE_TEXT } from "@/lib/site/publish-texts";
import { SCORE_VIEW_TEXT } from "@/lib/site/score-view-texts";
import { load } from "../load";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ host: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const robots = { index: false };
  try {
    const site = await load((await params).host);
    if (!site) return { title: `${PUBLISHED_PAGE_TEXT.notFoundTitle} · Retrofit`, robots };
    return {
      title: SCORE_VIEW_TEXT.metaTitle(site.host), robots,
      alternates: { canonical: publishedUrl(getServerDeps().config.publicOrigin, site.host) },
    };
  } catch {
    return { title: `${PUBLISHED_PAGE_TEXT.unavailableTitle} · Retrofit`, robots };
  }
}

export default async function ScoreViewPage({ params }: Props) {
  const site = await load((await params).host);
  if (!site) notFound();
  return <ScoreCertificate site={site} />;
}
