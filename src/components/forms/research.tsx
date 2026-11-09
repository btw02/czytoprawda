"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useT } from "../i18n-client";
import { Alert, Button, Field, inputClass } from "../ui";
import { callApi, useAction } from "../use-api";

type SearchHit = { slug: string; wording: string };

export function AskForm({ initialText, disabledReason }: { initialText: string; disabledReason: string | null }) {
  const t = useT();
  const router = useRouter();
  const [kind, setKind] = useState<"question" | "statement" | "url">("question");
  const [text, setText] = useState(initialText);
  const [similar, setSimilar] = useState<SearchHit[]>([]);
  const idempotencyKey = useMemo(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())), []);
  const submit = useAction(
    async (body: { kind: string; text: string; url?: string; refresh?: boolean }) =>
      callApi<{ id: string; reused: string }>("POST", "/research", body, { "idempotency-key": idempotencyKey }),
    { refresh: false },
  );

  useEffect(() => {
    if (kind === "url" || text.trim().length < 6) return setSimilar([]);
    const handle = setTimeout(() => {
      callApi<{ claims: SearchHit[] }>("GET", `/search?q=${encodeURIComponent(text)}`)
        .then((r) => setSimilar(r.claims.slice(0, 5)))
        .catch(() => setSimilar([]));
    }, 400);
    return () => clearTimeout(handle);
  }, [text, kind]);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await submit.run(kind === "url" ? { kind, text, url: text } : { kind, text });
        if (r) router.push(`/research/${r.id}${r.reused === "own" ? "?reused=1" : ""}`);
      }}
    >
      {disabledReason ? <Alert kind="warning">{disabledReason}</Alert> : null}
      {submit.error ? <Alert>{submit.error}</Alert> : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold">{t("ask.kind")}</legend>
        <div className="flex flex-wrap gap-4">
          {(["question", "statement", "url"] as const).map((k) => (
            <label key={k} className="flex min-h-11 items-center gap-2">
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="size-5" />
              {t(`ask.kinds.${k}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="ask-text" label={kind === "url" ? t("ask.urlLabel") : t("ask.textLabel")} hint={t(`ask.hints.${kind}`)}>
        {kind === "url" ? (
          <input id="ask-text" type="url" required value={text} onChange={(e) => setText(e.target.value)} className={inputClass} placeholder="https://" aria-describedby="ask-text-hint" />
        ) : (
          <textarea id="ask-text" required minLength={3} maxLength={2000} rows={4} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} aria-describedby="ask-text-hint" />
        )}
      </Field>
      {similar.length > 0 ? (
        <div className="rounded-md border border-blue-300 bg-blue-50 p-3" role="status">
          <p className="text-sm font-semibold">{t("ask.similar")}</p>
          <ul className="mt-1 list-disc pl-6 text-sm">
            {similar.map((s) => (
              <li key={s.slug}>
                <Link href={`/claims/${s.slug}`}>{s.wording}</Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-sm text-slate-700">{t("ask.privacy")}</p>
      <Button type="submit" disabled={submit.busy || Boolean(disabledReason) || !submit.online}>
        {submit.busy ? t("ui.working") : t("ask.submit")}
      </Button>
    </form>
  );
}

const STAGES = ["queued", "interpreting", "researching", "retrieving", "assessing", "validating"] as const;

/** Polls research status; never spins forever: the deadline is shown and enforced server-side. */
export function ResearchLive({ id, initialStatus, deadline, workerOnline }: { id: string; initialStatus: string; deadline: string; workerOnline: boolean }) {
  const t = useT();
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [lastError, setLastError] = useState<string | null>(null);
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const r = await callApi<{ research: { status: string } }>("GET", `/research/${id}`);
        if (stopped) return;
        setLastError(null);
        setStatus(r.research.status);
        if (!(STAGES as readonly string[]).includes(r.research.status)) {
          router.refresh();
          return;
        }
      } catch (e) {
        setLastError((e as { message?: string }).message ?? "error");
      }
      if (!stopped) timer = setTimeout(tick, 2500);
    };
    let timer = setTimeout(tick, 1500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, router]);
  const current = STAGES.indexOf(status as (typeof STAGES)[number]);
  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-2" aria-label={t("research.progress")}>
        {STAGES.slice(1).map((s, i) => {
          const idx = i + 1;
          const state = idx < current ? "done" : idx === current ? "active" : "waiting";
          return (
            <li key={s} className={`flex items-center gap-2 ${state === "active" ? "font-bold text-blue-900" : state === "done" ? "text-green-900" : "text-slate-600"}`} aria-current={state === "active" ? "step" : undefined}>
              <span aria-hidden="true">{state === "done" ? "✓" : state === "active" ? "▶" : "○"}</span>
              {t(`research.stage.${s}`)}
              <span className="sr-only">({t(`research.stageState.${state}`)})</span>
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-slate-700" role="status" aria-live="polite">
        {t(`research.status.${status}`)} · {t("research.deadline", { time: new Date(deadline).toLocaleTimeString(t.locale === "pl" ? "pl-PL" : "en-GB", { hour: "2-digit", minute: "2-digit" }) })}
      </p>
      {!workerOnline ? <Alert kind="warning">{t("research.workerOffline")}</Alert> : null}
      {lastError ? <Alert kind="warning">{t("research.pollError")}</Alert> : null}
    </div>
  );
}

export function ClarificationForm({ id, question, options }: { id: string; question: string; options: string[] }) {
  const t = useT();
  const [choice, setChoice] = useState<string>("");
  const [other, setOther] = useState("");
  const send = useAction((answer: string) => callApi("POST", `/research/${id}/clarification`, { answer }));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send.run(choice === "__other" || options.length === 0 ? other : choice);
      }}
    >
      {send.error ? <Alert>{send.error}</Alert> : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="font-semibold">{question}</legend>
        {options.map((o) => (
          <label key={o} className="flex min-h-11 items-center gap-2">
            <input type="radio" name="answer" value={o} checked={choice === o} onChange={() => setChoice(o)} className="size-5" required />
            {o}
          </label>
        ))}
        {options.length > 0 ? (
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="answer" value="__other" checked={choice === "__other"} onChange={() => setChoice("__other")} className="size-5" />
            {t("research.clarifyOther")}
          </label>
        ) : null}
      </fieldset>
      {choice === "__other" || options.length === 0 ? (
        <Field id="clar-other" label={t("research.clarifyAnswer")}>
          <input id="clar-other" required value={other} onChange={(e) => setOther(e.target.value)} className={inputClass} maxLength={1000} />
        </Field>
      ) : null}
      <Button type="submit" disabled={send.busy}>
        {t("research.clarifySubmit")}
      </Button>
    </form>
  );
}

export function RetryCancel({ id, status, maxCost }: { id: string; status: string; maxCost: string }) {
  const t = useT();
  const retry = useAction(() => callApi("POST", `/research/${id}/retry`));
  const cancel = useAction(() => callApi("POST", `/research/${id}/cancel`));
  return (
    <div className="flex flex-col gap-2">
      {retry.error ? <Alert>{retry.error}</Alert> : null}
      {cancel.error ? <Alert>{cancel.error}</Alert> : null}
      {status === "interrupted" ? <Alert kind="warning">{t("research.interruptedWarning", { max: maxCost })}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={retry.busy} onClick={() => void retry.run()}>
          {t("research.retry")}
        </Button>
        <Button type="button" variant="secondary" disabled={cancel.busy} onClick={() => void cancel.run()}>
          {t("research.cancel")}
        </Button>
      </div>
    </div>
  );
}

const TOPICS = ["politics", "economy", "health", "science", "history", "society", "environment", "technology", "law", "international", "sport", "culture", "other"];

export function PublishForm({ id, suggestedTopic, explicitAssertion }: { id: string; suggestedTopic: string; explicitAssertion: { speaker: string; quote: string } | null }) {
  const t = useT();
  const router = useRouter();
  const [attribute, setAttribute] = useState(Boolean(explicitAssertion));
  const publish = useAction((body: unknown) => callApi<{ slug: string }>("POST", `/research/${id}/publish`, body), { refresh: false });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const assertion = attribute
          ? {
              speakerKind: String(f.get("speakerKind")),
              speakerName: String(f.get("speakerName") ?? ""),
              polarity: "affirms",
              quote: String(f.get("quote")),
              sourceUrl: String(f.get("sourceUrl") ?? ""),
              assertedOn: f.get("assertedOn") ? String(f.get("assertedOn")) : null,
            }
          : null;
        const r = await publish.run({ topic: String(f.get("topic")), assertion });
        if (r) router.push(`/claims/${r.slug}`);
      }}
    >
      {publish.error ? <Alert>{publish.error}</Alert> : null}
      <Field id="topic" label={t("publish.topic")}>
        <select id="topic" name="topic" defaultValue={suggestedTopic} className={inputClass}>
          {TOPICS.map((x) => (
            <option key={x} value={x}>
              {t(`topic.${x}`)}
            </option>
          ))}
        </select>
      </Field>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={attribute} onChange={(e) => setAttribute(e.target.checked)} className="size-5" />
        {t("publish.attribute")}
      </label>
      {attribute ? (
        <fieldset className="flex flex-col gap-3 rounded-md border border-slate-300 p-3">
          <legend className="px-1 text-sm font-semibold">{t("publish.assertionLegend")}</legend>
          <p className="text-sm text-slate-700">{t("publish.assertionExplain")}</p>
          <Field id="speakerKind" label={t("assertion.speakerKind")}>
            <select id="speakerKind" name="speakerKind" className={inputClass} defaultValue="person">
              <option value="person">{t("assertion.kinds.person")}</option>
              <option value="publisher">{t("assertion.kinds.publisher")}</option>
              <option value="organisation">{t("assertion.kinds.organisation")}</option>
              <option value="self">{t("assertion.kinds.self")}</option>
            </select>
          </Field>
          <Field id="speakerName" label={t("assertion.speakerName")}>
            <input id="speakerName" name="speakerName" defaultValue={explicitAssertion?.speaker ?? ""} className={inputClass} maxLength={200} />
          </Field>
          <Field id="quote" label={t("assertion.quote")}>
            <textarea id="quote" name="quote" required rows={3} defaultValue={explicitAssertion?.quote ?? ""} className={inputClass} maxLength={2000} />
          </Field>
          <Field id="sourceUrl" label={t("assertion.sourceUrl")}>
            <input id="sourceUrl" name="sourceUrl" type="url" className={inputClass} placeholder="https://" />
          </Field>
          <Field id="assertedOn" label={t("assertion.assertedOn")}>
            <input id="assertedOn" name="assertedOn" type="date" className={inputClass} />
          </Field>
        </fieldset>
      ) : null}
      <Button type="submit" disabled={publish.busy}>
        {t("publish.submit")}
      </Button>
    </form>
  );
}
