"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useT } from "./i18n-client";

export type ApiError = { code: string; message: string; details?: Record<string, unknown> };

export async function callApi<T = unknown>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw (data?.error as ApiError) ?? { code: `http_${res.status}`, message: res.statusText };
  return data as T;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

/** Runs an API action with busy/error state and refreshes server-rendered data on success. */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, opts: { refresh?: boolean } = { refresh: true }) {
  const router = useRouter();
  const t = useT();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const run = useCallback(
    async (...args: A): Promise<R | undefined> => {
      if (!online) {
        setError(t("ui.offlineAction"));
        return undefined;
      }
      setBusy(true);
      setError(null);
      setDone(false);
      try {
        const r = await fn(...args);
        setDone(true);
        if (opts.refresh !== false) router.refresh();
        return r;
      } catch (e) {
        const err = e as ApiError;
        setError(err?.message && err.message !== err.code ? err.message : t("errors.internal_error"));
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [fn, online, opts.refresh, router, t],
  );
  return { run, busy, error, done, online, setError };
}
