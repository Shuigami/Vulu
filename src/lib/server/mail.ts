// Outgoing e-mail over SMTP. Without SMTP_URL (development), messages are printed to the console.
import { createTransport } from 'nodemailer';
import { messages, type Locale } from '../i18n';

export type Mail = { to: string; subject: string; text: string };
export type SendMail = (mail: Mail) => Promise<void>;

/** `smtpUrl` like smtps://user:password@smtp.example.com:465; `from` like "Vulu <noreply@example.com>". */
export function createMailer(smtpUrl?: string, from = 'Vulu <noreply@localhost>'): SendMail {
	if (!smtpUrl) {
		return async (mail) => {
			console.info(`[mail] (no SMTP_URL) to ${mail.to}: ${mail.subject}\n${mail.text}`);
		};
	}
	const transport = createTransport(smtpUrl);
	return async (mail) => {
		await transport.sendMail({ from, ...mail });
	};
}

export function resetPasswordMail(to: string, name: string, url: string, locale: Locale): Mail {
	const m = messages(locale).resetMail;
	return { to, subject: m.subject, text: m.text(name, url) };
}
