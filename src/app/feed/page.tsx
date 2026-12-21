import Link from "next/link";
import { getDb } from "@/db/client";
import { FeedList } from "@/components/feed-list";
import { listFeed } from "@/server/claims";
import { pageContext } from "@/server/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Aktualności" };

export default async function FeedPage({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const { t, locale } = await pageContext();
  const before = Number((await searchParams).before) || undefined;
  const items = await listFeed(getDb(), { before, limit: 30 });
  const last = items.at(-1);
  return (
    <>
      <h1 className="text-2xl font-black">{t("feed.title")}</h1>
      <p className="text-sm text-slate-700">{t("feed.description")}</p>
      <FeedList items={items} t={t} locale={locale} />
      {items.length === 30 && last ? (
        <Link href={`/feed?before=${last.id}`} className="font-semibold">
          {t("feed.older")}
        </Link>
      ) : null}
    </>
  );
}
