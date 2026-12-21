"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { authClient } from "./auth-client";
import { useT } from "./i18n-client";
import { Alert, Button, Field, inputClass } from "./ui";

function safeNext(raw: string | null): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
}

function useAuthError() {
  const t = useT();
  return (err: { code?: string; message?: string } | null | undefined) => {
    if (!err) return null;
    const key = `auth.errors.${err.code ?? ""}`;
    const text = t(key);
    return text === key ? (err.message ?? t("errors.internal_error")) : text;
  };
}

export function RegisterForm() {
  const t = useT();
  const toMessage = useAuthError();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  if (sentTo) return <Alert kind="success">{t("auth.register.sent", { email: sentTo })}</Alert>;
  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const password = String(f.get("password"));
        if (password !== String(f.get("password2"))) return setError(t("auth.errors.PASSWORD_MISMATCH"));
        setBusy(true);
        setError(null);
        const handle = String(f.get("handle")).trim();
        const { error } = await authClient.signUp.email({
          email: String(f.get("email")).trim(),
          password,
          name: handle,
          handle,
          locale: t.locale,
          callbackURL: "/welcome",
        } as Parameters<typeof authClient.signUp.email>[0]);
        setBusy(false);
        if (error) setError(toMessage(error));
        else setSentTo(String(f.get("email")));
      }}
    >
      {error ? <Alert>{error}</Alert> : null}
      <Field id="handle" label={t("auth.handle")} hint={t("auth.handleHint")}>
        <input id="handle" name="handle" required minLength={3} maxLength={30} pattern="[\p{L}\p{N}_.\-]{3,30}" autoComplete="username" className={inputClass} aria-describedby="handle-hint" />
      </Field>
      <Field id="email" label={t("auth.email")} hint={t("auth.emailHint")}>
        <input id="email" name="email" type="email" required autoComplete="email" className={inputClass} aria-describedby="email-hint" />
      </Field>
      <Field id="password" label={t("auth.password")} hint={t("auth.passwordHint")}>
        <input id="password" name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" className={inputClass} aria-describedby="password-hint" />
      </Field>
      <Field id="password2" label={t("auth.passwordRepeat")}>
        <input id="password2" name="password2" type="password" required minLength={10} maxLength={128} autoComplete="new-password" className={inputClass} />
      </Field>
      <p className="text-sm text-slate-700">{t("auth.register.consent")}</p>
      <Button type="submit" disabled={busy}>
        {busy ? t("ui.working") : t("auth.register.submit")}
      </Button>
    </form>
  );
}

export function LoginForm() {
  const t = useT();
  const toMessage = useAuthError();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError(null);
        const { data, error } = await authClient.signIn.email({ email: String(f.get("email")).trim(), password: String(f.get("password")), callbackURL: next });
        setBusy(false);
        if (error) return setError(toMessage(error));
        if ((data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) return;
        router.push(next);
        router.refresh();
      }}
    >
      {error ? <Alert>{error}</Alert> : null}
      <Field id="email" label={t("auth.email")}>
        <input id="email" name="email" type="email" required autoComplete="email" className={inputClass} />
      </Field>
      <Field id="password" label={t("auth.password")}>
        <input id="password" name="password" type="password" required autoComplete="current-password" className={inputClass} />
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? t("ui.working") : t("auth.login.submit")}
      </Button>
      <p className="text-sm">
        <Link href="/forgot-password">{t("auth.login.forgot")}</Link> · <Link href="/register">{t("auth.login.noAccount")}</Link> ·{" "}
        <Link href="/verify-email">{t("auth.login.resend")}</Link>
      </p>
    </form>
  );
}

export function TwoFactorForm() {
  const t = useT();
  const toMessage = useAuthError();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState(false);
  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const code = String(new FormData(e.currentTarget).get("code")).replace(/\s+/g, "");
        setBusy(true);
        setError(null);
        const { error } = backup ? await authClient.twoFactor.verifyBackupCode({ code }) : await authClient.twoFactor.verifyTotp({ code, trustDevice: false });
        setBusy(false);
        if (error) return setError(toMessage(error));
        router.push(next);
        router.refresh();
      }}
    >
      {error ? <Alert>{error}</Alert> : null}
      <Field id="code" label={backup ? t("auth.twoFactor.backupCode") : t("auth.twoFactor.code")}>
        <input id="code" name="code" required autoComplete="one-time-code" inputMode={backup ? "text" : "numeric"} className={inputClass} />
      </Field>
      <Button type="submit" disabled={busy}>
        {t("auth.twoFactor.submit")}
      </Button>
      <Button type="button" variant="ghost" onClick={() => setBackup(!backup)}>
        {backup ? t("auth.twoFactor.useApp") : t("auth.twoFactor.useBackup")}
      </Button>
    </form>
  );
}

export function ForgotForm() {
  const t = useT();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (done) return <Alert kind="success">{t("auth.forgot.sent")}</Alert>;
  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await authClient.requestPasswordReset({ email: String(new FormData(e.currentTarget).get("email")).trim(), redirectTo: "/reset-password" });
        setBusy(false);
        setDone(true); // the same answer whether or not the address exists
      }}
    >
      <Field id="email" label={t("auth.email")}>
        <input id="email" name="email" type="email" required autoComplete="email" className={inputClass} />
      </Field>
      <Button type="submit" disabled={busy}>
        {t("auth.forgot.submit")}
      </Button>
    </form>
  );
}

export function ResetForm() {
  const t = useT();
  const toMessage = useAuthError();
  const params = useSearchParams();
  const token = params.get("token");
  const [error, setError] = useState<string | null>(params.get("error") ? t("auth.errors.INVALID_TOKEN") : null);
  const [done, setDone] = useState(false);
  if (!token) return <Alert>{t("auth.errors.INVALID_TOKEN")}</Alert>;
  if (done)
    return (
      <Alert kind="success">
        {t("auth.reset.done")} <Link href="/login">{t("nav.signIn")}</Link>
      </Alert>
    );
  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        if (f.get("password") !== f.get("password2")) return setError(t("auth.errors.PASSWORD_MISMATCH"));
        const { error } = await authClient.resetPassword({ newPassword: String(f.get("password")), token });
        if (error) setError(toMessage(error));
        else setDone(true);
      }}
    >
      {error ? <Alert>{error}</Alert> : null}
      <Field id="password" label={t("auth.newPassword")} hint={t("auth.passwordHint")}>
        <input id="password" name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" className={inputClass} />
      </Field>
      <Field id="password2" label={t("auth.passwordRepeat")}>
        <input id="password2" name="password2" type="password" required minLength={10} maxLength={128} autoComplete="new-password" className={inputClass} />
      </Field>
      <Button type="submit">{t("auth.reset.submit")}</Button>
    </form>
  );
}

export function ResendVerificationForm() {
  const t = useT();
  const [done, setDone] = useState(false);
  if (done) return <Alert kind="success">{t("auth.verify.sent")}</Alert>;
  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        await authClient.sendVerificationEmail({ email: String(new FormData(e.currentTarget).get("email")).trim(), callbackURL: "/welcome" });
        setDone(true);
      }}
    >
      <Field id="email" label={t("auth.email")}>
        <input id="email" name="email" type="email" required autoComplete="email" className={inputClass} />
      </Field>
      <Button type="submit">{t("auth.verify.submit")}</Button>
    </form>
  );
}
