import Link from "next/link";
import { getDb } from "@/db/client";
import { TimeText } from "@/components/badges";
import { InvitationResponse, MarkAllRead } from "@/components/forms/account";
import { Empty, Pill } from "@/components/ui";
import { listNotifications } from "@/server/notifications";
import { requirePageUser } from "@/server/page";
import { myInvitations } from "@/server/roles";
import { claims } from "@/db/schema";
import { inArray } from "drizzle-orm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Powiadomienia", robots: { index: false } };

export default async function Notifications() {
  const { t, locale, viewer } = await requirePageUser("/notifications");
  const db = getDb();
  const items = await listNotifications(db, viewer.id, 100);
  const invitations = await myInvitations(db, viewer.id);
  const claimIds = [...new Set(items.map((i) => i.claimId).filter(Boolean))] as string[];
  const slugs = new Map((claimIds.length ? await db.select({ id: claims.id, slug: claims.slug }).from(claims).where(inArray(claims.id, claimIds)) : []).map((c) => [c.id, c.slug]));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-black">{t("notifications.title")}</h1>
        {items.some((i) => !i.readAt) ? <MarkAllRead /> : null}
      </div>
      {invitations.map((inv) => (
        <div key={inv.id} className="rounded-md border border-blue-300 bg-blue-50 p-3">
          <p className="font-semibold">{t("invitation.title")}</p>
          <p className="text-sm">{inv.explanation}</p>
          <p className="text-sm text-slate-700">{t("invitation.twoFactorNote")}</p>
          <InvitationResponse id={inv.id} />
        </div>
      ))}
      {items.length === 0 ? (
        <Empty>{t("notifications.empty")}</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((n) => {
            const data = n.data as Record<string, string>;
            const href = n.claimId && slugs.get(n.claimId) ? `/claims/${slugs.get(n.claimId)}` : data.researchId ? `/research/${data.researchId}` : null;
            return (
              <li key={n.id} className={`rounded-md border p-3 text-sm ${n.readAt ? "border-slate-300 bg-white" : "border-blue-400 bg-blue-50"}`}>
                <p className="flex flex-wrap items-center gap-2">
                  {!n.readAt ? <Pill tone="blue">{t("notifications.new")}</Pill> : null}
                  <span className="font-semibold">{t(`notifications.kind.${n.kind}`, data)}</span>
                  <TimeText date={n.createdAt} locale={locale} withTime />
                </p>
                {href ? <Link href={href}>{t("notifications.open")}</Link> : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
