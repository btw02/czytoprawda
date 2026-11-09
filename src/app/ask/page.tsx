import { getDb } from "@/db/client";
import { AskForm } from "@/components/forms/research";
import { Card } from "@/components/ui";
import { formatUsd } from "@/i18n";
import { budgetStatus } from "@/server/budget";
import { AppError } from "@/server/errors";
import { requirePageUser } from "@/server/page";
import { assertProviderConfigured, maxResearchCost, workerOnline } from "@/server/research/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Zapytaj", robots: { index: false } };

export default async function AskPage({ searchParams }: { searchParams: Promise<{ text?: string }> }) {
  const { t, locale, viewer } = await requirePageUser("/ask");
  let disabledReason: string | null = null;
  try {
    assertProviderConfigured();
    const b = await budgetStatus(getDb());
    if (!b.periodId) disabledReason = t("errors.budget_period_missing");
    else if (b.committedUsd + b.reservedUsd >= b.admissionCapUsd || b.committedUsd + b.reservedUsd + maxResearchCost() > b.admissionCapUsd) disabledReason = t("errors.budget_exhausted");
  } catch (e) {
    disabledReason = e instanceof AppError ? t(`errors.${e.code}`) : t("errors.internal_error");
  }
  if (viewer.suspendedUntil && viewer.suspendedUntil > new Date()) disabledReason = t("errors.account_suspended");
  const online = await workerOnline();
  let maxCost = "";
  try {
    maxCost = formatUsd(locale, maxResearchCost());
  } catch {
    maxCost = "?";
  }
  return (
    <>
      <h1 className="text-2xl font-black">{t("ask.title")}</h1>
      <p className="text-slate-700">{t("ask.lead")}</p>
      <Card>
        <AskForm initialText={(await searchParams).text ?? ""} disabledReason={disabledReason} />
      </Card>
      <ul className="list-disc pl-6 text-sm text-slate-700">
        <li>{t("ask.notePrivate")}</li>
        <li>{t("ask.noteArticle")}</li>
        <li>{t("ask.noteCost", { max: maxCost })}</li>
        {!online ? <li className="font-semibold text-amber-900">{t("research.workerOffline")}</li> : null}
      </ul>
    </>
  );
}
