import { desc, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { moderationActions, providerCalls } from "@/db/schema";
import { TimeText } from "@/components/badges";
import { BudgetPeriodForm, InviteForm, RevokeInvitation, RoleForm, SuspendForm } from "@/components/forms/admin";
import { Alert, Card, Section } from "@/components/ui";
import { formatUsd } from "@/i18n";
import { POLICY } from "@/lib/policy";
import { budgetStatus } from "@/server/budget";
import { listFlags } from "@/server/moderation";
import { requirePageUser } from "@/server/page";
import { maxResearchCost, workerOnline } from "@/server/research/service";
import { pendingInvitations } from "@/server/roles";
import { isAdminRole } from "@/server/viewer";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Administracja", robots: { index: false } };

export default async function AdminPage() {
  const { t, locale, viewer } = await requirePageUser("/admin");
  if (!isAdminRole(viewer.role)) return <Alert>{t("errors.forbidden")}</Alert>;
  const db = getDb();
  const b = await budgetStatus(db);
  const invitations = await pendingInvitations(db);
  const flags = await listFlags(db, "all");
  const actions = await db.select().from(moderationActions).orderBy(desc(moderationActions.createdAt)).limit(50);
  const usage = await db.execute<{ stage: string; n: number; cost: string; avg_latency: number }>(sql`
    SELECT stage, count(*)::int AS n, coalesce(sum(cost_usd), 0) AS cost, coalesce(avg(latency_ms), 0)::int AS avg_latency
      FROM ${providerCalls} WHERE status <> 'started' GROUP BY stage ORDER BY stage`);
  let maxCost = 0;
  try { maxCost = maxResearchCost(); } catch {}
  return (
    <>
      <h1 className="text-2xl font-black">{t("admin.title")}</h1>
      {!viewer.twoFactorEnabled ? <Alert kind="warning">{t("errors.two_factor_required")}</Alert> : null}
      <Section id="budget" title={t("admin.budget")}>
        <Card>
          {b.periodId ? (
            <dl className="grid gap-1 text-sm sm:grid-cols-[16rem_1fr]">
              <dt className="font-semibold">{t("admin.period")}</dt><dd>{b.label} (→ <TimeText date={b.endsAt} locale={locale} />)</dd>
              <dt className="font-semibold">{t("admin.limit")}</dt><dd>{formatUsd(locale, b.limitUsd)}</dd>
              <dt className="font-semibold">{t("admin.cap")}</dt><dd>{formatUsd(locale, b.admissionCapUsd)}</dd>
              <dt className="font-semibold">{t("admin.committed")}</dt><dd>{formatUsd(locale, b.committedUsd, 4)}</dd>
              <dt className="font-semibold">{t("admin.reserved")}</dt><dd>{formatUsd(locale, b.reservedUsd, 4)}</dd>
              <dt className="font-semibold">{t("admin.available")}</dt><dd>{formatUsd(locale, b.availableUsd, 4)}</dd>
              <dt className="font-semibold">{t("admin.evaluation")}</dt><dd>{formatUsd(locale, b.evaluationUsd, 4)} / {formatUsd(locale, POLICY.budget.evaluationCapUsd)}</dd>
              <dt className="font-semibold">{t("admin.maxPerResearch")}</dt><dd>{formatUsd(locale, maxCost, 4)}</dd>
              <dt className="font-semibold">{t("admin.provider")}</dt><dd>{env.researchProvider === "fixture" ? t("synthetic.short") : `${env.openaiModel} · ${env.openaiApiKey ? t("admin.keyPresent") : t("admin.keyMissing")}`}</dd>
              <dt className="font-semibold">{t("admin.worker")}</dt><dd>{(await workerOnline()) ? t("admin.workerOnline") : t("admin.workerOffline")}</dd>
            </dl>
          ) : (
            <Alert kind="warning">{t("errors.budget_period_missing")}</Alert>
          )}
          <p className="mt-2 text-xs text-slate-600">{t("admin.budgetNote")}</p>
        </Card>
        {usage.rows.length ? (
          <table className="w-full text-left text-sm">
            <caption className="text-left font-semibold">{t("admin.usageByStage")}</caption>
            <thead><tr><th scope="col">{t("research.usageCols.stage")}</th><th scope="col">{t("admin.calls")}</th><th scope="col">{t("research.usageCols.cost")}</th><th scope="col">{t("research.usageCols.time")}</th></tr></thead>
            <tbody>{usage.rows.map((u) => <tr key={u.stage}><td>{u.stage}</td><td>{u.n}</td><td>{formatUsd(locale, Number(u.cost), 4)}</td><td>{(u.avg_latency / 1000).toFixed(1)} s</td></tr>)}</tbody>
          </table>
        ) : null}
        {viewer.role === "owner" && !b.periodId ? <Card><h3 className="mb-2 font-bold">{t("admin.newPeriod")}</h3><BudgetPeriodForm /></Card> : null}
      </Section>
      <Section id="invite" title={t("admin.reviewers")}>
        <Card><InviteForm /></Card>
        {invitations.length ? (
          <ul className="text-sm">{invitations.map((i) => <li key={i.inv.id}>@{i.handle} — {i.inv.explanation} <RevokeInvitation id={i.inv.id} /></li>)}</ul>
        ) : null}
        <Card><h3 className="mb-2 font-bold">{t("admin.changeRole")}</h3><RoleForm owner={viewer.role === "owner"} /></Card>
      </Section>
      <Section id="suspend" title={t("admin.suspensions")} description={t("admin.suspensionsLead")}>
        <Card><SuspendForm /></Card>
      </Section>
      <Section id="flags" title={t("admin.flags")}>
        <ul className="flex flex-col gap-1 text-sm">
          {flags.map((f) => <li key={f.id}>{t(`flag.kind.${f.kind}`)} · {t(`flag.status.${f.status}`)} · <TimeText date={f.createdAt} locale={locale} /> · <code className="text-xs">{f.id}</code></li>)}
        </ul>
      </Section>
      <Section id="actions" title={t("admin.actions")}>
        <ul className="flex flex-col gap-1 text-sm">
          {actions.map((a) => <li key={a.id}><TimeText date={a.createdAt} locale={locale} withTime /> · {a.action} · {a.targetKind} · {a.reason}</li>)}
        </ul>
      </Section>
    </>
  );
}
