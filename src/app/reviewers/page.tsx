import Link from "next/link";
import { getDb } from "@/db/client";
import { TimeText } from "@/components/badges";
import { Empty, Pill, Section } from "@/components/ui";
import { pageContext } from "@/server/page";
import { publicRoster } from "@/server/roles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recenzenci" };

export default async function Reviewers() {
  const { t, locale } = await pageContext();
  const r = await publicRoster(getDb());
  return (
    <>
      <h1 className="text-2xl font-black">{t("reviewers.title")}</h1>
      <p className="text-sm text-slate-700">{t("reviewers.lead")}</p>
      <Section id="current" title={t("reviewers.current")}>
        {r.current.length === 0 ? <Empty>{t("reviewers.none")}</Empty> : (
          <ul className="flex flex-col gap-1">
            {r.current.map((u) => (
              <li key={u.handle} className="flex flex-wrap items-center gap-2"><Link href={`/u/${u.handle}`}>@{u.handle}</Link> <Pill tone="blue">{t(`role.${u.role}`)}</Pill> {u.twoFactor ? <Pill tone="green">{t("reviewers.twoFactor")}</Pill> : <Pill tone="amber">{t("reviewers.noTwoFactor")}</Pill>} {u.synthetic ? <Pill tone="violet">{t("synthetic.short")}</Pill> : null}</li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="history" title={t("reviewers.history")}>
        {r.history.length === 0 ? <Empty>{t("reviewers.noHistory")}</Empty> : (
          <ol className="list-decimal pl-6 text-sm">
            {r.history.map((h) => <li key={h.id}><TimeText date={h.createdAt} locale={locale} />: {h.handleSnapshot} — {t(`role.${h.roleFrom}`)} → {t(`role.${h.roleTo}`)}. {h.explanation}</li>)}
          </ol>
        )}
      </Section>
    </>
  );
}
