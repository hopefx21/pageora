import { randomInt } from 'node:crypto';
import { env } from '../config/env.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { toMinor } from '../lib/money.js';
import { log } from '../lib/logger.js';
import type { PaymentProvider, VerifiedStatus, VerifiedTransaction } from './types.js';

/*
 * PaySwitch theTeller, Standard Checkout (hosted payment page), as documented at
 * https://theteller.net/documentation:
 * - Start:   POST {checkout base}/initiate   Basic auth (API user : API key)
 *            body { merchant_id, transaction_id (12 digits), desc, amount (12-digit pesewas), redirect_url, email }
 *            -> { status: "success", code: 200, token, checkout_url }
 * - Status:  GET {api base}/v1.1/users/transactions/{transaction_id}/status   header Merchant-Id
 *            -> { code, status, reason, transaction_id, r_switch, subscriber_number, amount }
 * - Return:  the customer is sent back to redirect_url with code/status/reason/transaction_id appended.
 *            That is only a hint: the result is always re-fetched from the status endpoint.
 * theTeller documents no server-to-server notification, so waiting payments are also rechecked in the
 * background (services/reconcile.ts). Card details are entered on theTeller's page, never on Pageora.
 */

/** Codes theTeller documents as a final failure of the attempt. */
const FAILED_CODES = new Set(['100', '101', '102', '103', '104', '105', '107', '114']);

export interface TellerStatus {
  code?: string | number;
  status?: string;
  reason?: string;
  transaction_id?: string | number;
  amount?: string | number;
}

/** 12-digit, zero-padded amount in pesewas: 2500 -> "000000002500" (GH₵25.00). */
export function tellerAmount(minor: number): string {
  if (!Number.isInteger(minor) || minor <= 0 || minor > 999_999_999_999) throw new Error('Invalid amount');
  return String(minor).padStart(12, '0');
}

/** Random 12-digit reference (theTeller requires exactly 12 digits). Uniqueness is enforced by the database. */
export function tellerReference(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0') + String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function mapTellerStatus(t: TellerStatus): VerifiedStatus {
  const code = String(t.code ?? '').trim();
  const status = String(t.status ?? '').trim().toLowerCase();
  if (code === '000' && (status === 'approved' || status === 'successful' || status === 'success')) return 'successful';
  if (FAILED_CODES.has(code) || status === 'declined' || status === 'failed') return 'failed';
  return 'pending'; // e.g. 111 "payment request sent", or anything not documented: never guess a failure
}

/** Converts theTeller's status response into our verified form, or null if it is not for this reference. */
export function toVerifiedTeller(txRef: string, t: TellerStatus): VerifiedTransaction | null {
  if (String(t.transaction_id ?? '') !== txRef) return null;
  const status = mapTellerStatus(t);
  return {
    txRef,
    providerTransactionId: txRef,
    status,
    // The documented sample returns the amount in cedis (e.g. 1 for GH₵1.00). Confirm in test mode before go-live.
    amountMinor: t.amount == null || t.amount === '' ? NaN : toMinor(t.amount),
    // theTeller's status response has no currency field; Pageora's merchant account charges in GHS only.
    currency: 'GHS',
  };
}

function basicAuth(): string {
  return `Basic ${Buffer.from(`${env().PAYSWITCH_API_USER}:${env().PAYSWITCH_API_KEY}`).toString('base64')}`;
}

async function readJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const payswitch: PaymentProvider = {
  name: 'payswitch',

  newReference: tellerReference,

  returnUrl: () => `${env().API_PUBLIC_URL.replace(/\/$/, '')}/api/payments/return/payswitch`,

  async initialize(args) {
    if (args.currency !== 'GHS') throw new AppError(400, 'UNSUPPORTED_CURRENCY', 'Only Ghana cedi payments are supported.');
    let res: Response;
    try {
      res = await fetch(`${env().PAYSWITCH_CHECKOUT_BASE!.replace(/\/$/, '')}/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: basicAuth(), 'Cache-Control': 'no-cache' },
        body: JSON.stringify({
          merchant_id: env().PAYSWITCH_MERCHANT_ID,
          transaction_id: args.txRef,
          desc: args.description.slice(0, 100),
          amount: tellerAmount(args.amountMinor),
          redirect_url: args.redirectUrl,
          email: args.customer.email,
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      log.error('payswitch.initialize_unreachable', { message: (e as Error).message });
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Please try again shortly.');
    }
    const body = await readJson<{ status?: string; code?: string | number; reason?: string; checkout_url?: string }>(res);
    const url = body?.checkout_url;
    let trusted = false;
    try {
      const u = new URL(url ?? '');
      trusted = u.protocol === 'https:' && (u.hostname === 'theteller.net' || u.hostname.endsWith('.theteller.net'));
    } catch {
      trusted = false;
    }
    if (!res.ok || String(body?.status).toLowerCase() !== 'success' || !trusted) {
      log.error('payswitch.initialize_failed', { httpStatus: res.status, code: body?.code, reason: body?.reason });
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Please try again shortly.');
    }
    return { checkoutUrl: url! };
  },

  async verify({ txRef }) {
    if (!/^\d{12}$/.test(txRef)) return null;
    let res: Response;
    try {
      res = await fetch(`${env().PAYSWITCH_API_BASE!.replace(/\/$/, '')}/v1.1/users/transactions/${txRef}/status`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json', 'Merchant-Id': env().PAYSWITCH_MERCHANT_ID!, 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      log.error('payswitch.verify_unreachable', { message: (e as Error).message });
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not confirm the payment yet. Please try again shortly.');
    }
    const body = await readJson<TellerStatus>(res);
    if (!res.ok || !body) {
      // 4xx: theTeller has no such transaction (yet), e.g. the customer never paid.
      if (res.status >= 400 && res.status < 500) return null;
      log.error('payswitch.verify_failed', { httpStatus: res.status });
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not confirm the payment yet. Please try again shortly.');
    }
    const verified = toVerifiedTeller(txRef, body);
    if (!verified) {
      log.warn('payswitch.verify_reference_mismatch', { code: body.code });
      return null;
    }
    return verified;
  },

  authenticateWebhook() {
    // theTeller documents no signed server notification, so no webhook is accepted.
    throw unauthorized('Webhooks are not supported for this provider.');
  },
};
