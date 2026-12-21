import Link from "next/link";
import { getDb } from "@/db/client";
import { TimeText } from "@/components/badges";
import { Empty, Pill } from "@/components/ui";
import { listBookmarks } from "@/server/claims";
import { requirePageUser } from "@/server/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Zapisane", robots: { index: false } };

export default async function Bookmarks() {
  const { t, locale, viewer } = await requirePageUser("/bookmarks");
  const items = await listBookmarks(getDb(), viewer.id);
  return (
    <>
      <h1 className="text-2xl font-black">{t("bookmarks.title")}</h1>
      <p className="text-sm text-slate-700">{t("bookmarks.lead")}</p>
      {items.length === 0 ? (
        <Empty>{t("bookmarks.empty")}</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((b) => (
            <li key={b.slug} className="rounded-md border border-slate-300 bg-white p-3">
              <Link href={`/claims/${b.slug}`} className="font-semibold">{b.wording}</Link>
              <p className="text-sm text-slate-700">
                {t(`topic.${b.topic}`)} · {t("bookmarks.savedAt")} <TimeText date={b.savedAt} locale={locale} /> {b.synthetic ? <Pill tone="violet">{t("synthetic.short")}</Pill> : null}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
