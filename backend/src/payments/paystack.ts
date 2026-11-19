import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { env } from '../config/env.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { log } from '../lib/logger.js';
import type { PaymentProvider, VerifiedStatus, VerifiedTransaction } from './types.js';

/*
 * Paystack hosted checkout (https://paystack.com/docs/api/transaction/).
 * - Start:   POST {base}/transaction/initialize  { email, amount (pesewas), currency, reference, callback_url, channels }
 *            -> data.authorization_url (the customer is sent there)
 * - Verify:  GET  {base}/transaction/verify/:reference -> data.{ id, status, reference, amount, currency, paid_at }
 * - Webhook: https://paystack.com/docs/payments/webhooks/
 *            Paystack-Signature: t=<unix>,v1=<kid>:<hex>  HMAC-SHA512(t + "." + raw body, whsec_ secret), 300 s window
 *            x-paystack-signature: HMAC-SHA512(raw body, secret key)  (sent while the integration has a secret key)
 * Nothing from the browser or the webhook body is trusted: every result is re-fetched with the secret key.
 */

const SIGNATURE_TOLERANCE_SECONDS = 300;
const HEX_512 = /^[0-9a-f]{128}$/;

interface PaystackTransaction {
  id: number | string;
  status: string;
  reference: string;
  amount: number | string;
  currency: string;
}

interface PaystackResponse<T> {
  status: boolean;
  message?: string;
  data?: T;
}

/** Paystack transaction states -> Pageora payment states. */
export function mapPaystackStatus(s: string): VerifiedStatus {
  switch (s.toLowerCase()) {
    case 'success':
      return 'successful';
    case 'failed':
    case 'reversed':
      return 'failed';
    case 'abandoned':
      // The customer left checkout without paying. If they later pay, the success still applies.
      return 'cancelled';
    default:
      // ongoing, pending, processing, queued, ...
      return 'pending';
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: PaystackResponse<T> | null }> {
  const res = await fetch(`${env().PAYSTACK_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env().PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  let body: PaystackResponse<T> | null = null;
  try {
    body = (await res.json()) as PaystackResponse<T>;
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

function hmac512(key: string, ...parts: (string | Buffer)[]): Buffer {
  const h = createHmac('sha512', key);
  for (const p of parts) h.update(p);
  return h.digest();
}

function matchesHex(expected: Buffer, hex: string): boolean {
  if (!HEX_512.test(hex)) return false;
  return timingSafeEqual(expected, Buffer.from(hex, 'hex'));
}

/** Newer signed header (Paystack-Signature), checked with the whsec_ signing secret. */
export function verifySignedHeader(rawBody: Buffer, header: string | undefined, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (typeof header !== 'string') return false;
  let t: number | null = null;
  const sigs: string[] = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === 't') {
      if (t !== null || !/^[0-9]+$/.test(value)) return false;
      t = Number(value);
    } else if (key === 'v1') {
      const j = value.indexOf(':');
      if (j !== -1) sigs.push(value.slice(j + 1));
    }
  }
  if (t === null || sigs.length === 0) return false;
  if (Math.abs(nowSeconds - t) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = hmac512(secret, `${t}.`, rawBody);
  return sigs.some((hex) => matchesHex(expected, hex));
}

/** Older header (x-paystack-signature), signed with the secret key. */
export function verifyLegacyHeader(rawBody: Buffer, header: string | undefined, secretKey: string): boolean {
  if (typeof header !== 'string' || !secretKey) return false;
  return matchesHex(hmac512(secretKey, rawBody), header);
}

export const paystack: PaymentProvider = {
  name: 'paystack',

  async initialize(args) {
    const { ok, status, body } = await call<{ authorization_url?: string; reference?: string }>('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email: args.customer.email,
        amount: String(args.amountMinor), // pesewas (subunit)
        currency: args.currency,
        reference: args.txRef,
        callback_url: args.redirectUrl,
        channels: ['card', 'mobile_money'],
        metadata: JSON.stringify({ description: args.description }),
      }),
    });
    const url = body?.data?.authorization_url;
    if (!ok || body?.status !== true || !url || body.data?.reference !== args.txRef) {
      log.error('paystack.initialize_failed', { status, message: body?.message });
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Please try again shortly.');
    }
    return { checkoutUrl: url };
  },

  async verify({ txRef }) {
    const { ok, status, body } = await call<PaystackTransaction>(`/transaction/verify/${encodeURIComponent(txRef)}`);
    if (!ok || body?.status !== true || !body.data) {
      // 4xx: Paystack has no such transaction (yet). Treat as not found.
      if (status >= 400 && status < 500) return null;
      log.error('paystack.verify_failed', { status, message: body?.message });
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not confirm the payment yet. Please try again shortly.');
    }
    const t = body.data;
    if (t.reference !== txRef) {
      log.warn('paystack.verify_reference_mismatch', { expected: txRef });
      return null;
    }
    const amountMinor = typeof t.amount === 'number' ? t.amount : Number(t.amount);
    const verified: VerifiedTransaction = {
      txRef: t.reference,
      providerTransactionId: String(t.id),
      status: mapPaystackStatus(String(t.status)),
      // Paystack amounts are already in pesewas. A non-integer is treated as invalid (fails the amount check).
      amountMinor: Number.isInteger(amountMinor) ? amountMinor : NaN,
      currency: String(t.currency).toUpperCase(),
    };
    if (String(t.status).toLowerCase() === 'reversed') log.warn('paystack.transaction_reversed', { txRef });
    return verified;
  },

  authenticateWebhook(req: Request) {
    const raw = req.rawBody;
    const signingSecret = env().PAYSTACK_WEBHOOK_SECRET;
    // Diagnostics only: which headers arrived and which check ran. Never the signatures or secrets.
    const seen = {
      mode: signingSecret ? 'Paystack-Signature (whsec_)' : 'x-paystack-signature (secret key)',
      has_paystack_signature: Boolean(req.header('paystack-signature')),
      has_x_paystack_signature: Boolean(req.header('x-paystack-signature')),
      has_raw_body: Boolean(raw),
    };
    if (!raw) {
      log.warn('paystack.webhook_refused', { ...seen, reason: 'no raw body' });
      throw unauthorized('Invalid webhook signature.');
    }
    const genuine = signingSecret
      ? verifySignedHeader(raw, req.header('paystack-signature'), signingSecret)
      : verifyLegacyHeader(raw, req.header('x-paystack-signature'), env().PAYSTACK_SECRET_KEY ?? '');
    if (!genuine) {
      log.warn('paystack.webhook_refused', { ...seen, reason: 'signature did not match' });
      throw unauthorized('Invalid webhook signature.');
    }

    const event = req.body as { event?: unknown; data?: { reference?: unknown; id?: unknown } } | undefined;
    log.info('paystack.webhook_received', { event: typeof event?.event === 'string' ? event.event : null });
    // Only payment (charge) events concern orders; other events are acknowledged and ignored.
    if (typeof event?.event !== 'string' || !event.event.startsWith('charge.')) return {};
    return {
      txRef: typeof event.data?.reference === 'string' ? event.data.reference : undefined,
      providerTransactionId: event.data?.id != null ? String(event.data.id) : undefined,
    };
  },
};
