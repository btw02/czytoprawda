import Link from "next/link";
import { getDb } from "@/db/client";
import { FeedList } from "@/components/feed-list";
import { Card } from "@/components/ui";
import { listFeed } from "@/server/claims";
import { pageContext } from "@/server/page";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { t, locale, viewer } = await pageContext();
  const feed = await listFeed(getDb(), { limit: 8 });
  return (
    <>
      <section aria-labelledby="hero-title" className="flex flex-col gap-4 rounded-xl bg-blue-950 px-5 py-8 text-white sm:px-8">
        <h1 id="hero-title" className="text-3xl font-black sm:text-4xl">
          {t("home.title")}
        </h1>
        <p className="max-w-2xl text-lg text-blue-50">{t("home.lead")}</p>
        <form action="/search" role="search" className="flex max-w-2xl flex-col gap-2 sm:flex-row">
          <label htmlFor="home-q" className="sr-only">
            {t("search.label")}
          </label>
          <input id="home-q" name="q" type="search" placeholder={t("home.searchPlaceholder")} className="min-h-12 flex-1 rounded-md border-0 bg-white px-4 text-base text-slate-900 placeholder:text-slate-500" />
          <button type="submit" className="min-h-12 rounded-md bg-amber-400 px-5 font-bold text-slate-950">
            {t("search.submit")}
          </button>
        </form>
        <p>
          <Link href={viewer ? "/ask" : "/login?next=/ask"} className="font-semibold text-white underline">
            {t("home.askCta")}
          </Link>
        </p>
      </section>
      <section aria-labelledby="views-title" className="flex flex-col gap-3">
        <h2 id="views-title" className="text-xl font-bold">
          {t("home.viewsTitle")}
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          {(["evidence", "community", "official"] as const).map((k) => (
            <Card key={k}>
              <h3 className="font-bold">{t(`views.${k}.title`)}</h3>
              <p className="mt-1 text-sm text-slate-700">{t(`views.${k}.description`)}</p>
            </Card>
          ))}
        </div>
        <p className="text-sm text-slate-700">{t("home.noTruthPercentage")}</p>
      </section>
      <section aria-labelledby="latest-title" className="flex flex-col gap-3">
        <h2 id="latest-title" className="text-xl font-bold">
          {t("home.latest")}
        </h2>
        <FeedList items={feed} t={t} locale={locale} />
        <Link href="/feed" className="font-semibold">
          {t("home.moreFeed")}
        </Link>
      </section>
    </>
  );
}
