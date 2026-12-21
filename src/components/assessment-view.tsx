/** The evidence/AI assessment view: findings, citations, contrary evidence, limitations, date. */
import Link from "next/link";
import type { Locale, T } from "@/i18n";
import { OutcomeBadge, SyntheticNotice, TimeText } from "./badges";
import { Pill } from "./ui";

export type CitationView = {
  c: { id: string; quote: string; stance: string; translation: string | null; translationLang: string | null; independenceGroup: string; note: string | null };
  doc: { id: string; title: string | null; finalUrl: string; siteName: string | null; language: string | null; publishedAt: Date | null; retrievedAt: Date };
};

export type AssessmentLike = {
  outcome: string;
  claimText: string;
  summary: string;
  reasoning: string;
  limitations: string[];
  conflicts: string | null;
  asOf: Date;
  provisional: boolean;
  model: string;
  synthetic: boolean;
  validation: unknown;
  versionNo?: number | null;
};

const STANCE_ORDER = ["supports", "contradicts", "context"] as const;

export function AssessmentView({ a, citations, t, locale, linkSources = true }: { a: AssessmentLike; citations: CitationView[]; t: T; locale: Locale; linkSources?: boolean }) {
  const report = (a.validation ?? {}) as { dropped?: { reason: string; quote: string }[]; independentSupporting?: number; independentContradicting?: number; rules?: string[]; outcomeChangedFrom?: string | null };
  return (
    <div className="flex flex-col gap-4">
      {a.synthetic ? <SyntheticNotice t={t} kind="provider" /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <OutcomeBadge outcome={a.outcome} t={t} />
        {a.provisional ? <Pill tone="slate">{t("assessment.provisional")}</Pill> : null}
        <span className="text-sm text-slate-700">
          {t("assessment.asOf")} <TimeText date={a.asOf} locale={locale} />
        </span>
      </div>
      <p className="text-lg font-semibold">{a.summary}</p>
      <div className="prose-text text-slate-800">
        {a.reasoning.split(/\n{2,}/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      {a.conflicts ? (
        <div>
          <h4 className="font-bold">{t("assessment.conflicts")}</h4>
          <p className="text-slate-800">{a.conflicts}</p>
        </div>
      ) : null}
      {STANCE_ORDER.map((stance) => {
        const list = citations.filter((c) => c.c.stance === stance);
        if (list.length === 0) return null;
        const groups = new Set(list.map((c) => c.c.independenceGroup)).size;
        return (
          <div key={stance} className="flex flex-col gap-2">
            <h4 className="font-bold">
              {t(`assessment.stance.${stance}`)} <span className="font-normal text-slate-700">({t("assessment.independentSources", { count: groups })})</span>
            </h4>
            <ul className="flex flex-col gap-3">
              {list.map((c) => (
                <li key={c.c.id} className="rounded-md border border-slate-300 bg-slate-50 p-3">
                  <blockquote className="quote text-slate-900" lang={c.doc.language ?? undefined}>
                    „{c.c.quote}”
                  </blockquote>
                  {c.c.translation ? (
                    <p className="mt-1 text-sm text-slate-800">
                      <span className="font-semibold">{t("assessment.translation")}:</span> <span lang={c.c.translationLang ?? undefined}>{c.c.translation}</span>
                    </p>
                  ) : null}
                  <p className="mt-2 text-sm text-slate-700">
                    {linkSources ? <Link href={`/sources/${c.doc.id}`}>{c.doc.title ?? c.doc.finalUrl}</Link> : <span>{c.doc.title ?? c.doc.finalUrl}</span>}
                    {" · "}
                    <a href={c.doc.finalUrl.startsWith("fixture:") ? undefined : c.doc.finalUrl} rel="noopener noreferrer nofollow" target="_blank">
                      {c.doc.siteName ?? safeHost(c.doc.finalUrl)}
                    </a>
                    {c.doc.publishedAt ? (
                      <>
                        {" · "}
                        {t("assessment.published")} <TimeText date={c.doc.publishedAt} locale={locale} />
                      </>
                    ) : null}
                    {" · "}
                    {t("assessment.retrieved")} <TimeText date={c.doc.retrievedAt} locale={locale} />
                  </p>
                  {c.c.note ? <p className="mt-1 text-sm text-slate-700">{c.c.note}</p> : null}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {citations.length === 0 ? <p className="text-sm text-slate-700">{t("assessment.noCitations")}</p> : null}
      {a.limitations.length > 0 ? (
        <div>
          <h4 className="font-bold">{t("assessment.limitations")}</h4>
          <ul className="list-disc pl-6 text-slate-800">
            {a.limitations.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <details className="rounded-md border border-slate-300 bg-white p-3 text-sm">
        <summary className="cursor-pointer font-semibold">{t("assessment.validation")}</summary>
        <p className="mt-2 text-slate-700">{t("assessment.validationExplain")}</p>
        <ul className="mt-2 list-disc pl-6 text-slate-800">
          <li>{t("assessment.validIndependent", { supports: report.independentSupporting ?? 0, contradicts: report.independentContradicting ?? 0 })}</li>
          {report.outcomeChangedFrom ? <li>{t("assessment.downgradedFrom", { from: t(`outcome.${report.outcomeChangedFrom}`) })}</li> : null}
          {(report.dropped ?? []).map((d, i) => (
            <li key={i}>
              {t(`assessment.dropped.${d.reason}`)}: „{d.quote}”
            </li>
          ))}
        </ul>
        <p className="mt-2 text-slate-600">{t("assessment.model", { model: a.model })}</p>
      </details>
    </div>
  );
}

export function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
