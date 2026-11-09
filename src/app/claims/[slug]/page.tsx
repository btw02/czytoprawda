import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { AssessmentView, safeHost } from "@/components/assessment-view";
import { DecisionBadge, OutcomeBadge, SyntheticNotice, TimeText } from "@/components/badges";
import {
  AssertionForm,
  BookmarkButton,
  ChallengeForm,
  ChallengeVote,
  CommentForm,
  DeleteCommentButton,
  EvidenceForm,
  OpinionPicker,
  RefreshButton,
  ReportButton,
} from "@/components/forms/claim";
import { ChallengeActions, NoteDecision, ReviewForm, SpeakerCorrectionForm, WordingForm } from "@/components/forms/review";
import { Alert, Card, Empty, Pill, Section } from "@/components/ui";
import { formatPercent, formatUsd, type Locale, type T } from "@/i18n";
import { POLICY } from "@/lib/policy";
import { getClaimPage } from "@/server/claims";
import { conflictReasons } from "@/server/governance";
import { pageContext } from "@/server/page";
import { maxResearchCost } from "@/server/research/service";
import { isReviewerRole, type Viewer } from "@/server/viewer";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = await getClaimPage((await params).slug, null);
  if (!page) return { title: "—" };
  return { title: page.current.wording.slice(0, 80), robots: page.claim.synthetic ? { index: false } : undefined };
}

type Page = NonNullable<Awaited<ReturnType<typeof getClaimPage>>>;

export default async function ClaimPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { t, locale, viewer } = await pageContext();
  const page = await getClaimPage(slug, viewer);
  if (!page) notFound();
  const reviewer = viewer && isReviewerRole(viewer.role) ? viewer : null;
  const decision = page.decision;
  const canRefresh = viewer && (page.claim.publisherId === viewer.id || reviewer);
  let maxCost = "?";
  try {
    maxCost = formatUsd(locale, maxResearchCost());
  } catch {}
  const conflicts = reviewer ? await conflictReasons(getDb(), reviewer.id, page.claim.id) : [];

  return (
    <article className="flex flex-col gap-8" aria-labelledby="claim-title">
      <header className="flex flex-col gap-3">
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
          <span>{t(`topic.${page.claim.topic}`)}</span>
          <span aria-hidden="true">·</span>
          <span>{t("claim.version", { n: page.current.versionNo })}</span>
          <span aria-hidden="true">·</span>
          <span>
            {t("claim.publishedBy")} {page.publisherHandle ? <Link href={`/u/${page.publisherHandle}`}>@{page.publisherHandle}</Link> : t("claim.deletedAccount")}{" "}
            <TimeText date={page.claim.createdAt} locale={locale} />
          </span>
          {page.claim.status === "hidden" ? <Pill tone="red">{t("claim.hidden")}</Pill> : null}
        </p>
        <h1 id="claim-title" className="text-2xl font-black leading-tight sm:text-3xl">
          {page.current.wording}
        </h1>
        {page.current.timePeriod ? <p className="text-sm text-slate-700">{t("claim.timePeriod", { period: page.current.timePeriod })}</p> : null}
        {page.current.contextNote ? <p className="text-sm text-slate-800">{page.current.contextNote}</p> : null}
        {page.claim.synthetic ? <SyntheticNotice t={t} /> : null}
        <dl className="grid gap-2 rounded-lg border border-slate-300 bg-white p-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="font-semibold">{t("views.evidence.short")}</dt>
            <dd className="mt-1">{page.currentAssessment ? <OutcomeBadge outcome={page.currentAssessment.outcome} t={t} /> : t("claim.noAssessment")}</dd>
          </div>
          <div>
            <dt className="font-semibold">{t("views.community.short")}</dt>
            <dd className="mt-1">{t("community.participants", { count: page.distribution.participants })}</dd>
          </div>
          <div>
            <dt className="font-semibold">{t("views.official.short")}</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {decision ? <DecisionBadge status={decision.status} t={t} /> : <span>{t("official.none")}</span>}
              {decision?.outcome && decision.status !== "split" ? <OutcomeBadge outcome={decision.outcome} t={t} /> : null}
            </dd>
          </div>
        </dl>
        <p className="text-xs text-slate-600">{t("claim.separateViews")}</p>
        <div className="flex flex-wrap items-start gap-3">
          {viewer ? <BookmarkButton slug={slug} on={Boolean(page.viewerState?.bookmarked)} /> : null}
          {viewer ? <ReportButton targetKind="claim" targetId={page.claim.id} /> : null}
        </div>
        <nav aria-label={t("claim.sections")} className="flex flex-wrap gap-3 text-sm font-semibold">
          <a href="#evidence-title">{t("views.evidence.title")}</a>
          <a href="#community-title">{t("views.community.title")}</a>
          <a href="#official-title">{t("views.official.title")}</a>
          <a href="#discussion-title">{t("comments.title")}</a>
          <a href="#history-title">{t("claim.history")}</a>
        </nav>
      </header>

      <EvidenceSection page={page} t={t} locale={locale} viewer={viewer} slug={slug} canRefresh={Boolean(canRefresh)} maxCost={maxCost} reviewer={reviewer} />
      <CommunitySection page={page} t={t} viewer={viewer} slug={slug} locale={locale} />
      <OfficialSection page={page} t={t} locale={locale} viewer={viewer} reviewer={reviewer} slug={slug} conflicts={conflicts} />
      <DiscussionSection page={page} t={t} locale={locale} viewer={viewer} slug={slug} />
      <HistorySection page={page} t={t} locale={locale} reviewer={reviewer} slug={slug} />
    </article>
  );
}

