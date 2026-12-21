"use client";

import { useT } from "../i18n-client";
import { Alert, Button, Field, inputClass } from "../ui";
import { callApi, useAction } from "../use-api";

function SimpleForm({ path, method = "POST", fields, submit, toBody }: { path: string; method?: string; fields: React.ReactNode; submit: string; toBody: (f: FormData) => unknown }) {
  const t = useT();
  const a = useAction((b: unknown) => callApi(method, path, b));
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void a.run(toBody(new FormData(e.currentTarget))); }}>
      {a.error ? <Alert>{a.error}</Alert> : null}
      {a.done ? <Alert kind="success">{t("ui.saved")}</Alert> : null}
      {fields}
      <Button type="submit" className="self-start" disabled={a.busy}>{submit}</Button>
    </form>
  );
}

export function InviteForm() {
  const t = useT();
  return (
    <SimpleForm path="/admin/invitations" submit={t("admin.invite")} toBody={(f) => ({ handle: f.get("handle"), explanation: f.get("explanation") })} fields={<>
      <Field id="inv-handle" label={t("admin.handle")}><input id="inv-handle" name="handle" required className={inputClass} /></Field>
      <Field id="inv-expl" label={t("admin.explanation")}><textarea id="inv-expl" name="explanation" required minLength={10} rows={2} className={inputClass} /></Field>
    </>} />
  );
}

export function RoleForm({ owner }: { owner: boolean }) {
  const t = useT();
  return (
    <SimpleForm path="/admin/roles" submit={t("admin.changeRole")} toBody={(f) => ({ handle: f.get("handle"), role: f.get("role"), explanation: f.get("explanation"), misconductFlagId: f.get("flag") || null })} fields={<>
      <Field id="role-handle" label={t("admin.handle")}><input id="role-handle" name="handle" required className={inputClass} /></Field>
      <Field id="role-role" label={t("admin.newRole")}>
        <select id="role-role" name="role" className={inputClass}>
          <option value="user">{t("role.user")}</option>
          {owner ? <option value="admin">{t("role.admin")}</option> : null}
          {owner ? <option value="reviewer">{t("role.reviewer")}</option> : null}
        </select>
      </Field>
      <Field id="role-expl" label={t("admin.explanation")}><textarea id="role-expl" name="explanation" required minLength={10} rows={2} className={inputClass} /></Field>
      <Field id="role-flag" label={t("admin.misconductFlag")} hint={t("admin.misconductHint")}><input id="role-flag" name="flag" className={inputClass} /></Field>
    </>} />
  );
}

export function SuspendForm() {
  const t = useT();
  return (
    <SimpleForm path="/admin/suspensions" submit={t("admin.suspend")} toBody={(f) => ({ handle: f.get("handle"), days: Number(f.get("days")), reason: f.get("reason"), flagId: f.get("flag") || null })} fields={<>
      <Field id="sus-handle" label={t("admin.handle")}><input id="sus-handle" name="handle" required className={inputClass} /></Field>
      <Field id="sus-days" label={t("admin.days")} hint={t("admin.daysHint")}><input id="sus-days" name="days" type="number" min={0} max={365} defaultValue={1} required className={inputClass} /></Field>
      <Field id="sus-reason" label={t("admin.explanation")}><textarea id="sus-reason" name="reason" required minLength={10} rows={2} className={inputClass} /></Field>
      <Field id="sus-flag" label={t("admin.misconductFlag")}><input id="sus-flag" name="flag" className={inputClass} /></Field>
    </>} />
  );
}

export function BudgetPeriodForm() {
  const t = useT();
  return (
    <SimpleForm path="/admin/budget-periods" submit={t("admin.approveBudget")} toBody={(f) => ({ limitUsd: Number(f.get("limit")), admissionCapUsd: Number(f.get("cap")), days: Number(f.get("days")), confirmation: f.get("confirmation") })} fields={<>
      <p className="text-sm text-slate-800">{t("admin.budgetExplain")}</p>
      <Field id="bp-limit" label={t("admin.limit")}><input id="bp-limit" name="limit" type="number" step="0.01" min={0.01} required className={inputClass} /></Field>
      <Field id="bp-cap" label={t("admin.cap")}><input id="bp-cap" name="cap" type="number" step="0.01" min={0.01} required className={inputClass} /></Field>
      <Field id="bp-days" label={t("admin.periodDays")}><input id="bp-days" name="days" type="number" min={1} max={366} defaultValue={30} required className={inputClass} /></Field>
      <Field id="bp-conf" label={t("admin.confirmation")} hint={t("admin.confirmationHint")}><input id="bp-conf" name="confirmation" required className={inputClass} /></Field>
    </>} />
  );
}

export function RevokeInvitation({ id }: { id: string }) {
  const t = useT();
  const a = useAction(() => callApi("DELETE", `/admin/invitations/${id}`));
  return <Button type="button" variant="ghost" disabled={a.busy} onClick={() => void a.run()}>{t("admin.revoke")}</Button>;
}
