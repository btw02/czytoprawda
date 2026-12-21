import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { safeHost } from "@/components/assessment-view";
import { SyntheticNotice, TimeText } from "@/components/badges";
import { Card } from "@/components/ui";
import { getSource } from "@/server/claims";
import { pageContext } from "@/server/page";

export const dynamic = "force-dynamic";

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await pageContext();
  const src = await getSource(getDb(), (await params).id);
  if (!src) notFound();
  const { doc } = src;
  return (
    <>
      <h1 className="text-2xl font-black">{doc.title ?? safeHost(doc.finalUrl)}</h1>
      {doc.synthetic ? <SyntheticNotice t={t} /> : null}
      <Card>
        <dl className="grid gap-1 text-sm sm:grid-cols-[12rem_1fr]">
          <dt className="font-semibold">{t("source.address")}</dt>
          <dd>{doc.finalUrl.startsWith("http") ? <a href={doc.finalUrl} rel="noopener noreferrer nofollow" target="_blank">{doc.finalUrl}</a> : doc.finalUrl}</dd>
          <dt className="font-semibold">{t("source.publisher")}</dt>
          <dd>{doc.siteName ?? safeHost(doc.finalUrl)}</dd>
          <dt className="font-semibold">{t("assessment.published")}</dt>
          <dd>{doc.publishedAt ? <TimeText date={doc.publishedAt} locale={locale} /> : t("source.unknown")}</dd>
          <dt className="font-semibold">{t("assessment.retrieved")}</dt>
          <dd><TimeText date={doc.retrievedAt} locale={locale} withTime /></dd>
          <dt className="font-semibold">{t("source.fingerprint")}</dt>
          <dd className="font-mono text-xs">{doc.contentHash?.slice(0, 16)}…</dd>
        </dl>
        <p className="mt-3 text-sm text-slate-700">{t("source.notGraded")}</p>
      </Card>
      <h2 className="text-xl font-bold">{t("source.citedIn")}</h2>
      <ul className="flex flex-col gap-3">
        {src.citing.map((c, i) => (
          <li key={i} className="rounded-md border border-slate-300 bg-white p-3 text-sm">
            <Link href={`/claims/${c.slug}`} className="font-semibold">{c.wording}</Link>
            <blockquote className="quote mt-2" lang={doc.language ?? undefined}>„{c.quote}”</blockquote>
            {c.translation ? <p className="mt-1">{t("assessment.translation")}: {c.translation}</p> : null}
            <p className="mt-1 text-slate-700">{t(`assessment.stance.${c.stance}`)}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
