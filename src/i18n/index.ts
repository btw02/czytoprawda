/**
 * Minimal i18n: translation files in /messages, Polish first. A message is a string with {var}
 * placeholders, or an object of CLDR plural forms (one/few/many/other) selected by {count}.
 */
import en from "../../messages/en.json";
import pl from "../../messages/pl.json";
import { format, isPlural, lookup, type Locale, type MessageTree, type Vars } from "./format";

export { format, type Locale, type Vars };
export const LOCALES = ["pl", "en"] as const;
export const DEFAULT_LOCALE: Locale = "pl";
export type T = (key: string, vars?: Vars) => string;

const catalogs: Record<Locale, MessageTree> = { pl: pl as MessageTree, en: en as MessageTree };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

export function translator(locale: Locale): T {
  return (key, vars) => {
    const own = lookup(catalogs[locale], key);
    const value = own === undefined ? lookup(catalogs[DEFAULT_LOCALE], key) : own;
    return format(locale, value, key, vars);
  };
}

export function messagesFor(locale: Locale): MessageTree {
  return catalogs[locale];
}

export function hasMessage(locale: Locale, key: string): boolean {
  const v = lookup(catalogs[locale], key);
  return typeof v === "string" || isPlural(v);
}

/** Picks a supported locale from an Accept-Language header. */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const ranked = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { tag: (tag ?? "").toLowerCase().slice(0, 2), q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);
  const found = ranked.find((r) => isLocale(r.tag));
  return found ? (found.tag as Locale) : DEFAULT_LOCALE;
}

export function formatDate(locale: Locale, d: Date | string, withTime = false): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat(locale === "pl" ? "pl-PL" : "en-GB", {
    dateStyle: "long",
    ...(withTime ? { timeStyle: "short" } : {}),
    timeZone: "Europe/Warsaw",
  }).format(date);
}

export function formatUsd(locale: Locale, amount: number, digits = 2): string {
  return new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: Math.max(digits, 4),
  }).format(amount);
}

export function formatPercent(locale: Locale, share: number): string {
  return new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-GB", { style: "percent", maximumFractionDigits: 0 }).format(share);
}
