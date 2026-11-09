import Link from "next/link";
import { pageContext } from "@/server/page";

export default async function NotFound() {
  const { t } = await pageContext();
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-black">{t("notFound.title")}</h1>
      <p>{t("notFound.body")}</p>
      <Link href="/">{t("notFound.home")}</Link>
    </div>
  );
}
