import type { Request } from 'express';
import { env } from '../config/env.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { safeEqual } from '../lib/crypto.js';
import { toMajor, toMinor } from '../lib/money.js';
import { log } from '../lib/logger.js';
import type { PaymentProvider, VerifiedStatus, VerifiedTransaction } from './types.js';

/*
 * Flutterwave Standard (hosted checkout), API v3.
 * - Create payment link:   POST {base}/payments              -> data.link
 * - Verify by id:          GET  {base}/transactions/:id/verify
 * - Verify by reference:   GET  {base}/transactions/verify_by_reference?tx_ref=...
 * - Webhook authenticity:  'verif-hash' header must equal the secret hash set in the dashboard.
 * We never trust the webhook body or the browser redirect: we always re-fetch the transaction.
 */

interface FlwTransaction {
  id: number | string;
  tx_ref: string;
  status: string;
  amount: number | string;
  charged_amount?: number | string;
  currency: string;
}

function mapStatus(s: string): VerifiedStatus {
  const v = s.toLowerCase();
  if (v === 'successful') return 'successful';
  if (v === 'failed') return 'failed';
  if (v === 'cancelled') return 'cancelled';
  return 'pending';
}

async function flw<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T | null }> {
  const res = await fetch(`${env().FLUTTERWAVE_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env().FLUTTERWAVE_SECRET_KEY}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  let body: T | null = null;
  try {
    body = (await res.json()) as T;
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

function toVerified(t: FlwTransaction): VerifiedTransaction {
  return {
    txRef: t.tx_ref,
    providerTransactionId: String(t.id),
    status: mapStatus(t.status),
    amountMinor: toMinor(t.amount),
    currency: String(t.currency).toUpperCase(),
  };
}

export const flutterwave: PaymentProvider = {
  name: 'flutterwave',

  async initialize(args) {
    const { ok, status, body } = await flw<{ status: string; message?: string; data?: { link?: string } }>('/payments', {
      method: 'POST',
      body: JSON.stringify({
        tx_ref: args.txRef,
        amount: toMajor(args.amountMinor),
        currency: args.currency,
        redirect_url: args.redirectUrl,
        customer: { email: args.customer.email, name: args.customer.name ?? undefined },
        customizations: { title: 'Pageora', description: args.description },
        payment_options: 'mobilemoneyghana, card',
      }),
    });
    const link = body?.data?.link;
    if (!ok || body?.status !== 'success' || !link) {
      log.error('flutterwave.initialize_failed', { status, message: body?.message });
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Please try again shortly.');
    }
    return { checkoutUrl: link };
  },

  async verify({ txRef, providerTransactionId }) {
    let path: string;
    if (providerTransactionId && /^\d{1,20}$/.test(providerTransactionId)) {
      path = `/transactions/${providerTransactionId}/verify`;
    } else {
      path = `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`;
    }
    const { ok, status, body } = await flw<{ status: string; message?: string; data?: FlwTransaction }>(path);
    if (!ok || body?.status !== 'success' || !body.data) {
      // 4xx usually means "no such transaction yet" (customer has not paid). Treat as not found.
      if (status >= 400 && status < 500) return null;
      log.error('flutterwave.verify_failed', { status, message: body?.message });
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not confirm the payment yet. Please try again shortly.');
    }
    const verified = toVerified(body.data);
    // A transaction id from the browser could belong to someone else's payment: the reference must match.
    if (verified.txRef !== txRef) {
      log.warn('flutterwave.verify_reference_mismatch', { expected: txRef });
      return null;
    }
    return verified;
  },

  authenticateWebhook(req: Request) {
    const header = req.header('verif-hash');
    if (!safeEqual(header, env().FLUTTERWAVE_WEBHOOK_HASH)) throw unauthorized('Invalid webhook signature.');
    const data = (req.body as { data?: { id?: unknown; tx_ref?: unknown } } | undefined)?.data;
    return {
      txRef: typeof data?.tx_ref === 'string' ? data.tx_ref : undefined,
      providerTransactionId: data?.id != null ? String(data.id) : undefined,
    };
  },
};
