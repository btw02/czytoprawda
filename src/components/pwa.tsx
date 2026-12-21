"use client";

import { useEffect, useState } from "react";
import { useT } from "./i18n-client";
import { useOnline } from "./use-api";

/** Explicit offline state plus service-worker registration with a user-confirmed update. */
export function PwaShell() {
  const t = useT();
  const online = useOnline();
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    // Reload only after the user chose "update now"; the first installation must never reload
    // the page (it would discard anything typed into forms).
    const onControllerChange = () => {
      if (sessionStorage.getItem("cp-sw-update") !== "1") return;
      sessionStorage.removeItem("cp-sw-update");
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const sw = reg.installing;
        sw?.addEventListener("statechange", () => {
          if (sw.state === "installed" && navigator.serviceWorker.controller) setWaiting(sw);
        });
      });
    }).catch(() => undefined);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  return (
    <>
      {!online ? (
        <div role="status" className="bg-amber-100 px-4 py-2 text-center text-sm font-semibold text-amber-950">
          <span aria-hidden="true">⚠ </span>
          {t("ui.offline")}
        </div>
      ) : null}
      {waiting ? (
        <div role="status" className="flex flex-wrap items-center justify-center gap-3 bg-blue-100 px-4 py-2 text-sm text-blue-950">
          {t("ui.updateAvailable")}
          <button type="button" className="rounded-md bg-blue-800 px-3 py-1 font-semibold text-white" onClick={() => {
              try {
                sessionStorage.setItem("cp-sw-update", "1");
              } catch {
                // Without storage the page simply is not reloaded automatically.
              }
              waiting.postMessage("skipWaiting");
            }}>
            {t("ui.updateNow")}
          </button>
        </div>
      ) : null}
    </>
  );
}
