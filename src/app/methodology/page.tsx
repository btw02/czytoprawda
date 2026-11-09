import { MethodologyEn, MethodologyPl } from "@/content/methodology";
import { Prose } from "@/components/prose";
import { pageContext } from "@/server/page";

export const metadata = { title: "Metodologia" };

export default async function Methodology() {
  const { t, locale } = await pageContext();
  return (
    <>
      <h1 className="text-2xl font-black">{t("footer.methodology")}</h1>
      <Prose>{locale === "pl" ? <MethodologyPl /> : <MethodologyEn />}</Prose>
    </>
  );
}
