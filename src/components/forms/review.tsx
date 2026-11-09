"use client";

import { useState } from "react";
import { useT } from "../i18n-client";
import { Alert, Button, Field, inputClass } from "../ui";
import { callApi, useAction } from "../use-api";
import { parseSources } from "./claim";

const OUTCOMES = ["supported", "contradicted", "misleading", "insufficient", "not_checkable"];

/** Structured official review: claim, evidence, contrary evidence, outcome and reasoning. */
export function ReviewForm({ slug, wording, appealId, originalOutcome }: { slug: string; wording: string; appealId?: string; originalOutcome?: string | null }) {
  const t = useT();
  const [verdict, setVerdict] = useState<"uphold" | "overturn">("uphold");
  const submit = useAction((b: unknown) => callApi("POST", appealId ? `/appeals/${appealId}/reviews` : `/claims/${slug}/reviews`, b));
  const pfx = appealId ? `ap-${appealId}` : `rv-${slug}`;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const outcome = appealId && verdict === "uphold" ? originalOutcome : f.get("outcome");
        await submit.run({
          ...(appealId ? { verdict } : {}),
          outcome,
          claimStatement: f.get("claimStatement"),
          evidence: parseSources(String(f.get("evidence") ?? "")),
          contraryEvidence: parseSources(String(f.get("contrary") ?? "")),
          reasoning: f.get("reasoning"),
        });
      }}
    >
      {submit.error ? <Alert>{submit.error}</Alert> : null}
      {submit.done ? <Alert kind="success">{t("review.saved")}</Alert> : null}
      {appealId ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="font-semibold">{t("review.verdict")}</legend>
          {(["uphold", "overturn"] as const).map((v) => (
            <label key={v} className="flex min-h-11 items-center gap-2">
              <input type="radio" name="verdict" checked={verdict === v} onChange={() => setVerdict(v)} className="size-5" />
              {t(`review.verdicts.${v}`)}
            </label>
          ))}
        </fieldset>
      ) : null}
      {!appealId || verdict === "overturn" ? (
        <Field id={`${pfx}-outcome`} label={appealId ? t("review.newOutcome") : t("review.outcome")}>
          <select id={`${pfx}-outcome`} name="outcome" className={inputClass}>
            {OUTCOMES.filter((o) => !appealId || o !== originalOutcome).map((o) => (
              <option key={o} value={o}>
                {t(`outcome.${o}`)}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field id={`${pfx}-claim`} label={t("review.claimStatement")}>
        <textarea id={`${pfx}-claim`} name="claimStatement" required rows={2} defaultValue={wording} className={inputClass} />
      </Field>
      <Field id={`${pfx}-ev`} label={t("review.evidence")} hint={t("review.sourcesHint")}>
        <textarea id={`${pfx}-ev`} name="evidence" rows={3} className={inputClass} placeholder="https://… | cytat | uwaga" />
      </Field>
      <Field id={`${pfx}-contra`} label={t("review.contrary")} hint={t("review.sourcesHint")}>
        <textarea id={`${pfx}-contra`} name="contrary" rows={3} className={inputClass} placeholder="https://… | cytat | uwaga" />
      </Field>
      <Field id={`${pfx}-reason`} label={t("review.reasoning")}>
        <textarea id={`${pfx}-reason`} name="reasoning" required minLength={20} rows={5} className={inputClass} />
      </Field>
      <Button type="submit" disabled={submit.busy}>
        {appealId ? t("review.submitAppeal") : t("review.submit")}
      </Button>
    </form>
  );
}

export function WordingForm({ slug, wording }: { slug: string; wording: string }) {
  const t = useT();
  const submit = useAction((b: unknown) => callApi("POST", `/claims/${slug}/versions`, b));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        await submit.run({ wording: f.get("wording"), reason: f.get("reason"), material: f.get("material") === "yes", contextNote: f.get("contextNote") || null });
      }}
    >
      {submit.error ? <Alert>{submit.error}</Alert> : null}
      <Field id={`wd-${slug}`} label={t("version.wording")}>
        <textarea id={`wd-${slug}`} name="wording" required rows={2} defaultValue={wording} className={inputClass} />
      </Field>
      <Field id={`wd-ctx-${slug}`} label={t("version.contextNote")}>
        <textarea id={`wd-ctx-${slug}`} name="contextNote" rows={2} className={inputClass} />
      </Field>
      <fieldset className="flex flex-col gap-1">
        <legend className="font-semibold">{t("version.material")}</legend>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" name="material" value="no" defaultChecked className="size-5" /> {t("version.minor")}</label>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" name="material" value="yes" className="size-5" /> {t("version.major")}</label>
      </fieldset>
      <Field id={`wd-reason-${slug}`} label={t("version.reason")}>
        <textarea id={`wd-reason-${slug}`} name="reason" required minLength={10} rows={2} className={inputClass} />
      </Field>
      <Button type="submit" disabled={submit.busy}>{t("version.submit")}</Button>
    </form>
  );
}

