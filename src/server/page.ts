/** Per-request context for server-rendered pages: viewer, locale and translator. */
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { isLocale, negotiateLocale, translator, type Locale, type T } from "@/i18n";
import { AppError } from "./errors";
import { getViewer, type Viewer } from "./viewer";

export type PageContext = { viewer: Viewer | null; locale: Locale; t: T };

export const pageContext = cache(async (): Promise<PageContext> => {
  const h = await headers();
  const c = await cookies();
  const viewer = await getViewer(h);
  const cookieLocale = c.get("locale")?.value;
  const locale: Locale = viewer?.locale ?? (isLocale(cookieLocale) ? cookieLocale : negotiateLocale(h.get("accept-language")));
  return { viewer, locale, t: translator(locale) };
});

/** Pages that require an account redirect to sign-in and come back afterwards. */
export async function requirePageUser(next: string): Promise<PageContext & { viewer: Viewer }> {
  const ctx = await pageContext();
  if (!ctx.viewer) redirect(`/login?next=${encodeURIComponent(next)}`);
  return ctx as PageContext & { viewer: Viewer };
}

/** Maps business errors thrown while rendering to the right page. */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof AppError && (err.status === 404 || err.status === 403)) notFound();
    throw err;
  }
}
