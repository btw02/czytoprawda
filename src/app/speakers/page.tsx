import Link from "next/link";
import { getDb } from "@/db/client";
import { Empty, Pill } from "@/components/ui";
import { pageContext } from "@/server/page";
import { listSpeakers } from "@/server/profiles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Osoby i wydawcy" };

export default async function Speakers() {
  const { t } = await pageContext();
  const list = await listSpeakers(getDb());
  return (
    <>
      <h1 className="text-2xl font-black">{t("speaker.listTitle")}</h1>
      <p className="text-sm text-slate-700">{t("speaker.listLead")}</p>
      {list.length === 0 ? (
        <Empty>{t("speaker.empty")}</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((s) => (
            <li key={s.slug} className="flex flex-wrap items-center gap-2">
              <Link href={`/speakers/${s.slug}`} className="font-semibold">{s.name}</Link>
              <span className="text-sm text-slate-700">{t(`assertion.kinds.${s.kind}`)} · {t("speaker.verifiedAssertions", { count: s.assertions })}</span>
              {s.synthetic ? <Pill tone="violet">{t("synthetic.short")}</Pill> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
