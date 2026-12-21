import Link from "next/link";
import { OutcomeBadge, TimeText } from "@/components/badges";
import { Empty, Pill } from "@/components/ui";
import { formatUsd } from "@/i18n";
import { requirePageUser } from "@/server/page";
import { listResearch } from "@/server/research/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Moje badania", robots: { index: false } };

export default async function ResearchList() {
  const { t, locale, viewer } = await requirePageUser("/research");
  const items = await listResearch(viewer);
  return (
    <>
      <h1 className="text-2xl font-black">{t("research.listTitle")}</h1>
      <p className="text-sm text-slate-700">{t("research.listLead")}</p>
      {items.length === 0 ? (
        <Empty>
          {t("research.listEmpty")} <Link href="/ask">{t("nav.ask")}</Link>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((r) => (
            <li key={r.id} className="rounded-lg border border-slate-300 bg-white p-4">
              <Link href={`/research/${r.id}`} className="font-semibold text-slate-900">
                {r.claimText ?? r.inputText}
              </Link>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-700">
                <Pill>{t(`research.status.${r.status}`)}</Pill>
                {r.outcome ? <OutcomeBadge outcome={r.outcome} t={t} /> : null}
                {r.publishedSlug ? <Pill tone="blue">{t("research.published")}</Pill> : <Pill>{t("research.private")}</Pill>}
                {r.synthetic ? <Pill tone="violet">{t("synthetic.short")}</Pill> : null}
                <TimeText date={r.createdAt} locale={locale} withTime />
                <span>· {t("research.cost")}: {formatUsd(locale, Number(r.costUsd), 4)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
