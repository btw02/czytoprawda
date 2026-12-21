import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { SyntheticNotice, TimeText } from "@/components/badges";
import { BlockButton, ReportButton } from "@/components/forms/claim";
import { GradeView } from "@/components/grade-view";
import { Card, Empty, Pill, Section } from "@/components/ui";
import { POLICY } from "@/lib/policy";
import { blockedIds } from "@/server/moderation";
import { pageContext } from "@/server/page";
import { accountProfile } from "@/server/profiles";

export const dynamic = "force-dynamic";

export default async function ProfilePage({ params }: { params: Promise<{ handle: string }> }) {
  const { t, locale, viewer } = await pageContext();
  const p = await accountProfile(getDb(), decodeURIComponent((await params).handle));
  if (!p) notFound();
  const blocked = viewer ? (await blockedIds(getDb(), viewer.id)).has(p.user.id) : false;
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-black">@{p.user.handle}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
          {p.user.role !== "user" ? <Pill tone="blue">{t(`role.${p.user.role}`)}</Pill> : null}
          {t("profile.joined")} <TimeText date={p.user.createdAt} locale={locale} />
        </p>
        {p.user.synthetic ? <SyntheticNotice t={t} /> : null}
        {p.user.bio ? <p className="whitespace-pre-wrap">{p.user.bio}</p> : null}
        <p className="text-sm text-slate-700">{t("profile.pseudonym")}</p>
        {viewer && viewer.id !== p.user.id ? (
          <div className="flex flex-wrap items-start gap-3">
            <BlockButton handle={p.user.handle} blocked={blocked} />
            <ReportButton targetKind="user" targetId={p.user.id} />
          </div>
        ) : null}
      </div>
      <Section id="grade" title={t("profile.grade")} description={t("profile.gradeLead")}>
        <Card>{p.grade ? <GradeView grade={p.grade} t={t} locale={locale} /> : <Empty>{t("profile.noAssertions")}</Empty>}</Card>
      </Section>
      <Section id="evidence-history" title={t("profile.evidence")}>
        <p className="text-sm">{t("profile.evidenceCounts", { accepted: p.acceptedEvidence, checks: p.acceptedDistinctChecks, needed: POLICY.eligibility.minAcceptedEvidence, neededChecks: POLICY.eligibility.minDistinctChecks })}</p>
        {p.evidence.length === 0 ? (
          <Empty>{t("profile.noEvidence")}</Empty>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {p.evidence.map((e) => (
              <li key={e.id}>
                <Pill tone={e.status === "accepted" ? "green" : e.status === "rejected" ? "red" : "slate"}>{t(`evidence.status.${e.status}`)}</Pill>{" "}
                <Link href={`/claims/${e.slug}`}>{t(`assessment.stance.${e.stance}`)}</Link> · <TimeText date={e.createdAt} locale={locale} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="published" title={t("profile.published")}>
        {p.published.length === 0 ? (
          <Empty>{t("profile.noPublished")}</Empty>
        ) : (
          <ul className="list-disc pl-6 text-sm">
            {p.published.map((c) => (
              <li key={c.slug}>
                <Link href={`/claims/${c.slug}`}>{c.wording}</Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {p.reviews.length > 0 || p.roles.length > 0 ? (
        <Section id="reviewing" title={t("profile.reviewing")}>
          <ul className="list-disc pl-6 text-sm">
            {p.roles.map((r) => (
              <li key={r.id}>
                <TimeText date={r.createdAt} locale={locale} />: {t(`role.${r.roleFrom}`)} → {t(`role.${r.roleTo}`)} — {r.explanation}
              </li>
            ))}
          </ul>
          <p className="text-sm">{t("profile.reviewCount", { count: p.reviews.length })}</p>
        </Section>
      ) : null}
    </>
  );
}
