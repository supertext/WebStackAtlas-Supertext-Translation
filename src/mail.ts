import type { Config } from './config.js';

/**
 * E-mail through SendGrid's v3 Mail Send API (POST /v3/mail/send with a Bearer API key, 202 when
 * accepted; see docs/DEVELOPER.md → Sources). Optional: without MAIL_SENDGRID_API_KEY, MAIL_FROM and
 * ACCESS_REQUEST_MAIL_TO the service works the same and only says on the Activity tab that nothing
 * was mailed.
 */
export interface Mailer {
  /** True when SendGrid accepted the mail. Never throws. */
  send(mail: { subject: string; text: string; replyTo?: string }): Promise<boolean>;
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
            personalizations: [{ to: [address(m.to)] }],
            from: address(m.from),
            ...(mail.replyTo ? { reply_to: { email: mail.replyTo } } : {}),
            subject: mail.subject,
            content: [{ type: 'text/plain', value: mail.text }],
          }),
          signal: AbortSignal.timeout(10_000),
        });
        return res.status === 202 || res.ok;
      } catch {
        return false;
      }
    },
  };
}
