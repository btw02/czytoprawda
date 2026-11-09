import Link from "next/link";
import { getDb } from "@/db/client";
import { DecisionBadge, TimeText } from "@/components/badges";
import { NoteDecision } from "@/components/forms/review";
import { Alert, Empty, Pill, Section } from "@/components/ui";
import { requirePageUser } from "@/server/page";
import { reviewQueue } from "@/server/queue";
import { isReviewerRole } from "@/server/viewer";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recenzja", robots: { index: false } };

export default async function ReviewPage() {
  const { t, locale, viewer } = await requirePageUser("/review");
  if (!isReviewerRole(viewer.role)) return <Alert>{t("errors.forbidden")}</Alert>;
  const q = await reviewQueue(getDb(), viewer.id);
  return (
    <>
      <h1 className="text-2xl font-black">{t("queue.title")}</h1>
      {!viewer.twoFactorEnabled ? (
        <Alert kind="warning">
          {t("errors.two_factor_required")} <Link href="/settings#security">{t("settings.twoFactor")}</Link>
        </Alert>
      ) : null}
      <p className="text-sm text-slate-700">{t("queue.lead")}</p>
      <Section id="q-claims" title={t("queue.claims", { count: q.claims.length })}>
        {q.claims.length === 0 ? <Empty>{t("queue.empty")}</Empty> : (
          <ul className="flex flex-col gap-2">
            {q.claims.map((c) => (
              <li key={c.claim_id} className="rounded-md border border-slate-300 bg-white p-3 text-sm">
                <Link href={`/claims/${c.slug}#official-title`} className="font-semibold">{c.wording}</Link>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {c.decision_status ? <DecisionBadge status={c.decision_status} t={t} /> : <Pill>{t("official.none")}</Pill>}
                  <span>{t("queue.reviews", { count: c.reviews })}</span>
                  {c.escalated ? <Pill tone="orange">{t("queue.escalated")}</Pill> : null}
                  {c.reviewed_by_me ? <Pill tone="blue">{t("queue.reviewedByMe")}</Pill> : null}
                  {c.conflicts.length ? <Pill tone="red">{t("queue.conflict", { reasons: c.conflicts.map((x) => t(`conflict.${x}`)).join(", ") })}</Pill> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="q-appeals" title={t("queue.appeals", { count: q.appeals.length })}>
        {q.appeals.length === 0 ? <Empty>{t("queue.empty")}</Empty> : (
          <ul className="flex flex-col gap-2 text-sm">
            {q.appeals.map((a) => (
              <li key={a.id} className="rounded-md border border-slate-300 bg-white p-3">
                <Link href={`/claims/${a.slug}#official-title`} className="font-semibold">{a.reason.slice(0, 160)}</Link>
                <div className="mt-1">{a.conflicts.length ? <Pill tone="red">{t("queue.conflict", { reasons: a.conflicts.map((x) => t(`conflict.${x}`)).join(", ") })}</Pill> : <Pill tone="green">{t("queue.canReview")}</Pill>}</div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="q-challenges" title={t("queue.challenges", { count: q.challenges.length })}>
        {q.challenges.length === 0 ? <Empty>{t("queue.empty")}</Empty> : (
          <ul className="flex flex-col gap-2 text-sm">
            {q.challenges.map((c) => (
              <li key={c.id} className="rounded-md border border-slate-300 bg-white p-3">
                <Pill tone={c.status === "escalated" ? "orange" : "blue"}>{t(`challenge.status.${c.status}`)}</Pill>{" "}
                <Link href={`/claims/${c.slug}#official-title`}>{c.explanation.slice(0, 160)}</Link>{" "}
                <span className="text-slate-700">{t("challenge.counts", { supportEligible: c.supportEligible, opposeEligible: c.opposeEligible, supportTotal: c.supportTotal, opposeTotal: c.opposeTotal })}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="q-evidence" title={t("queue.evidence", { count: q.evidence.length })}>
        {q.evidence.length === 0 ? <Empty>{t("queue.empty")}</Empty> : (
          <ul className="flex flex-col gap-2 text-sm">
            {q.evidence.map((e) => (
              <li key={e.id} className="rounded-md border border-slate-300 bg-white p-3">
                <Link href={`/claims/${e.slug}#evidence-title`}>„{e.quote.slice(0, 140)}”</Link> · {e.author ? `@${e.author}` : "–"} · {t(`evidence.status.${e.status}`)} · {t(`evidence.check.${e.sourceCheck}`)}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="q-assertions" title={t("queue.assertions", { count: q.assertions.length })}>
        {q.assertions.length === 0 ? <Empty>{t("queue.empty")}</Empty> : (
          <ul className="list-disc pl-6 text-sm">
            {q.assertions.map((a) => (
              <li key={a.id}><Link href={`/claims/${a.slug}#evidence-title`}>{a.speaker}</Link> ({t(`assertion.kinds.${a.speakerKind}`)})</li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="q-reports" title={t("queue.reports", { count: q.reports.length })}>
        {q.reports.length === 0 ? <Empty>{t("queue.empty")}</Empty> : (
          <ul className="flex flex-col gap-2 text-sm">
            {q.reports.map((r) => (
              <li key={r.id} className="rounded-md border border-slate-300 bg-white p-3">
                <p>{t(`report.targets.${r.targetKind}`)} · {t(`report.reasons.${r.reason}`)} · <TimeText date={r.createdAt} locale={locale} /></p>
                {r.details ? <p className="text-slate-700">{r.details}</p> : null}
                <p className="font-mono text-xs text-slate-600">{r.targetId}</p>
                <NoteDecision path={`/reports/${r.id}/handle`} field="action" options={[{ value: "hide", label: t("report.hide") }, { value: "dismiss", label: t("report.dismiss") }]} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="q-flags" title={t("queue.flags", { count: q.flags.length })} description={t("queue.flagsLead")}>
        {q.flags.length === 0 ? <Empty>{t("queue.empty")}</Empty> : (
          <ul className="flex flex-col gap-2 text-sm">
            {q.flags.map((f) => (
              <li key={f.id} className="rounded-md border border-slate-300 bg-white p-3">
                <p className="font-semibold">{t(`flag.kind.${f.kind}`)} · <TimeText date={f.createdAt} locale={locale} withTime /></p>
                <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-xs text-slate-700">{JSON.stringify(f.details, null, 1)}</pre>
                <NoteDecision path={`/flags/${f.id}/reviews`} field="finding" minNote={10} options={[{ value: "confirmed", label: t("flag.confirm") }, { value: "not_confirmed", label: t("flag.notConfirmed") }]} />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
