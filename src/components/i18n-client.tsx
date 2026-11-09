"use client";

import { createContext, useContext, useMemo } from "react";
import { format, type Locale, type Vars } from "@/i18n/format";

type Tree = Record<string, unknown>;
const Ctx = createContext<{ locale: Locale; messages: Tree }>({ locale: "pl", messages: {} });

export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Tree; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, messages }), [locale, messages]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useT() {
  const { locale, messages } = useContext(Ctx);
  return useMemo(() => {
    const t = (key: string, vars?: Vars) => {
      let node: unknown = messages;
      for (const part of key.split(".")) node = node && typeof node === "object" ? (node as Tree)[part] : undefined;
      return format(locale, node as never, key, vars);
    };
    return Object.assign(t, { locale });
  }, [locale, messages]);
}