/** A decision with a required public note, used for evidence, assertions, reports and flags. */
export function NoteDecision({ path, options, field, minNote = 3, noteLabel }: { path: string; options: { value: string; label: string }[]; field: string; minNote?: number; noteLabel?: string }) {
  const t = useT();
  const [note, setNote] = useState("");
  const act = useAction((value: string) => callApi("POST", path, { [field]: value, note }));
  const id = `nd-${path.replace(/\W/g, "")}`;
  return (
    <div className="flex flex-col gap-2">
      {act.error ? <Alert>{act.error}</Alert> : null}
      <Field id={id} label={noteLabel ?? t("review.note")}>
        <input id={id} value={note} onChange={(e) => setNote(e.target.value)} minLength={minNote} className={inputClass} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Button key={o.value} type="button" variant="secondary" disabled={act.busy || note.trim().length < minNote} onClick={() => void act.run(o.value)}>
            {o.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function ChallengeActions({ id, canAppeal }: { id: string; canAppeal: boolean }) {
  const t = useT();
  const [note, setNote] = useState("");
  const open = useAction(() => callApi("POST", `/challenges/${id}/appeal`, { note }));
  const close = useAction((outcome: string) => callApi("POST", `/challenges/${id}/close`, { outcome, note }));
  return (
    <div className="flex flex-col gap-2 rounded-md border border-slate-300 p-3">
      {open.error || close.error ? <Alert>{open.error ?? close.error}</Alert> : null}
      <Field id={`cha-${id}`} label={t("challenge.reviewerNote")}>
        <textarea id={`cha-${id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inputClass} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {canAppeal ? (
          <Button type="button" variant="secondary" disabled={note.trim().length < 20 || open.busy} onClick={() => void open.run()}>
            {t("challenge.openAppeal")}
          </Button>
        ) : null}
        <Button type="button" variant="secondary" disabled={note.trim().length < 20 || close.busy} onClick={() => void close.run("resolved")}>
          {t("challenge.resolve")}
        </Button>
        <Button type="button" variant="secondary" disabled={note.trim().length < 20 || close.busy} onClick={() => void close.run("rejected")}>
          {t("challenge.reject")}
        </Button>
      </div>
    </div>
  );
}

export function SpeakerCorrectionForm({ id }: { id: string }) {
  const t = useT();
  const act = useAction((b: unknown) => callApi("POST", `/assertions/${id}/correction`, b));
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer content-center underline">{t("assertion.recordCorrection")}</summary>
      <form className="mt-2 flex flex-col gap-2" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void act.run({ note: f.get("note"), sourceUrl: f.get("sourceUrl") });
      }}>
        {act.error ? <Alert>{act.error}</Alert> : null}
        <Field id={`sc-n-${id}`} label={t("assertion.correctionNote")}><textarea id={`sc-n-${id}`} name="note" required minLength={10} rows={2} className={inputClass} /></Field>
        <Field id={`sc-u-${id}`} label={t("assertion.sourceUrl")}><input id={`sc-u-${id}`} name="sourceUrl" type="url" required className={inputClass} /></Field>
        <Button type="submit" variant="secondary">{t("assertion.saveCorrection")}</Button>
      </form>
    </details>
  );
}
