import { env } from '../config/env.js';
import { log } from './logger.js';

interface Email {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Turns plain text into a simple, safe HTML email body. */
export function textToHtml(text: string): string {
  const body = text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${escape(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<div style="font-family:Georgia,serif;color:#171714;background:#F5F0E6;padding:24px;max-width:560px">
<p style="font-size:22px;margin:0 0 18px">pageora.</p>${body}
<p style="color:#5C574E;font-size:13px;margin-top:24px">Every page opens a new world.</p></div>`;
}

/**
 * Sends a transactional email via Resend if configured. Email is best-effort:
 * it never blocks or fails a purchase. Without RESEND_API_KEY it only logs that it skipped.
 */
/** Returns true only if the email provider accepted the message. */
export async function sendEmail(email: Email): Promise<boolean> {
  const { RESEND_API_KEY, EMAIL_FROM } = env();
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    log.info('email.skipped_not_configured', { subject: email.subject });
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        html: email.html ?? textToHtml(email.text),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) log.warn('email.failed', { status: res.status, subject: email.subject });
    return res.ok;
  } catch (e) {
    log.warn('email.error', { subject: email.subject, error: (e as Error).message });
    return false;
  }
}

export function emailConfigured(): boolean {
  return Boolean(env().RESEND_API_KEY && env().EMAIL_FROM);
}
