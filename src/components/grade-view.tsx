import Link from "next/link";
import { formatPercent, type Locale, type T } from "@/i18n";
import { POLICY } from "@/lib/policy";
import type { Grade } from "@/server/governance";
import { OutcomeBadge, TimeText } from "./badges";
import { Empty, Pill } from "./ui";

export function GradeView({ grade, t, locale, publisher = false }: { grade: Grade; t: T; locale: Locale; publisher?: boolean }) {
  const tone = grade.band === "mostly_supported" ? "green" : grade.band === "mixed" ? "amber" : grade.band === "frequent_inaccuracies" ? "red" : "slate";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={tone}>{t(`grade.band.${grade.band}`)}</Pill>
        {grade.share !== null ? <span className="text-sm">{t("grade.share", { share: formatPercent(locale, grade.share), supported: grade.supported, eligible: grade.eligible })}</span> : null}
      </div>
      <p className="text-sm text-slate-700">{t("grade.scope", { min: POLICY.grades.minResolvedAssertions })}</p>
      {publisher ? <p className="text-sm font-semibold text-slate-800">{t("grade.publisherNote")}</p> : null}
      <dl className="grid gap-1 text-sm sm:grid-cols-[16rem_1fr]">
        <dt className="font-semibold">{t("grade.sample")}</dt>
        <dd>{grade.eligible}</dd>
        <dt className="font-semibold">{t("grade.period")}</dt>
        <dd>{grade.period.from ? <><TimeText date={grade.period.from} locale={locale} /> – <TimeText date={grade.period.to} locale={locale} /></> : "–"}</dd>
        <dt className="font-semibold">{t("grade.topics")}</dt>
        <dd>{grade.topics.length ? grade.topics.map((x) => `${t(`topic.${x.topic}`)} (${x.count})`).join(", ") : "–"}</dd>
        <dt className="font-semibold">{t("grade.excluded")}</dt>
        <dd>{t("grade.excludedDetail", { unresolved: grade.excludedUnresolved, disputed: grade.excludedDisputed, nonFactual: grade.excludedNonFactual })}</dd>
        <dt className="font-semibold">{t("grade.corrections")}</dt>
        <dd>{grade.corrections}</dd>
      </dl>
      <h3 className="font-bold">{t("grade.decisions")}</h3>
      {grade.items.length === 0 ? (
        <Empty>{t("grade.noItems")}</Empty>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {grade.items.map((i) => (
            <li key={i.claimSlug} className="rounded-md border border-slate-300 bg-white p-2">
              <Link href={`/claims/${i.claimSlug}`}>{i.wording}</Link>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span>{t(i.polarity === "affirms" ? "assertion.affirms" : "assertion.denies")}</span>
                {i.outcome ? <OutcomeBadge outcome={i.outcome} t={t} /> : null}
                <Pill>{t(`grade.effect.${i.effect}`)}</Pill>
                {i.corrected ? <Pill tone="blue">{t("assertion.corrected")}</Pill> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-600">{t("grade.noPowers")}</p>
    </div>
  );
}
