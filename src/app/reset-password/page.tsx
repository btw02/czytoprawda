import { Suspense } from "react";
import { ResetForm } from "@/components/auth-forms";
import { Card } from "@/components/ui";
import { pageContext } from "@/server/page";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

export default async function Page() {
  const { t } = await pageContext();
  return (
    <Card className="mx-auto w-full max-w-md">
      <h1 className="mb-2 text-2xl font-black">{t("auth.reset.title")}</h1>
      <p className="mb-4 text-sm text-slate-700">{t("auth.reset.lead")}</p>
      <Suspense>
        <ResetForm />
      </Suspense>
    </Card>
  );
}
