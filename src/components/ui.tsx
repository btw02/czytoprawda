/** Small accessible building blocks shared by server and client components. */
import type { ReactNode } from "react";

export function Alert({ kind = "error", children, id }: { kind?: "error" | "success" | "info" | "warning"; children: ReactNode; id?: string }) {
  const style = {
    error: "border-red-700 bg-red-50 text-red-900",
    success: "border-green-700 bg-green-50 text-green-900",
    info: "border-blue-700 bg-blue-50 text-blue-950",
    warning: "border-amber-700 bg-amber-50 text-amber-950",
  }[kind];
  return (
    <div id={id} role={kind === "error" ? "alert" : "status"} className={`rounded-md border-l-4 px-3 py-2 text-sm ${style}`}>
      {children}
    </div>
  );
}

export { Button } from "./button";

export function Field({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-slate-900">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-slate-600">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass = "min-h-11 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-500";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-lg border border-slate-300 bg-white p-4 shadow-sm ${className}`}>{children}</div>;
}

export function Section({ id, title, children, description }: { id: string; title: string; children: ReactNode; description?: string }) {
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="text-xl font-bold text-slate-900">
        {title}
      </h2>
      {description ? <p className="text-sm text-slate-700">{description}</p> : null}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed border-slate-400 bg-slate-50 p-4 text-sm text-slate-700">{children}</p>;
}

export function Pill({ children, tone = "slate", title }: { children: ReactNode; tone?: "green" | "red" | "amber" | "slate" | "violet" | "blue" | "orange"; title?: string }) {
  const style = {
    green: "border-green-700 bg-green-50 text-green-900",
    red: "border-red-700 bg-red-50 text-red-900",
    amber: "border-amber-700 bg-amber-50 text-amber-950",
    slate: "border-slate-500 bg-slate-100 text-slate-900",
    violet: "border-violet-700 bg-violet-50 text-violet-950",
    blue: "border-blue-700 bg-blue-50 text-blue-950",
    orange: "border-orange-700 bg-orange-50 text-orange-950",
  }[tone];
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-semibold ${style}`}>
      {children}
    </span>
  );
}
