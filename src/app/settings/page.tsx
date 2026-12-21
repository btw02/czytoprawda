import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { blocks, user } from "@/db/schema";
import { ChangePasswordForm, DeleteAccountForm, ProfileForm, TwoFactorSetup } from "@/components/forms/account";
import { BlockButton } from "@/components/forms/claim";
import { Card, Empty, Section } from "@/components/ui";
import { requirePageUser } from "@/server/page";
import { isReviewerRole } from "@/server/viewer";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ustawienia", robots: { index: false } };

export default async function Settings() {
  const { t, viewer } = await requirePageUser("/settings");
  const db = getDb();
  const [me] = await db.select({ bio: user.bio }).from(user).where(eq(user.id, viewer.id));
  const blocked = await db.select({ handle: user.handle }).from(blocks).innerJoin(user, eq(user.id, blocks.blockedId)).where(eq(blocks.blockerId, viewer.id));
  return (
    <>
      <h1 className="text-2xl font-black">{t("settings.title")}</h1>
      <p className="text-sm text-slate-700">
        {t("settings.signedInAs", { handle: viewer.handle })} · <Link href={`/u/${viewer.handle}`}>{t("settings.publicProfile")}</Link>
      </p>
      <Section id="profile" title={t("settings.profile")}>
        <Card><ProfileForm bio={me?.bio ?? null} /></Card>
      </Section>
      <Section id="security" title={t("settings.twoFactor")} description={isReviewerRole(viewer.role) ? t("settings.twoFactorRequired") : undefined}>
        <Card><TwoFactorSetup enabled={viewer.twoFactorEnabled} /></Card>
      </Section>
      <Section id="password" title={t("settings.password")}>
        <Card><ChangePasswordForm /></Card>
      </Section>
      <Section id="identity" title={t("settings.identity")}>
        <Card><p className="text-sm text-slate-800">{t("settings.identityUnavailable")}</p></Card>
      </Section>
      <Section id="blocked" title={t("settings.blocked")}>
        {blocked.length === 0 ? <Empty>{t("settings.noBlocked")}</Empty> : (
          <ul className="flex flex-col gap-2">
            {blocked.map((b) => (
              <li key={b.handle} className="flex flex-wrap items-center gap-3">@{b.handle} <BlockButton handle={b.handle} blocked /></li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="delete" title={t("settings.delete")}>
        <Card><DeleteAccountForm /></Card>
        <p className="text-sm"><Link href="/privacy#retention">{t("settings.retentionLink")}</Link></p>
      </Section>
    </>
  );
}