function EvidenceSection({ page, t, locale, viewer, slug, canRefresh, maxCost, reviewer }: { page: Page; t: T; locale: Locale; viewer: Viewer | null; slug: string; canRefresh: boolean; maxCost: string; reviewer: Viewer | null }) {
  const older = page.assessments.filter((a) => a !== page.currentAssessment);
  return (
    <Section id="evidence" title={t("views.evidence.title")} description={t("views.evidence.description")}>
      <Card>
        {page.currentAssessment ? (
          <>
            {page.currentAssessment.versionNo && page.currentAssessment.versionNo > 1 ? <p className="mb-2 text-sm text-slate-700">{t("assessment.versionN", { n: page.currentAssessment.versionNo })}</p> : null}
            <AssessmentView a={page.currentAssessment} citations={page.currentAssessment.citations} t={t} locale={locale} />
          </>
        ) : (
          <Empty>{t("claim.noAssessmentForVersion")}</Empty>
        )}
        {canRefresh ? (
          <div className="mt-4">
            <RefreshButton slug={slug} maxCost={maxCost} />
          </div>
        ) : null}
      </Card>
      {older.length > 0 ? (
        <details className="rounded-md border border-slate-300 bg-white p-3">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">{t("assessment.older", { count: older.length })}</summary>
          <div className="mt-3 flex flex-col gap-6">
            {older.map((a) => (
              <div key={a.id}>
                <p className="mb-2 text-sm font-semibold">
                  {t("claim.version", { n: a.claimVersionNo })} · {t("assessment.versionN", { n: a.versionNo ?? 1 })}
                </p>
                <AssessmentView a={a} citations={a.citations} t={t} locale={locale} />
              </div>
            ))}
          </div>
        </details>
      ) : null}

      <h3 className="text-lg font-bold">{t("evidence.title")}</h3>
      <p className="text-sm text-slate-700">
        {t("evidence.independentCounts", { supports: page.evidenceCounts.supports, contradicts: page.evidenceCounts.contradicts, context: page.evidenceCounts.context })}
      </p>
      {page.evidence.filter((e) => !e.hidden).length === 0 ? (
        <Empty>{t("evidence.empty")}</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {page.evidence
            .filter((e) => !e.hidden)
            .map((e) => (
              <li key={e.id} className="rounded-md border border-slate-300 bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={e.status === "accepted" ? "green" : e.status === "rejected" ? "red" : e.status === "duplicate" ? "amber" : "slate"}>{t(`evidence.status.${e.status}`)}</Pill>
                  <span className="font-semibold">{t(`assessment.stance.${e.stance}`)}</span>
                  <span className="text-slate-600">{t(`evidence.check.${e.sourceCheck}`)}</span>
                  {e.synthetic ? <Pill tone="violet">{t("synthetic.short")}</Pill> : null}
                </div>
                <blockquote className="quote mt-2">„{e.quote}”</blockquote>
                <p className="mt-1">{e.explanation}</p>
                <p className="mt-1 text-slate-700">
                  <a href={e.url} rel="noopener noreferrer nofollow ugc" target="_blank">
                    {safeHost(e.url)}
                  </a>{" "}
                  · {e.author ? <Link href={`/u/${e.author}`}>@{e.author}</Link> : t("claim.deletedAccount")} · <TimeText date={e.createdAt} locale={locale} />
                </p>
                {e.decisionNote ? <p className="mt-1 text-slate-700">{t("evidence.reviewerNote")}: {e.decisionNote}</p> : null}
                {reviewer && (e.status === "pending" || e.status === "duplicate") ? (
                  <div className="mt-2">
                    <NoteDecision path={`/evidence/${e.id}/decision`} field="decision" options={[{ value: "accepted", label: t("evidence.accept") }, { value: "rejected", label: t("evidence.reject") }]} />
                  </div>
                ) : null}
                {viewer && e.userId !== viewer.id ? <ReportButton targetKind="evidence" targetId={e.id} /> : null}
              </li>
            ))}
        </ul>
      )}
      {viewer ? <EvidenceForm slug={slug} /> : <SignInPrompt t={t} next={`/claims/${slug}`} />}

      <h3 className="text-lg font-bold">{t("assertion.title")}</h3>
      <p className="text-sm text-slate-700">{t("assertion.lead")}</p>
      {page.assertions.length === 0 ? (
        <Empty>{t("assertion.empty")}</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {page.assertions.map((a) => (
            <li key={a.id} className="rounded-md border border-slate-300 bg-white p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                {a.speaker.kind === "account" ? <span className="font-semibold">{a.speaker.name}</span> : <Link href={`/speakers/${a.speaker.slug}`} className="font-semibold">{a.speaker.name}</Link>}
                <span>{t(`assertion.kinds.${a.speaker.kind === "account" ? "self" : a.speaker.kind}`)}</span>
                <span>· {t(a.polarity === "affirms" ? "assertion.affirms" : "assertion.denies")}</span>
                <Pill tone={a.status === "verified" ? "green" : a.status === "rejected" ? "red" : "slate"}>{t(`assertion.status.${a.status}`)}</Pill>
                {a.claimVersionId !== page.current.id ? <Pill>{t("assertion.olderVersion")}</Pill> : null}
                {a.correctedAt ? <Pill tone="blue">{t("assertion.corrected")}</Pill> : null}
              </div>
              {a.sources.map((s) => (
                <p key={s.id} className="mt-1">
                  „{s.quote}”{" "}
                  {/^https?:/.test(s.sourceUrl) ? (
                    <a href={s.sourceUrl} rel="noopener noreferrer nofollow ugc" target="_blank">
                      {safeHost(s.sourceUrl)}
                    </a>
                  ) : null}
                  {s.assertedOn ? ` · ${s.assertedOn}` : ""}
                </p>
              ))}
              {a.correctionNote ? <p className="mt-1 text-slate-700">{t("assertion.correctionNote")}: {a.correctionNote}</p> : null}
              {reviewer && a.status === "pending" ? (
                <div className="mt-2">
                  <NoteDecision path={`/assertions/${a.id}/verification`} field="verdict" minNote={0} options={[{ value: "verified", label: t("assertion.verify") }, { value: "rejected", label: t("assertion.reject") }]} />
                </div>
              ) : null}
              {reviewer && a.status === "verified" && !a.correctedAt ? <SpeakerCorrectionForm id={a.id} /> : null}
            </li>
          ))}
        </ul>
      )}
      {viewer ? <AssertionForm slug={slug} /> : null}
    </Section>
  );
}

