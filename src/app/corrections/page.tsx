import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { claims, corrections } from "@/db/schema";
import { TimeText } from "@/components/badges";
import { CorrectionsPolicyEn, CorrectionsPolicyPl } from "@/content/policies";
import { Prose } from "@/components/prose";
import { Empty } from "@/components/ui";
import { pageContext } from "@/server/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Polityka korekt" };

export default async function Corrections() {
  const { t, locale } = await pageContext();
  const log = await getDb()
    .select({ c: corrections, slug: claims.slug })
    .from(corrections)
    .leftJoin(claims, eq(claims.id, corrections.claimId))
    .where(eq(claims.status, "active"))
    .orderBy(desc(corrections.createdAt))
    .limit(100);
  return (
    <>
      <h1 className="text-2xl font-black">{t("footer.corrections")}</h1>
      <Prose>{locale === "pl" ? <CorrectionsPolicyPl /> : <CorrectionsPolicyEn />}</Prose>
      <h2 className="text-xl font-bold">{t("corrections.log")}</h2>
      {log.length === 0 ? <Empty>{t("claim.noCorrections")}</Empty> : (
        <ul className="flex flex-col gap-2 text-sm">
          {log.map(({ c, slug }) => (
            <li key={c.id} className="rounded-md border border-slate-300 bg-white p-3">
              <p className="font-semibold">{t(`correction.kind.${c.kind}`)} · <TimeText date={c.createdAt} locale={locale} /> {slug ? <Link href={`/claims/${slug}`}>{t("corrections.seeCheck")}</Link> : null}</p>
              <p className="whitespace-pre-wrap">{c.explanation}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
