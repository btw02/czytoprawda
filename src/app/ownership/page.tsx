import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { user } from "@/db/schema";
import { OwnershipEn, OwnershipPl } from "@/content/policies";
import { Prose } from "@/components/prose";
import { pageContext } from "@/server/page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Własność i finansowanie" };

export default async function Ownership() {
  const { t, locale } = await pageContext();
  const [owner] = await getDb().select({ handle: user.handle }).from(user).where(eq(user.role, "owner"));
  return (
    <>
      <h1 className="text-2xl font-black">{t("footer.ownership")}</h1>
      <Prose>{locale === "pl" ? <OwnershipPl owner={owner?.handle ?? null} /> : <OwnershipEn owner={owner?.handle ?? null} />}</Prose>
    </>
  );
}