function CommunitySection({ page, t, viewer, slug, locale }: { page: Page; t: T; viewer: Viewer | null; slug: string; locale: Locale }) {
  const d = page.distribution;
  const stances = ["supported", "contradicted", "misleading", "insufficient", "unsure"] as const;
  return (
    <Section id="community" title={t("views.community.title")} description={t("views.community.description")}>
      <Card>
        <p className="font-semibold">{t("community.participants", { count: d.participants })}</p>
        <p className="text-sm text-slate-700">{t("community.accountsNotPeople")}</p>
        {d.participants === 0 ? (
          <Empty>{t("community.empty")}</Empty>
        ) : (
          <>
            {d.participants < 10 ? <Alert kind="warning">{t("community.fewParticipants")}</Alert> : null}
            <table className="mt-3 w-full border-collapse text-sm">
              <caption className="sr-only">{t("community.distribution")}</caption>
              <thead>
                <tr className="border-b border-slate-400 text-left">
                  <th scope="col" className="py-1">{t("community.stance")}</th>
                  <th scope="col" className="pr-2">{t("community.count")}</th>
                  <th scope="col" className="w-2/5">{t("community.share")}</th>
                  <th scope="col" className="pl-4">{t("community.interval")}</th>
                </tr>
              </thead>
              <tbody>
                {stances.map((s) => (
                  <tr key={s} className="border-b border-slate-200">
                    <th scope="row" className="py-2 text-left font-normal">{t(`opinion.${s}`)}</th>
                    <td>{d.counts[s]}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="h-3 flex-1 rounded bg-slate-200" aria-hidden="true">
                          <div className="h-3 rounded bg-blue-800" style={{ width: `${Math.round(d.shares[s].share * 100)}%` }} />
                        </div>
                        <span className="w-12 text-right tabular-nums">{formatPercent(locale, d.shares[s].share)}</span>
                      </div>
                    </td>
                    <td className="pl-4 whitespace-nowrap text-slate-700 tabular-nums">
                      {formatPercent(locale, d.shares[s].low)}–{formatPercent(locale, d.shares[s].high)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-600">{t("community.intervalNote")}</p>
            <h3 className="mt-4 font-bold">{t("community.breakdown")}</h3>
            <ul className="list-disc pl-6 text-sm">
              <li>{t("community.established", { count: d.breakdown.established, days: POLICY.eligibility.minAccountAgeDays })}</li>
              <li>{t("community.newAccounts", { count: d.breakdown.newAccounts })}</li>
              <li>{t("community.eligibleContributors", { count: d.breakdown.eligibleContributors })}</li>
              <li>{t("community.identityVerified", { count: d.breakdown.identityVerified })}</li>
            </ul>
          </>
        )}
        <p className="mt-3 text-sm text-slate-700">{t("community.notGrades")}</p>
        <div className="mt-4">{viewer ? <OpinionPicker slug={slug} current={page.viewerState?.opinion ?? null} /> : <SignInPrompt t={t} next={`/claims/${slug}`} />}</div>
      </Card>
    </Section>
  );
}

function SourcesList({ list, t }: { list: { url: string; quote?: string; note?: string }[]; t: T }) {
  if (list.length === 0) return <span className="text-slate-600">{t("official.noneListed")}</span>;
  return (
    <ul className="list-disc pl-6">
      {list.map((s, i) => (
        <li key={i}>
          <a href={s.url.startsWith("http") ? s.url : undefined} rel="noopener noreferrer nofollow" target="_blank">
            {safeHost(s.url)}
          </a>
          {s.quote ? ` — „${s.quote}”` : ""}
          {s.note ? ` (${s.note})` : ""}
        </li>
      ))}
    </ul>
  );
}

function OfficialSection({ page, t, locale, viewer, reviewer, slug, conflicts }: { page: Page; t: T; locale: Locale; viewer: Viewer | null; reviewer: Viewer | null; slug: string; conflicts: string[] }) {
  const decision = page.decision;
  const decisionReviews = page.history.reviews.filter((r) => decision && r.decisionId === decision.id);
  const originAppealReviews = decision?.originAppealId ? page.history.reviews.filter((r) => r.appealId === decision.originAppealId) : [];
  const open = decision ? ["pending", "single_review", "split"].includes(decision.status) : true;
  const alreadyReviewed = reviewer ? decisionReviews.some((r) => r.reviewerId === reviewer.id) : false;
  const openAppeals = page.history.appeals.filter((a) => a.status === "open");
  return (
    <Section id="official" title={t("views.official.title")} description={t("views.official.description")}>
      <Card>
        {decision ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <DecisionBadge status={decision.status} t={t} />
              {decision.outcome && decision.status !== "split" ? <OutcomeBadge outcome={decision.outcome} t={t} /> : null}
            </div>
            <p className="text-sm text-slate-800">{t(`official.explain.${decision.status}`, { needed: POLICY.review.agreeingReviewersRequired })}</p>
          </div>
        ) : (
          <Empty>{t("official.noReviews")}</Empty>
        )}
        {[...decisionReviews, ...originAppealReviews].length > 0 ? (
          <ul className="mt-4 flex flex-col gap-3">
            {[...originAppealReviews, ...decisionReviews].map((r) => (
              <li key={r.id} className="rounded-md border border-slate-300 bg-slate-50 p-3 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <strong>{r.reviewerLabel}</strong> · <TimeText date={r.createdAt} locale={locale} /> <OutcomeBadge outcome={r.outcome} t={t} />
                  {r.appealVerdict ? <Pill tone="blue">{t(`review.verdicts.${r.appealVerdict}`)}</Pill> : null}
                </p>
                <dl className="mt-2 grid gap-1 sm:grid-cols-[10rem_1fr]">
                  <dt className="font-semibold">{t("review.claimStatement")}</dt>
                  <dd>{r.claimStatement}</dd>
                  <dt className="font-semibold">{t("review.evidence")}</dt>
                  <dd><SourcesList list={r.evidence} t={t} /></dd>
                  <dt className="font-semibold">{t("review.contrary")}</dt>
                  <dd><SourcesList list={r.contraryEvidence} t={t} /></dd>
                  <dt className="font-semibold">{t("review.reasoning")}</dt>
                  <dd className="whitespace-pre-wrap">{r.reasoning}</dd>
                </dl>
              </li>
            ))}
          </ul>
        ) : null}
        {reviewer && open && !alreadyReviewed ? (
          <details className="mt-4 rounded-md border border-blue-300 bg-blue-50 p-3">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">{t("review.open")}</summary>
            {conflicts.length ? <Alert>{t("review.conflicted", { reasons: conflicts.map((c) => t(`conflict.${c}`)).join(", ") })}</Alert> : !reviewer.twoFactorEnabled ? <Alert>{t("errors.two_factor_required")}</Alert> : null}
            <div className="mt-3">
              <ReviewForm slug={slug} wording={page.current.wording} />
            </div>
          </details>
        ) : null}
      </Card>

      <h3 className="text-lg font-bold">{t("appeal.title")}</h3>
      {page.history.appeals.length === 0 ? (
        <Empty>{t("appeal.none")}</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {page.history.appeals.map((a) => {
            const reviews = page.history.reviews.filter((r) => r.appealId === a.id);
            const appealed = page.history.decisions.find((d) => d.id === a.decisionId);
            return (
              <li key={a.id} className="rounded-md border border-slate-300 bg-white p-3 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <Pill tone={a.status === "open" ? "orange" : a.status === "upheld" ? "green" : "red"}>{t(`appeal.status.${a.status}`)}</Pill>
                  <span>{t(`appeal.origin.${a.origin}`)}</span> · <TimeText date={a.createdAt} locale={locale} />
                </p>
                <p className="mt-1">{a.reason}</p>
                <p className="mt-1 text-slate-700">{t("appeal.reviews", { count: reviews.length, needed: POLICY.review.agreeingReviewersRequired })}</p>
                {a.status === "open" ? <p className="mt-1 text-slate-700">{t("appeal.pausedNote")}</p> : null}
                {reviews.length > 0 && a.status === "open" ? (
                  <ul className="mt-2 list-disc pl-6">
                    {reviews.map((r) => (
                      <li key={r.id}>
                        {r.reviewerLabel}: {t(`review.verdicts.${r.appealVerdict}`)} ({t(`outcome.${r.outcome}`)}) — {r.reasoning}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {a.resolutionNote ? <p className="mt-2 whitespace-pre-wrap text-slate-800">{a.resolutionNote}</p> : null}
                {reviewer && a.status === "open" && !reviews.some((r) => r.reviewerId === reviewer.id) ? (
                  <details className="mt-3 rounded-md border border-blue-300 bg-blue-50 p-3">
                    <summary className="min-h-11 cursor-pointer content-center font-semibold">{t("review.openAppeal")}</summary>
                    <div className="mt-3">
                      <ReviewForm slug={slug} wording={page.current.wording} appealId={a.id} originalOutcome={appealed?.outcome ?? null} />
                    </div>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <h3 className="text-lg font-bold">{t("challenge.title")}</h3>
      <p className="text-sm text-slate-700">{t("challenge.rule", { supporters: POLICY.challenge.minEligibleSupporters, share: Math.round(POLICY.challenge.minSupportShare * 100) })}</p>
      {page.challenges.length === 0 ? (
        <Empty>{t("challenge.none")}</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {page.challenges.map((c) => (
            <li key={c.id} className="rounded-md border border-slate-300 bg-white p-3 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <Pill tone={c.status === "open" ? "blue" : c.status === "escalated" ? "orange" : c.status === "rejected" ? "red" : "green"}>{t(`challenge.status.${c.status}`)}</Pill>
                {c.author ? <Link href={`/u/${c.author}`}>@{c.author}</Link> : t("claim.deletedAccount")} · <TimeText date={c.createdAt} locale={locale} />
              </p>
              <p className="mt-2 whitespace-pre-wrap">{c.explanation}</p>
              <div className="mt-2"><SourcesList list={c.evidence} t={t} /></div>
              <p className="mt-2 text-slate-700">
                {t("challenge.counts", { supportEligible: c.supportEligible, opposeEligible: c.opposeEligible, supportTotal: c.supportTotal, opposeTotal: c.opposeTotal })}
              </p>
              {c.closedNote ? <p className="mt-1 text-slate-700">{t("challenge.closedNote")}: {c.closedNote.startsWith("appeal_") || c.closedNote === "decision_confirmed" ? t(`challenge.closed.${c.closedNote}`) : c.closedNote}</p> : null}
              {viewer && c.status === "open" ? <div className="mt-2"><ChallengeVote id={c.id} mine={page.viewerState?.challengeVotes[c.id]} /></div> : null}
              {reviewer && (c.status === "open" || c.status === "escalated") && !openAppeals.some((a) => a.challengeId === c.id) ? (
                <div className="mt-2"><ChallengeActions id={c.id} canAppeal={c.status === "open" && decision?.status === "confirmed" && c.decisionId === decision.id} /></div>
              ) : null}
              {viewer && c.createdBy !== viewer.id ? <ReportButton targetKind="challenge" targetId={c.id} /> : null}
            </li>
          ))}
        </ul>
      )}
      {viewer ? (openAppeals.length === 0 ? <ChallengeForm slug={slug} hasDecision={Boolean(decision)} /> : <Alert kind="info">{t("challenge.appealOpen")}</Alert>) : <SignInPrompt t={t} next={`/claims/${slug}`} />}
    </Section>
  );
}

function DiscussionSection({ page, t, locale, viewer, slug }: { page: Page; t: T; locale: Locale; viewer: Viewer | null; slug: string }) {
  const roots = page.comments.filter((c) => !c.parentId);
  const replies = (id: string) => page.comments.filter((c) => c.parentId === id);
  const render = (c: Page["comments"][number], depth: number) => (
    <li key={c.id} className={`rounded-md border border-slate-300 bg-white p-3 text-sm ${depth ? "ml-4 sm:ml-8" : ""}`}>
      <p className="flex flex-wrap items-center gap-2 text-slate-700">
        {c.author ? <Link href={`/u/${c.author}`} className="font-semibold">@{c.author}</Link> : <span>{t("claim.deletedAccount")}</span>}
        <TimeText date={c.createdAt} locale={locale} withTime />
        {c.synthetic ? <Pill tone="violet">{t("synthetic.short")}</Pill> : null}
        {c.claimVersionId !== page.current.id ? <Pill>{t("comments.olderVersion")}</Pill> : null}
      </p>
      {c.status === "hidden" ? (
        <p className="mt-1 italic text-slate-700">{t("comments.hidden")}</p>
      ) : c.status === "deleted" ? (
        <p className="mt-1 italic text-slate-700">{t("comments.deleted")}</p>
      ) : c.blockedAuthor ? (
        <details className="mt-1">
          <summary className="cursor-pointer italic text-slate-700">{t("comments.blockedAuthor")}</summary>
          <p className="mt-1 whitespace-pre-wrap">{c.body}</p>
        </details>
      ) : (
        <>
          <p className="mt-1 whitespace-pre-wrap">{c.body}</p>
          {c.sourceUrls.length > 0 ? (
            <p className="mt-1 text-xs text-slate-700">
              {t("comments.sources")}:{" "}
              {c.sourceUrls.map((u) => (
                <a key={u} href={u} rel="noopener noreferrer nofollow ugc" target="_blank" className="mr-2">
                  {safeHost(u)}
                </a>
              ))}
            </p>
          ) : null}
        </>
      )}
      {viewer && c.status === "visible" ? (
        <div className="mt-2 flex flex-wrap items-start gap-3">
          {c.authorId === viewer.id ? <DeleteCommentButton id={c.id} /> : <ReportButton targetKind="comment" targetId={c.id} />}
          {depth === 0 ? (
            <details className="w-full">
              <summary className="min-h-11 cursor-pointer content-center text-sm underline">{t("comments.reply")}</summary>
              <CommentForm slug={slug} parentId={c.id} />
            </details>
          ) : null}
        </div>
      ) : null}
      {depth === 0 && replies(c.id).length > 0 ? <ul className="mt-2 flex flex-col gap-2">{replies(c.id).map((r) => render(r, 1))}</ul> : null}
    </li>
  );
  return (
    <Section id="discussion" title={t("comments.title")} description={t("comments.lead")}>
      {roots.length === 0 ? <Empty>{t("comments.empty")}</Empty> : <ul className="flex flex-col gap-3">{roots.map((c) => render(c, 0))}</ul>}
      {viewer ? <CommentForm slug={slug} /> : <SignInPrompt t={t} next={`/claims/${slug}`} />}
    </Section>
  );
}

function HistorySection({ page, t, locale, reviewer, slug }: { page: Page; t: T; locale: Locale; reviewer: Viewer | null; slug: string }) {
  return (
    <Section id="history" title={t("claim.history")}>
      {reviewer ? (
        <details className="rounded-md border border-blue-300 bg-blue-50 p-3">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">{t("version.open")}</summary>
          <p className="mt-2 text-sm text-slate-700">{t("version.explain")}</p>
          <div className="mt-3">
            <WordingForm slug={slug} wording={page.current.wording} />
          </div>
        </details>
      ) : null}
      <h3 className="font-bold">{t("claim.versions")}</h3>
      <ol className="flex flex-col gap-2 text-sm">
        {page.versions.map((v) => (
          <li key={v.id} className="rounded-md border border-slate-300 bg-white p-3">
            <p className="font-semibold">
              {t("claim.version", { n: v.versionNo })} · <TimeText date={v.createdAt} locale={locale} />
            </p>
            <p>{v.wording}</p>
            {v.changeReason ? <p className="text-slate-700">{t("claim.changeReason")}: {v.changeReason}</p> : null}
          </li>
        ))}
      </ol>
      <h3 className="font-bold">{t("claim.corrections")}</h3>
      {page.corrections.length === 0 ? (
        <Empty>{t("claim.noCorrections")}</Empty>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {page.corrections.map((c) => (
            <li key={c.id} className="rounded-md border border-slate-300 bg-white p-3">
              <p className="font-semibold">
                {t(`correction.kind.${c.kind}`)} · <TimeText date={c.createdAt} locale={locale} /> · {c.author ? `@${c.author}` : t("claim.deletedAccount")}
              </p>
              <p className="whitespace-pre-wrap">{c.explanation}</p>
            </li>
          ))}
        </ul>
      )}
      <h3 className="font-bold">{t("official.decisionHistory")}</h3>
      {page.history.events.length === 0 ? (
        <Empty>{t("official.noEvents")}</Empty>
      ) : (
        <ol className="list-decimal pl-6 text-sm">
          {page.history.events.map((e) => (
            <li key={e.id}>
              <TimeText date={e.createdAt} locale={locale} withTime /> — {t(`official.event.${e.event}`)}
              {e.fromStatus && e.toStatus && e.fromStatus !== e.toStatus ? ` (${t(`decision.${e.fromStatus}`)} → ${t(`decision.${e.toStatus}`)})` : ""}
              {e.note ? `: ${e.note}` : ""}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function SignInPrompt({ t, next }: { t: T; next: string }) {
  return (
    <p className="text-sm">
      <Link href={`/login?next=${encodeURIComponent(next)}`}>{t("nav.signIn")}</Link> {t("claim.signInToParticipate")}
    </p>
  );
}

