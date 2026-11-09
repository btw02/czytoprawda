import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { messagesFor } from "@/i18n";
import { LanguageSwitch, SignOutButton } from "@/components/header-actions";
import { I18nProvider } from "@/components/i18n-client";
import { NavigationProgress } from "@/components/nav-progress";
import { PwaShell } from "@/components/pwa";
import { Suspense } from "react";
import { unreadCount } from "@/server/notifications";
import { pageContext } from "@/server/page";
import { isAdminRole, isReviewerRole } from "@/server/viewer";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "czytoprawda", template: "%s · czytoprawda" },
  description: "Sprawdzanie twierdzeń: dowody, opinia społeczności i oficjalna recenzja — osobno i przejrzyście.",
  applicationName: "czytoprawda",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
};

export const viewport: Viewport = { themeColor: "#1e3a8a", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { viewer, locale, t } = await pageContext();
  const unread = viewer ? await unreadCount(getDb(), viewer.id) : 0;
  const nav = [
    { href: "/feed", label: t("nav.feed") },
    { href: "/ask", label: t("nav.ask") },
    ...(viewer ? [{ href: "/research", label: t("nav.research") }, { href: "/bookmarks", label: t("nav.bookmarks") }] : []),
    ...(viewer && isReviewerRole(viewer.role) ? [{ href: "/review", label: t("nav.review") }] : []),
    ...(viewer && isAdminRole(viewer.role) ? [{ href: "/admin", label: t("nav.admin") }] : []),
  ];
  const links = (
    <>
      {nav.map((n) => (
        <Link key={n.href} href={n.href} className="min-h-11 content-center rounded-md px-2 font-semibold text-slate-800 hover:bg-slate-100 hover:text-slate-950">
          {n.label}
        </Link>
      ))}
    </>
  );
  return (
    <html lang={locale}>
      <body className="min-h-screen bg-slate-50">
        <a href="#main" className="skip-link">
          {t("nav.skip")}
        </a>
        <I18nProvider locale={locale} messages={messagesFor(locale)}>
          <PwaShell />
          <Suspense>
            <NavigationProgress />
          </Suspense>
          <header className="border-b border-slate-300 bg-white">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <Link href="/" className="text-xl font-black tracking-tight text-blue-900 no-underline">
                czyto<span className="text-slate-900">prawda</span>
              </Link>
              <form action="/search" role="search" className="order-3 flex w-full gap-2 sm:order-none sm:w-auto sm:flex-1">
                <label htmlFor="header-q" className="sr-only">
                  {t("search.label")}
                </label>
                <input id="header-q" name="q" type="search" placeholder={t("search.placeholder")} className="min-h-11 w-full rounded-md border border-slate-400 px-3 text-base" />
                <button type="submit" className="min-h-11 shrink-0 whitespace-nowrap rounded-md bg-slate-800 px-3 text-sm font-semibold text-white">
                  {t("search.submit")}
                </button>
              </form>
              <nav aria-label={t("nav.main")} className="hidden flex-wrap items-center gap-1 text-sm md:flex">
                {links}
              </nav>
              <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1 text-sm">
                {viewer ? (
                  <>
                    <Link href="/notifications" className="min-h-11 content-center rounded-md px-2 font-semibold text-slate-800">
                      {t("nav.notifications")}
                      {unread > 0 ? (
                        <span className="ml-1 rounded-full bg-red-700 px-2 py-0.5 text-xs text-white">
                          {unread}
                          <span className="sr-only"> {t("nav.unread")}</span>
                        </span>
                      ) : null}
                    </Link>
                    <Link href="/settings" className="min-h-11 max-w-[11rem] content-center truncate rounded-md px-2 font-semibold text-slate-800">
                      @{viewer.handle}
                    </Link>
                    <SignOutButton />
                  </>
                ) : (
                  <>
                    <Link href="/login" className="min-h-11 content-center rounded-md px-2 font-semibold">
                      {t("nav.signIn")}
                    </Link>
                    <Link href="/register" className="min-h-11 content-center rounded-md bg-blue-800 px-3 font-semibold text-white no-underline hover:text-white">
                      {t("nav.register")}
                    </Link>
                  </>
                )}
                <LanguageSwitch />
              </div>
              <details className="w-full md:hidden">
                <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-slate-800">{t("nav.menu")}</summary>
                <nav aria-label={t("nav.main")} className="flex flex-col gap-1 py-2 text-sm">
                  {links}
                </nav>
              </details>
            </div>
          </header>
          <main id="main" className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
            {children}
          </main>
          <footer className="mt-12 border-t border-slate-300 bg-white">
            <div className="mx-auto flex max-w-5xl flex-wrap gap-x-6 gap-y-2 px-4 py-6 text-sm">
              <Link href="/methodology">{t("footer.methodology")}</Link>
              <Link href="/ownership">{t("footer.ownership")}</Link>
              <Link href="/corrections">{t("footer.corrections")}</Link>
              <Link href="/privacy">{t("footer.privacy")}</Link>
              <Link href="/reviewers">{t("footer.reviewers")}</Link>
              <Link href="/speakers">{t("footer.speakers")}</Link>
              <Link href="/api-docs">{t("footer.api")}</Link>
              <p className="w-full text-xs text-slate-600">{t("footer.tagline")}</p>
            </div>
          </footer>
        </I18nProvider>
      </body>
    </html>
  );
}
