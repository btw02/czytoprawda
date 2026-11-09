import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { SyntheticNotice, TimeText } from "@/components/badges";
import { GradeView } from "@/components/grade-view";
import { Card, Empty, Section } from "@/components/ui";
import { pageContext } from "@/server/page";
import { speakerPage } from "@/server/profiles";

export const dynamic = "force-dynamic";

export default async function SpeakerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { t, locale } = await pageContext();
  const p = await speakerPage(getDb(), (await params).slug);
  if (!p) notFound();
  return (
    <>
      <h1 className="text-2xl font-black">{p.speaker.name}</h1>
      <p className="text-sm text-slate-700">{t(`assertion.kinds.${p.speaker.kind === "account" ? "self" : p.speaker.kind}`)}</p>
      {p.speaker.synthetic ? <SyntheticNotice t={t} /> : null}
      <Section id="grade" title={t("profile.grade")} description={t("speaker.gradeLead")}>
        <Card>
          <GradeView grade={p.grade} t={t} locale={locale} publisher={p.speaker.kind === "publisher"} />
        </Card>
      </Section>
      <Section id="events" title={t("speaker.events")}>
        {p.events.length === 0 ? (
          <Empty>{t("speaker.noEvents")}</Empty>
        ) : (
          <ol className="list-decimal pl-6 text-sm">
            {p.events.map(({ e, slug }) => (
              <li key={e.id}>
                <TimeText date={e.createdAt} locale={locale} withTime />: {t(`reputation.${e.kind}`)} ({t(`grade.effect.${e.effect}`)}) — <Link href={`/claims/${slug}`}>{t("speaker.seeCheck")}</Link>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </>
  );
}
