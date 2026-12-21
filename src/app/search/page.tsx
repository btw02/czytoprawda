import Link from "next/link";
import { getDb } from "@/db/client";
import { DecisionBadge, OutcomeBadge } from "@/components/badges";
import { Empty, Pill } from "@/components/ui";
import { searchPublic } from "@/server/claims";
import { pageContext } from "@/server/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Szukaj" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { t, viewer } = await pageContext();
  const q = ((await searchParams).q ?? "").trim();
  const results = q ? await searchPublic(getDb(), q) : { claims: [], sources: [] };
  return (
    <>
      <h1 className="text-2xl font-black">{t("search.title")}</h1>
      <form action="/search" role="search" className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="q" className="sr-only">
          {t("search.label")}
        </label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder={t("search.placeholder")} className="min-h-11 flex-1 rounded-md border border-slate-400 px-3 text-base" />
        <button type="submit" className="min-h-11 rounded-md bg-blue-800 px-4 font-semibold text-white">
          {t("search.submit")}
        </button>
      </form>
      {q ? (
        <section aria-labelledby="claims-results" className="flex flex-col gap-3">
          <h2 id="claims-results" className="text-xl font-bold">
            {t("search.claims", { count: results.claims.length })}
          </h2>
          {results.claims.length === 0 ? (
            <Empty>
              {t("search.noClaims")}{" "}
              <Link href={viewer ? `/ask?text=${encodeURIComponent(q)}` : `/login?next=${encodeURIComponent(`/ask?text=${q}`)}`}>{t("search.askInstead")}</Link>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-3">
              {results.claims.map((c) => (
                <li key={c.slug} className="rounded-lg border border-slate-300 bg-white p-4">
                  <Link href={`/claims/${c.slug}`} className="text-lg font-semibold text-slate-900">
                    {c.wording}
                  </Link>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    {c.synthetic ? <Pill tone="violet">{t("synthetic.short")}</Pill> : null}
                    {c.outcome ? (
                      <>
                        <span className="text-slate-700">{t("views.evidence.short")}:</span> <OutcomeBadge outcome={c.outcome} t={t} />
                      </>
                    ) : null}
                    {c.decision_status ? (
                      <>
                        <span className="text-slate-700">{t("views.official.short")}:</span> <DecisionBadge status={c.decision_status} t={t} />
                        {c.decision_outcome && (c.decision_status === "confirmed" || c.decision_status === "disputed") ? <OutcomeBadge outcome={c.decision_outcome} t={t} /> : null}
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <Empty>{t("search.hint")}</Empty>
      )}
      {q && results.sources.length > 0 ? (
        <section aria-labelledby="source-results" className="flex flex-col gap-3">
          <h2 id="source-results" className="text-xl font-bold">
            {t("search.sources")}
          </h2>
          <ul className="flex flex-col gap-2">
            {results.sources.map((s) => (
              <li key={s.id}>
                <Link href={`/sources/${s.id}`}>{s.title ?? s.final_url}</Link> <span className="text-sm text-slate-600">{s.site_name ?? new URL(s.final_url).hostname}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
