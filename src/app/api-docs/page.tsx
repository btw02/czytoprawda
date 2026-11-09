import { ROUTES } from "@/server/api/routes";
import { Pill } from "@/components/ui";
import { pageContext } from "@/server/page";

export const metadata = { title: "API" };

export default async function ApiDocs() {
  const { t } = await pageContext();
  const tags = [...new Set(ROUTES.map((r) => r.tag))];
  return (
    <>
      <h1 className="text-2xl font-black">{t("apiDocs.title")}</h1>
      <p className="text-sm text-slate-700">
        {t("apiDocs.lead")} <a href="/api/v1/openapi.json">/api/v1/openapi.json</a>
      </p>
      {tags.map((tag) => (
        <section key={tag} aria-labelledby={`tag-${tag}`} className="flex flex-col gap-2">
          <h2 id={`tag-${tag}`} className="text-xl font-bold">{tag}</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {ROUTES.filter((r) => r.tag === tag).map((r) => (
              <li key={`${r.method} ${r.path}`} className="flex flex-wrap items-center gap-2">
                <code className="rounded bg-slate-200 px-1 font-mono">{r.method}</code>
                <code className="font-mono">/api/v1{r.path}</code>
                <Pill>{t(`apiDocs.access.${r.access}`)}</Pill>
                <span className="text-slate-700">{r.summary}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
