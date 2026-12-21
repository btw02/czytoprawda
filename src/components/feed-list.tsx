import Link from "next/link";
import type { Locale, T } from "@/i18n";
import type { FeedItem } from "@/server/claims";
import { OutcomeBadge, TimeText } from "./badges";
import { Empty, Pill } from "./ui";

export function FeedList({ items, t, locale }: { items: FeedItem[]; t: T; locale: Locale }) {
  if (items.length === 0) return <Empty>{t("feed.empty")}</Empty>;
  return (
    <ol className="flex flex-col gap-3">
      {items.map((item) => {
        const data = (item.data ?? {}) as { outcome?: string; result?: string; to?: string };
        return (
          <li key={item.id} className="rounded-lg border border-slate-300 bg-white p-4">
            <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
              <span className="font-semibold text-slate-900">{t(`feed.kind.${item.kind}`)}</span>
              <span aria-hidden="true">·</span>
              <TimeText date={item.createdAt} locale={locale} withTime />
              <span aria-hidden="true">·</span>
              <span>{t(`topic.${item.topic}`)}</span>
              {item.synthetic ? <Pill tone="violet">{t("synthetic.short")}</Pill> : null}
            </p>
            <Link href={`/claims/${item.slug}`} className="mt-1 block text-lg font-semibold text-slate-900 underline-offset-4 hover:underline">
              {item.wording}
            </Link>
            {data.outcome ? (
              <div className="mt-2">
                <span className="mr-2 text-sm text-slate-700">{item.kind === "decision_confirmed" ? t("feed.officialOutcome") : t("feed.aiOutcome")}</span>
                <OutcomeBadge outcome={data.outcome} t={t} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
