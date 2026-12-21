"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useT } from "../i18n-client";
import { Alert, Button, Field, inputClass } from "../ui";
import { callApi, useAction } from "../use-api";

export function parseSources(text: string) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [url = "", quote, note] = l.split("|").map((x) => x.trim());
      return { url, ...(quote ? { quote } : {}), ...(note ? { note } : {}) };
    });
}

export function BookmarkButton({ slug, on }: { slug: string; on: boolean }) {
  const t = useT();
  const a = useAction(() => callApi("POST", `/claims/${slug}/bookmark`, { on: !on }));
  return (
    <span className="inline-flex flex-col">
      <Button type="button" variant="secondary" aria-pressed={on} disabled={a.busy} onClick={() => void a.run()}>
        <span aria-hidden="true">{on ? "★" : "☆"}</span> {on ? t("claim.saved") : t("claim.save")}
      </Button>
      {a.error ? <Alert>{a.error}</Alert> : null}
    </span>
  );
}

const STANCES = ["supported", "contradicted", "misleading", "insufficient", "unsure"] as const;

export function OpinionPicker({ slug, current: saved }: { slug: string; current: string | null }) {
  const t = useT();
  // Optimistic selection: shown immediately, reverted if the server refuses it.
  const [current, setCurrent] = useState<string | null>(saved);
  useEffect(() => setCurrent(saved), [saved]);
  const set = useAction(async (stance: string) => {
    setCurrent(stance);
    try {
      return await callApi("POST", `/claims/${slug}/opinion`, { stance });
    } catch (e) {
      setCurrent(saved);
      throw e;
    }
  });
  const withdraw = useAction(async () => {
    setCurrent(null);
    try {
      return await callApi("DELETE", `/claims/${slug}/opinion`);
    } catch (e) {
      setCurrent(saved);
      throw e;
    }
  });
  return (
    <fieldset className="flex flex-col gap-2" disabled={set.busy || withdraw.busy}>
      <legend className="font-semibold">{t("community.yourOpinion")}</legend>
      <div className="flex flex-wrap gap-2">
        {STANCES.map((s) => (
          <label key={s} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 ${current === s ? "border-blue-800 bg-blue-50 font-semibold" : "border-slate-400 bg-white"}`}>
            <input type="radio" name="stance" value={s} checked={current === s} onChange={() => void set.run(s)} className="size-4" />
            {t(`opinion.${s}`)}
          </label>
        ))}
      </div>
      {current ? (
        <Button type="button" variant="ghost" className="self-start" onClick={() => void withdraw.run()}>
          {t("community.withdraw")}
        </Button>
      ) : null}
      {set.error || withdraw.error ? <Alert>{set.error ?? withdraw.error}</Alert> : null}
      <p className="text-xs text-slate-600">{t("community.opinionNote")}</p>
    </fieldset>
  );
}

export function EvidenceForm({ slug }: { slug: string }) {
  const t = useT();
  const add = useAction((b: unknown) => callApi("POST", `/claims/${slug}/evidence`, b));
  return (
    <details className="rounded-md border border-slate-300 bg-white p-3">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">{t("evidence.add")}</summary>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          const ok = await add.run({ url: f.get("url"), quote: f.get("quote"), stance: f.get("stance"), explanation: f.get("explanation") });
          if (ok !== undefined) form.reset();
        }}
      >
        {add.error ? <Alert>{add.error}</Alert> : null}
        {add.done ? <Alert kind="success">{t("evidence.added")}</Alert> : null}
        <Field id={`ev-url-${slug}`} label={t("evidence.url")}>
          <input id={`ev-url-${slug}`} name="url" type="url" required className={inputClass} placeholder="https://" />
        </Field>
        <Field id={`ev-quote-${slug}`} label={t("evidence.quote")} hint={t("evidence.quoteHint")}>
          <textarea id={`ev-quote-${slug}`} name="quote" required minLength={12} maxLength={1500} rows={3} className={inputClass} />
        </Field>
        <Field id={`ev-stance-${slug}`} label={t("evidence.stance")}>
          <select id={`ev-stance-${slug}`} name="stance" className={inputClass}>
            <option value="supports">{t("assessment.stance.supports")}</option>
            <option value="contradicts">{t("assessment.stance.contradicts")}</option>
            <option value="context">{t("assessment.stance.context")}</option>
          </select>
        </Field>
        <Field id={`ev-expl-${slug}`} label={t("evidence.explanation")}>
          <textarea id={`ev-expl-${slug}`} name="explanation" required minLength={10} maxLength={3000} rows={3} className={inputClass} />
        </Field>
        <Button type="submit" disabled={add.busy}>
          {t("evidence.submit")}
        </Button>
      </form>
    </details>
  );
}

export function AssertionForm({ slug }: { slug: string }) {
  const t = useT();
  const add = useAction((b: unknown) => callApi("POST", `/claims/${slug}/assertions`, b));
  const [kind, setKind] = useState("person");
  return (
    <details className="rounded-md border border-slate-300 bg-white p-3">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">{t("assertion.add")}</summary>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await add.run({
            speakerKind: kind,
            speakerName: f.get("speakerName") ?? "",
            polarity: f.get("polarity"),
            quote: f.get("quote"),
            sourceUrl: f.get("sourceUrl") ?? "",
            assertedOn: f.get("assertedOn") || null,
          });
        }}
      >
        <p className="text-sm text-slate-700">{t("assertion.explain")}</p>
        {add.error ? <Alert>{add.error}</Alert> : null}
        {add.done ? <Alert kind="success">{t("assertion.added")}</Alert> : null}
        <Field id={`as-kind-${slug}`} label={t("assertion.speakerKind")}>
          <select id={`as-kind-${slug}`} value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass}>
            {["person", "publisher", "organisation", "self"].map((k) => (
              <option key={k} value={k}>
                {t(`assertion.kinds.${k}`)}
              </option>
            ))}
          </select>
        </Field>
        {kind !== "self" ? (
          <Field id={`as-name-${slug}`} label={t("assertion.speakerName")}>
            <input id={`as-name-${slug}`} name="speakerName" required className={inputClass} maxLength={200} />
          </Field>
        ) : null}
        <Field id={`as-pol-${slug}`} label={t("assertion.polarity")}>
          <select id={`as-pol-${slug}`} name="polarity" className={inputClass}>
            <option value="affirms">{t("assertion.affirms")}</option>
            <option value="denies">{t("assertion.denies")}</option>
          </select>
        </Field>
        <Field id={`as-quote-${slug}`} label={t("assertion.quote")}>
          <textarea id={`as-quote-${slug}`} name="quote" required rows={3} className={inputClass} maxLength={2000} />
        </Field>
        {kind !== "self" ? (
          <>
            <Field id={`as-url-${slug}`} label={t("assertion.sourceUrl")}>
              <input id={`as-url-${slug}`} name="sourceUrl" type="url" required className={inputClass} placeholder="https://" />
            </Field>
            <Field id={`as-date-${slug}`} label={t("assertion.assertedOn")}>
              <input id={`as-date-${slug}`} name="assertedOn" type="date" className={inputClass} />
            </Field>
          </>
        ) : null}
        <Button type="submit" disabled={add.busy}>
          {t("assertion.submit")}
        </Button>
      </form>
    </details>
  );
}

export function ChallengeForm({ slug, hasDecision }: { slug: string; hasDecision: boolean }) {
  const t = useT();
  const add = useAction((b: unknown) => callApi("POST", `/claims/${slug}/challenges`, b));
  return (
    <details className="rounded-md border border-slate-300 bg-white p-3">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">{hasDecision ? t("challenge.add") : t("challenge.requestReview")}</summary>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await add.run({ explanation: f.get("explanation"), evidence: parseSources(String(f.get("evidence"))) });
        }}
      >
        <p className="text-sm text-slate-700">{t("challenge.explain")}</p>
        {add.error ? <Alert>{add.error}</Alert> : null}
        {add.done ? <Alert kind="success">{t("challenge.added")}</Alert> : null}
        <Field id={`ch-expl-${slug}`} label={t("challenge.explanation")}>
          <textarea id={`ch-expl-${slug}`} name="explanation" required minLength={30} maxLength={5000} rows={4} className={inputClass} />
        </Field>
        <Field id={`ch-ev-${slug}`} label={t("challenge.evidence")} hint={t("review.sourcesHint")}>
          <textarea id={`ch-ev-${slug}`} name="evidence" required rows={3} className={inputClass} placeholder="https://… | cytat | uwaga" />
        </Field>
        <Button type="submit" disabled={add.busy}>
          {t("challenge.submit")}
        </Button>
      </form>
    </details>
  );
}

export function ChallengeVote({ id, mine }: { id: string; mine: boolean | undefined }) {
  const t = useT();
  const vote = useAction((supports: boolean) => callApi<{ eligible: boolean; escalated: boolean }>("POST", `/challenges/${id}/votes`, { supports }));
  const [info, setInfo] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant={mine === true ? "primary" : "secondary"} aria-pressed={mine === true} disabled={vote.busy} onClick={async () => {
          const r = await vote.run(true);
          if (r) setInfo(r.escalated ? t("challenge.escalatedNow") : r.eligible ? t("challenge.countedEligible") : t("challenge.countedNotEligible"));
        }}>
          {t("challenge.support")}
        </Button>
        <Button type="button" variant={mine === false ? "primary" : "secondary"} aria-pressed={mine === false} disabled={vote.busy} onClick={async () => {
          const r = await vote.run(false);
          if (r) setInfo(r.eligible ? t("challenge.countedEligible") : t("challenge.countedNotEligible"));
        }}>
          {t("challenge.oppose")}
        </Button>
      </div>
      {vote.error ? <Alert>{vote.error}</Alert> : null}
      {info ? <Alert kind="info">{info}</Alert> : null}
    </div>
  );
}

export function CommentForm({ slug, parentId }: { slug: string; parentId?: string }) {
  const t = useT();
  const add = useAction((b: unknown) => callApi("POST", `/claims/${slug}/comments`, b));
  const id = useMemo(() => `cm-${parentId ?? "root"}`, [parentId]);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const ok = await add.run({ body: new FormData(form).get("body"), parentId: parentId ?? null });
        if (ok !== undefined) form.reset();
      }}
    >
      {add.error ? <Alert>{add.error}</Alert> : null}
      <Field id={id} label={parentId ? t("comments.reply") : t("comments.add")} hint={t("comments.hint")}>
        <textarea id={id} name="body" required minLength={2} maxLength={5000} rows={parentId ? 2 : 3} className={inputClass} />
      </Field>
      <Button type="submit" variant={parentId ? "secondary" : "primary"} className="self-start" disabled={add.busy}>
        {t("comments.submit")}
      </Button>
    </form>
  );
}

export function DeleteCommentButton({ id }: { id: string }) {
  const t = useT();
  const del = useAction(() => callApi("DELETE", `/comments/${id}`));
  return (
    <Button type="button" variant="ghost" disabled={del.busy} onClick={() => confirm(t("comments.confirmDelete")) && void del.run()}>
      {t("comments.delete")}
    </Button>
  );
}

const REASONS = ["spam", "harassment", "personal_data", "illegal", "fabricated_source", "manipulation", "other"];

export function ReportButton({ targetKind, targetId }: { targetKind: string; targetId: string }) {
  const t = useT();
  const report = useAction((b: unknown) => callApi("POST", "/reports", b), { refresh: false });
  const fid = `rep-${targetKind}-${targetId}`;
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer content-center text-slate-700 underline">{t("report.open")}</summary>
      {report.done ? (
        <Alert kind="success">{t("report.sent")}</Alert>
      ) : (
        <form
          className="mt-2 flex max-w-md flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void report.run({ targetKind, targetId, reason: f.get("reason"), details: f.get("details") || undefined });
          }}
        >
          {report.error ? <Alert>{report.error}</Alert> : null}
          <Field id={`${fid}-reason`} label={t("report.reason")}>
            <select id={`${fid}-reason`} name="reason" className={inputClass}>
              {REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`report.reasons.${r}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field id={`${fid}-details`} label={t("report.details")}>
            <textarea id={`${fid}-details`} name="details" rows={2} maxLength={2000} className={inputClass} />
          </Field>
          <Button type="submit" variant="secondary" disabled={report.busy}>
            {t("report.submit")}
          </Button>
        </form>
      )}
    </details>
  );
}

export function BlockButton({ handle, blocked }: { handle: string; blocked: boolean }) {
  const t = useT();
  const a = useAction(() => callApi("POST", "/blocks", { handle, on: !blocked }));
  return (
    <>
      <Button type="button" variant="secondary" disabled={a.busy} onClick={() => void a.run()}>
        {blocked ? t("block.unblock") : t("block.block")}
      </Button>
      {a.error ? <Alert>{a.error}</Alert> : null}
    </>
  );
}

export function RefreshButton({ slug, maxCost }: { slug: string; maxCost: string }) {
  const t = useT();
  const router = useRouter();
  const key = useMemo(() => crypto.randomUUID(), []);
  const a = useAction(() => callApi<{ id: string }>("POST", `/claims/${slug}/refresh`, undefined, { "idempotency-key": key }), { refresh: false });
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="secondary"
        disabled={a.busy}
        onClick={async () => {
          if (!confirm(t("claim.refreshConfirm", { max: maxCost }))) return;
          const r = await a.run();
          if (r) router.push(`/research/${r.id}`);
        }}
      >
        {t("claim.refresh")}
      </Button>
      {a.error ? <Alert>{a.error}</Alert> : null}
    </div>
  );
}
