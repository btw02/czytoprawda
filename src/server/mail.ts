import nodemailer from "nodemailer";
import { env } from "@/lib/env";
import { isLocale, translator, type Locale } from "@/i18n";

let transport: ReturnType<typeof nodemailer.createTransport> | undefined;

function getTransport(): ReturnType<typeof nodemailer.createTransport> {
  transport ??= nodemailer.createTransport({ host: env.smtp.host, port: env.smtp.port, secure: false, ignoreTLS: true });
  return transport;
}

export type MailKind = "verify" | "reset" | "delete";

/** Sends a transactional e-mail. Contains only the link; never logs the link or token. */
export async function sendAccountMail(kind: MailKind, to: string, url: string, locale: unknown): Promise<void> {
  const l: Locale = isLocale(locale) ? locale : "pl";
  const t = translator(l);
  const subject = t(`mail.${kind}.subject`);
  const text = `${t(`mail.${kind}.body`)}\n\n${url}\n\n${t("mail.ignore")}\n\n— czytoprawda`;
  await getTransport().sendMail({ from: env.smtp.from, to, subject, text });
}
