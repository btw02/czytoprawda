"use client";

import { useRouter } from "next/navigation";
import { authClient } from "./auth-client";
import { useT } from "./i18n-client";
import { callApi } from "./use-api";

export function SignOutButton() {
  const t = useT();
  const router = useRouter();
  return (
    <button
      type="button"
      className="min-h-11 rounded-md px-2 text-sm font-semibold text-slate-800 underline hover:text-slate-950"
      onClick={async () => {
        await authClient.signOut();
        router.push("/");
        router.refresh();
      }}
    >
      {t("nav.signOut")}
    </button>
  );
}

export function LanguageSwitch() {
  const t = useT();
  const router = useRouter();
  const other = t.locale === "pl" ? "en" : "pl";
  return (
    <button
      type="button"
      lang={other}
      className="min-h-11 rounded-md px-2 text-sm font-semibold text-slate-800 underline"
      onClick={async () => {
        await callApi("POST", "/locale", { locale: other }).catch(() => undefined);
        document.cookie = `locale=${other}; Path=/; Max-Age=31536000; SameSite=Lax`;
        router.refresh();
      }}
    >
      {other === "en" ? "English" : "Polski"}
    </button>
  );
}
