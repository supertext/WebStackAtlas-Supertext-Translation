import type { Config } from './config.js';

/**
 * E-mail through SendGrid's v3 Mail Send API (POST /v3/mail/send with a Bearer API key, 202 when
 * accepted; see docs/DEVELOPER.md → Sources). Optional: without MAIL_SENDGRID_API_KEY, MAIL_FROM and
 * ACCESS_REQUEST_MAIL_TO the service works the same and only says on the Activity tab that nothing
 * was mailed.
 */
export type MailResult = { ok: true } | { ok: false; reason: string };

export interface Mailer {
  /** Whether SendGrid accepted the mail, and SendGrid's reason when not (addresses blanked). Never throws. */
  /** `to`: the recipient (default: ACCESS_REQUEST_MAIL_TO). */
  send(mail: { subject: string; text: string; replyTo?: string; to?: string }): Promise<MailResult>;
}

/** SendGrid's error text without addresses (it can quote the sender), at most 200 characters. */
export function refusal(status: number, body: string): string {
  let message = '';
  try {
    const errors = (JSON.parse(body) as { errors?: { message?: unknown; field?: unknown }[] }).errors ?? [];
    message = errors
      .map((e) => [typeof e.field === 'string' ? e.field : '', typeof e.message === 'string' ? e.message : ''].filter(Boolean).join(': '))
      .filter(Boolean)
      .join('; ');
  } catch {
    /* not JSON */
  }
  message = message.replace(/[^\s@<>"']+@[^\s@<>"']+/g, '<address>').replace(/\s+/g, ' ').trim().slice(0, 200);
  return `HTTP ${status}${message ? `: ${message}` : ''}`;
}

/** "Web Stack Atlas <scan@webstackatlas.com>" or "scan@webstackatlas.com" → SendGrid's {email, name}. */
export function address(value: string): { email: string; name?: string } {
  const m = /^\s*(.*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(value);
  return m ? { email: m[2], ...(m[1] ? { name: m[1].replace(/^"|"$/g, '') } : {}) } : { email: value.trim() };
}

export function sendgridMailer(config: Config, doFetch: typeof fetch): Mailer | null {
  const m = config.mail;
  if (!m) return null;
  return {
    async send(mail) {
      try {
        const res = await doFetch(`${m.apiBase}/v3/mail/send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${m.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            personalizations: [{ to: [address(mail.to ?? m.to)] }],
            from: address(m.from),
            ...(mail.replyTo ? { reply_to: { email: mail.replyTo } } : {}),
            subject: mail.subject,
            content: [{ type: 'text/plain', value: mail.text }],
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 202 || res.ok) return { ok: true };
        return { ok: false, reason: refusal(res.status, (await res.text().catch(() => '')).slice(0, 4000)) };
      } catch (error) {
        return { ok: false, reason: error instanceof Error && error.name === 'TimeoutError' ? 'no answer within 10 s' : 'SendGrid could not be reached' };
      }
    },
  };
}
