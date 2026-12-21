"use client";

import { useT } from "@/components/i18n-client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-lg border-l-4 border-red-700 bg-red-50 p-4">
      <h1 className="text-2xl font-black">{t("errorPage.title")}</h1>
      <p>{t("errorPage.body")}</p>
      <button type="button" onClick={reset} className="min-h-11 self-start rounded-md bg-blue-800 px-4 font-semibold text-white">
        {t("errorPage.retry")}
      </button>
    </div>
  );
}
