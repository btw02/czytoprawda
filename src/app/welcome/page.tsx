import Link from "next/link";
import { Alert, Card } from "@/components/ui";
import { pageContext } from "@/server/page";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

export default async function Welcome({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { t, viewer } = await pageContext();
  const { error } = await searchParams;
  return (
    <Card className="mx-auto w-full max-w-md">
      <h1 className="mb-2 text-2xl font-black">{t("auth.welcome.title")}</h1>
      {error ? <Alert>{t("auth.errors.INVALID_TOKEN")}</Alert> : <Alert kind="success">{viewer ? t("auth.welcome.verified", { handle: viewer.handle }) : t("auth.welcome.verifiedSignIn")}</Alert>}
      <p className="mt-4 flex flex-wrap gap-4">
        <Link href="/ask" className="font-semibold">{t("nav.ask")}</Link>
        <Link href="/feed" className="font-semibold">{t("nav.feed")}</Link>
        {!viewer ? <Link href="/login" className="font-semibold">{t("nav.signIn")}</Link> : null}
      </p>
    </Card>
  );
}
