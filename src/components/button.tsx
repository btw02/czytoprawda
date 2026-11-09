"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;

/**
 * Submit buttons stay disabled until the page is interactive, so a form can never fall back to a
 * native submission (which would put field values, including passwords, into the URL).
 */
export function Button({ children, variant = "primary", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const style = {
    primary: "bg-blue-800 text-white hover:bg-blue-900 disabled:bg-slate-400",
    secondary: "border border-slate-400 bg-white text-slate-900 hover:bg-slate-100 disabled:text-slate-500",
    danger: "bg-red-800 text-white hover:bg-red-900 disabled:bg-slate-400",
    ghost: "text-blue-800 underline hover:text-blue-950",
  }[variant];
  return (
    <button
      {...props}
      disabled={props.disabled || !hydrated}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed ${style} ${props.className ?? ""}`}
    >
      {children}
    </button>
  );
}
