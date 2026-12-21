import Link from "next/link";
import { AssessmentView, safeHost } from "@/components/assessment-view";
import { SyntheticNotice, TimeText } from "@/components/badges";
import { ClarificationForm, PublishForm, ResearchLive, RetryCancel } from "@/components/forms/research";
import { Alert, Card, Pill, Section } from "@/components/ui";
import { formatUsd } from "@/i18n";
import { orNotFound, requirePageUser } from "@/server/page";
import { publicationPreview } from "@/server/publication";
import { ACTIVE_STATUSES, getResearch, maxResearchCost, workerOnline } from "@/server/research/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Badanie", robots: { index: false } };

type Interp = { kind?: string; claim?: string; time_period?: string; other_claims_in_article?: string[]; explicit_assertion?: { present: boolean; speaker: string; quote: string } };

export default async function ResearchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ reused?: string }> }) {
  const { id } = await params;
  const { t, locale, viewer } = await requirePageUser(`/research/${id}`);
  const data = await orNotFound(getResearch(viewer, id));
  const r = data.research;
  const interp = (r.interpretation ?? null) as Interp | null;
  const active = (ACTIVE_STATUSES as readonly string[]).includes(r.status);
  const preview = r.status === "completed" && data.assessment && !data.publishedSlug ? await publicationPreview(viewer, id).catch(() => null) : null;
  let maxCost = "?";
  try {
    maxCost = formatUsd(locale, maxResearchCost());
  } catch {}
  const totalCost = data.calls.reduce((s, c) => s + Number(c.costUsd ?? 0), 0);
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-slate-700">
          <Link href="/research">{t("research.listTitle")}</Link> / {t("research.private")}
        </p>
        <h1 className="text-2xl font-black">{interp?.claim ?? r.inputText}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Pill>{t(`research.status.${r.status}`)}</Pill>
          <span className="text-slate-700">
            <TimeText date={r.createdAt} locale={locale} withTime />
          </span>
        </div>
        {(await searchParams).reused ? <Alert kind="info">{t("research.reusedOwn")}</Alert> : null}
        {r.synthetic ? <SyntheticNotice t={t} kind="provider" /> : null}
      </div>

      <Card>
        <h2 className="text-lg font-bold">{t("research.yourInput")}</h2>
        <p className="mt-1 whitespace-pre-wrap text-slate-800">{r.inputText}</p>
        <p className="mt-2 text-xs text-slate-600">{t("research.inputPrivate")}</p>
      </Card>

      {active ? (
        <Card>
          <h2 className="mb-2 text-lg font-bold">{t("research.progress")}</h2>
          <ResearchLive id={r.id} initialStatus={r.status} deadline={r.deadlineAt.toISOString()} workerOnline={await workerOnline()} />
        </Card>
      ) : null}

      {r.status === "needs_clarification" ? (
        <Card>
          <h2 className="mb-2 text-lg font-bold">{t("research.clarifyTitle")}</h2>
          <ClarificationForm id={r.id} question={(r.clarification as { question: string })?.question ?? ""} options={(r.clarification as { options: string[] })?.options ?? []} />
        </Card>
      ) : null}

      {r.status === "failed" || r.status === "interrupted" ? (
        <Card>
          <h2 className="mb-2 text-lg font-bold">{t(`research.status.${r.status}`)}</h2>
          <Alert kind="error">{t(`research.error.${(r.errorCode ?? "internal_error").split(":")[0]}`)}</Alert>
          <div className="mt-3">
            <RetryCancel id={r.id} status={r.status} maxCost={maxCost} />
          </div>
        </Card>
      ) : null}

      {r.status === "cancelled" ? <Alert kind="info">{t(r.errorCode === "clarification_expired" ? "research.clarificationExpired" : "research.cancelled")}</Alert> : null}

      {interp && r.status !== "needs_clarification" ? (
        <Section id="interpretation" title={t("research.interpretation")}>
          <Card>
            <dl className="grid gap-2 text-sm sm:grid-cols-[12rem_1fr]">
              <dt className="font-semibold">{t("research.investigatedClaim")}</dt>
              <dd>{interp.claim}</dd>
              <dt className="font-semibold">{t("research.claimKind")}</dt>
              <dd>{t(`research.kind.${interp.kind ?? "factual"}`)}</dd>
              {interp.time_period ? (
                <>
                  <dt className="font-semibold">{t("research.timePeriod")}</dt>
                  <dd>{interp.time_period}</dd>
                </>
              ) : null}
            </dl>
            {interp.other_claims_in_article?.length ? (
              <div className="mt-3 text-sm">
                <p className="font-semibold">{t("research.otherClaims")}</p>
                <ul className="list-disc pl-6">
                  {interp.other_claims_in_article.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>
        </Section>
      ) : null}

      {data.assessment ? (
        <Section id="result" title={t("research.result")} description={t("views.evidence.description")}>
          <Card>
            <AssessmentView a={data.assessment} citations={data.citations} t={t} locale={locale} linkSources={false} />
          </Card>
        </Section>
      ) : null}

      {data.documents.length > 0 ? (
        <Section id="sources" title={t("research.sourcesTitle", { count: data.documents.length })}>
          <ul className="flex flex-col gap-2 text-sm">
            {data.documents.map((d) => (
              <li key={d.id} className="rounded-md border border-slate-300 bg-white p-3">
                <span className="font-semibold">{d.title ?? safeHost(d.finalUrl)}</span> · {d.siteName ?? safeHost(d.finalUrl)}{" "}
                {d.fetchStatus === "ok" ? (
                  <Pill tone="green">{t("research.fetch.ok")}</Pill>
                ) : (
                  <Pill tone="amber">{t(`research.fetch.${d.fetchStatus}`)}</Pill>
                )}
                <div className="text-xs text-slate-600">{d.url}</div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {data.calls.length > 0 ? (
        <Section id="usage" title={t("research.usage")}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
              <caption className="sr-only">{t("research.usage")}</caption>
              <thead>
                <tr className="border-b border-slate-400">
                  <th scope="col" className="py-1">{t("research.usageCols.stage")}</th>
                  <th scope="col">{t("research.usageCols.status")}</th>
                  <th scope="col">{t("research.usageCols.tokens")}</th>
                  <th scope="col">{t("research.usageCols.searches")}</th>
                  <th scope="col">{t("research.usageCols.time")}</th>
                  <th scope="col">{t("research.usageCols.cost")}</th>
                </tr>
              </thead>
              <tbody>
                {data.calls.map((c, i) => (
                  <tr key={i} className="border-b border-slate-200">
                    <td className="py-1">{t(`research.stage.${c.stage === "interpret" ? "interpreting" : c.stage === "discover" ? "researching" : "assessing"}`)} #{c.attempt}</td>
                    <td>{t(`research.callStatus.${c.status}`)}</td>
                    <td>{c.inputTokens ?? "–"} / {c.outputTokens ?? "–"}</td>
                    <td>{c.toolCalls ?? "–"}</td>
                    <td>{c.latencyMs ? `${(c.latencyMs / 1000).toFixed(1)} s` : "–"}</td>
                    <td>
                      {c.costUsd ? formatUsd(locale, Number(c.costUsd), 4) : t("research.reserved", { amount: formatUsd(locale, Number(c.reservedUsd), 4) })}
                      {c.costBasis === "reserved_maximum_unknown_outcome" ? " *" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-slate-700">{t("research.totalCost", { amount: formatUsd(locale, totalCost, 4) })}</p>
          <p className="text-xs text-slate-600">{t("research.costNote")}</p>
        </Section>
      ) : null}

      {data.publishedSlug ? (
        <Alert kind="success">
          {t("research.publishedAt")} <Link href={`/claims/${data.publishedSlug}`}>{t("research.openPublic")}</Link>
        </Alert>
      ) : preview ? (
        <Section id="publish" title={preview.refreshOfClaimId ? t("publish.refreshTitle") : t("publish.title")} description={t("publish.lead")}>
          <Card>
            <h3 className="font-bold">{t("publish.previewTitle")}</h3>
            <ul className="mt-2 list-disc pl-6 text-sm text-slate-800">
              <li>{t("publish.willPublishClaim")}: „{preview.claim}”</li>
              <li>{t("publish.willPublishAssessment")}</li>
              <li>{t("publish.willPublishSources", { count: preview.citations.length })}</li>
              <li>{t("publish.willPublishHandle", { handle: viewer.handle })}</li>
            </ul>
            <p className="mt-2 text-sm text-slate-700">{t("publish.staysPrivate")}</p>
            <div className="mt-4">
              <PublishForm id={r.id} suggestedTopic={preview.suggestedTopic} explicitAssertion={preview.explicitAssertion} />
            </div>
          </Card>
        </Section>
      ) : null}
    </>
  );
}
