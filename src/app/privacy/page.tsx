import { PrivacyEn, PrivacyPl } from "@/content/policies";
import { Prose } from "@/components/prose";
import { pageContext } from "@/server/page";

export const metadata = { title: "Prywatność" };

export default async function Privacy() {
  const { t, locale } = await pageContext();
  return (
    <>
      <h1 className="text-2xl font-black">{t("footer.privacy")}</h1>
      <Prose>{locale === "pl" ? <PrivacyPl /> : <PrivacyEn />}</Prose>
    </>
  );
}
