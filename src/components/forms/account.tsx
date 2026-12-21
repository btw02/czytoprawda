"use client";

import QRCode from "qrcode";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "../auth-client";
import { useT } from "../i18n-client";
import { Alert, Button, Field, inputClass } from "../ui";
import { callApi, useAction } from "../use-api";

export function MarkAllRead() {
  const t = useT();
  const a = useAction(() => callApi("POST", "/notifications/read", { ids: "all" }));
  return (
    <Button type="button" variant="secondary" disabled={a.busy} onClick={() => void a.run()}>
      {t("notifications.markAll")}
    </Button>
  );
}

export function InvitationResponse({ id }: { id: string }) {
  const t = useT();
  const a = useAction((accept: boolean) => callApi("POST", `/invitations/${id}/respond`, { accept }));
  return (
    <div className="flex flex-wrap gap-2">
      {a.error ? <Alert>{a.error}</Alert> : null}
      <Button type="button" disabled={a.busy} onClick={() => void a.run(true)}>{t("invitation.accept")}</Button>
      <Button type="button" variant="secondary" disabled={a.busy} onClick={() => void a.run(false)}>{t("invitation.decline")}</Button>
    </div>
  );
}

export function ProfileForm({ bio }: { bio: string | null }) {
  const t = useT();
  const a = useAction((b: unknown) => callApi("PATCH", "/account", b));
  return (
    <form method="post" className="flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault();
      void a.run({ bio: String(new FormData(e.currentTarget).get("bio") ?? "") || null });
    }}>
      {a.error ? <Alert>{a.error}</Alert> : null}
      {a.done ? <Alert kind="success">{t("ui.saved")}</Alert> : null}
      <Field id="bio" label={t("settings.bio")} hint={t("settings.bioHint")}>
        <textarea id="bio" name="bio" defaultValue={bio ?? ""} maxLength={500} rows={3} className={inputClass} />
      </Field>
      <Button type="submit" className="self-start" disabled={a.busy}>{t("ui.save")}</Button>
    </form>
  );
}

export function TwoFactorSetup({ enabled }: { enabled: boolean }) {
  const t = useT();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [backup, setBackup] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (enabled && !backup.length) {
    return (
      <div className="flex flex-col gap-3">
        <Alert kind="success">{t("settings.twoFactorOn")}</Alert>
        <form method="post" className="flex flex-col gap-2" onSubmit={async (e) => {
          e.preventDefault();
          const { error } = await authClient.twoFactor.disable({ password });
          if (error) setError(error.message ?? t("errors.internal_error"));
          else router.refresh();
        }}>
          {error ? <Alert>{error}</Alert> : null}
          <Field id="tf-pass-off" label={t("auth.password")}>
            <input id="tf-pass-off" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={inputClass} />
          </Field>
          <Button type="submit" variant="danger" className="self-start">{t("settings.twoFactorDisable")}</Button>
        </form>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-700">{t("settings.twoFactorLead")}</p>
      {error ? <Alert>{error}</Alert> : null}
      {!qr ? (
        <form method="post" className="flex flex-col gap-2" onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const { data, error } = await authClient.twoFactor.enable({ password });
          if (error || !data) return setError(error?.message ?? t("errors.internal_error"));
          const uri = (data as { totpURI: string }).totpURI;
          setSecret(new URL(uri).searchParams.get("secret"));
          setQr(await QRCode.toDataURL(uri, { margin: 1, width: 220 }));
          setBackup((data as { backupCodes: string[] }).backupCodes ?? []);
        }}>
          <Field id="tf-pass" label={t("auth.password")}>
            <input id="tf-pass" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={inputClass} />
          </Field>
          <Button type="submit" className="self-start">{t("settings.twoFactorStart")}</Button>
        </form>
      ) : done ? (
        <>
          <Alert kind="success">{t("settings.twoFactorOn")}</Alert>
          <p className="text-sm font-semibold">{t("settings.backupCodes")}</p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-sm">{backup.map((c) => <li key={c}>{c}</li>)}</ul>
          <Button type="button" variant="secondary" className="self-start" onClick={() => { setBackup([]); router.refresh(); }}>{t("settings.backupSaved")}</Button>
        </>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={t("settings.qrAlt")} width={220} height={220} className="rounded border border-slate-300 bg-white" />
          <p className="text-sm">{t("settings.secretManual")}: <code className="break-all font-mono" data-testid="totp-secret">{secret}</code></p>
          <form method="post" className="flex flex-col gap-2" onSubmit={async (e) => {
            e.preventDefault();
            const code = String(new FormData(e.currentTarget).get("code")).replace(/\s+/g, "");
            const { error } = await authClient.twoFactor.verifyTotp({ code });
            if (error) setError(error.message ?? t("errors.internal_error"));
            else setDone(true);
          }}>
            <Field id="tf-code" label={t("auth.twoFactor.code")}>
              <input id="tf-code" name="code" required inputMode="numeric" autoComplete="one-time-code" className={inputClass} />
            </Field>
            <Button type="submit" className="self-start">{t("settings.twoFactorConfirm")}</Button>
          </form>
        </>
      )}
    </div>
  );
}

export function ChangePasswordForm() {
  const t = useT();
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  return (
    <form method="post" className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      const { error } = await authClient.changePassword({ currentPassword: String(f.get("current")), newPassword: String(f.get("next")), revokeOtherSessions: true });
      setMsg(error ? { kind: "error", text: error.message ?? t("errors.internal_error") } : { kind: "success", text: t("settings.passwordChanged") });
      if (!error) form.reset();
    }}>
      {msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null}
      <Field id="pw-current" label={t("settings.currentPassword")}>
        <input id="pw-current" name="current" type="password" required autoComplete="current-password" className={inputClass} />
      </Field>
      <Field id="pw-next" label={t("auth.newPassword")} hint={t("auth.passwordHint")}>
        <input id="pw-next" name="next" type="password" required minLength={10} autoComplete="new-password" className={inputClass} />
      </Field>
      <Button type="submit" className="self-start">{t("settings.changePassword")}</Button>
    </form>
  );
}

export function DeleteAccountForm() {
  const t = useT();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <form method="post" className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (String(f.get("confirm")).trim().toUpperCase() !== t("settings.deleteWord").toUpperCase()) return setError(t("settings.deleteConfirmMismatch"));
      const { error } = await authClient.deleteUser({ password: String(f.get("password")) });
      if (error) return setError(error.message === "owner_cannot_delete" ? t("errors.owner_cannot_delete") : (error.message ?? t("errors.internal_error")));
      router.push("/");
      router.refresh();
    }}>
      <p className="text-sm text-slate-800">{t("settings.deleteExplain")}</p>
      {error ? <Alert>{error}</Alert> : null}
      <Field id="del-pass" label={t("auth.password")}>
        <input id="del-pass" name="password" type="password" required autoComplete="current-password" className={inputClass} />
      </Field>
      <Field id="del-confirm" label={t("settings.deleteConfirm", { word: t("settings.deleteWord") })}>
        <input id="del-confirm" name="confirm" required className={inputClass} />
      </Field>
      <Button type="submit" variant="danger" className="self-start">{t("settings.deleteSubmit")}</Button>
    </form>
  );
}
