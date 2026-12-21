/** Status labels: always text plus a symbol, never colour alone. */
import type { T } from "@/i18n";
import { Pill } from "./ui";

const OUTCOME_STYLE: Record<string, { tone: "green" | "red" | "amber" | "slate" | "violet"; icon: string }> = {
  supported: { tone: "green", icon: "✓" },
  contradicted: { tone: "red", icon: "✕" },
  misleading: { tone: "amber", icon: "◐" },
  insufficient: { tone: "slate", icon: "?" },
  not_checkable: { tone: "violet", icon: "∅" },
};

export function OutcomeBadge({ outcome, t }: { outcome: string; t: T }) {
  const s = OUTCOME_STYLE[outcome] ?? { tone: "slate" as const, icon: "•" };
  return (
    <Pill tone={s.tone}>
      <span aria-hidden="true">{s.icon}</span> {t(`outcome.${outcome}`)}
    </Pill>
  );
}

const DECISION_STYLE: Record<string, { tone: "green" | "red" | "amber" | "slate" | "blue" | "orange"; icon: string }> = {
  pending: { tone: "slate", icon: "…" },
  single_review: { tone: "blue", icon: "1" },
  split: { tone: "amber", icon: "≠" },
  confirmed: { tone: "green", icon: "✓✓" },
  disputed: { tone: "orange", icon: "⚑" },
  reversed: { tone: "red", icon: "↺" },
};

export function DecisionBadge({ status, t }: { status: string; t: T }) {
  const s = DECISION_STYLE[status] ?? { tone: "slate" as const, icon: "•" };
  return (
    <Pill tone={s.tone}>
      <span aria-hidden="true">{s.icon}</span> {t(`decision.${status}`)}
    </Pill>
  );
}

export function SyntheticNotice({ t, kind = "data" }: { t: T; kind?: "data" | "provider" }) {
  return (
    <p role="note" className="rounded-md border-2 border-dashed border-violet-700 bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-950">
      <span aria-hidden="true">⚠ </span>
      {t(kind === "provider" ? "synthetic.provider" : "synthetic.data")}
    </p>
  );
}

export function TimeText({ date, locale, withTime = false }: { date: Date | string | null; locale: "pl" | "en"; withTime?: boolean }) {
  if (!date) return null;
  const d = typeof date === "string" ? new Date(date) : date;
  const text = new Intl.DateTimeFormat(locale === "pl" ? "pl-PL" : "en-GB", { dateStyle: "long", ...(withTime ? { timeStyle: "short" } : {}), timeZone: "Europe/Warsaw" }).format(d);
  return <time dateTime={d.toISOString()}>{text}</time>;
}
