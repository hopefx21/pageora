import type { Request } from 'express';
import { env } from '../config/env.js';
import { unauthorized } from '../lib/errors.js';
import { hmacSha256Hex, randomCode, safeEqual } from '../lib/crypto.js';
import type { PaymentProvider, VerifiedStatus, VerifiedTransaction } from './types.js';

/*
 * DEVELOPMENT-ONLY payment provider. It imitates a hosted checkout so the full
 * purchase-to-download flow can be tested without a merchant account.
 * The server refuses to start with this provider when NODE_ENV=production.
 * Its "transactions" live in memory and vanish when the server restarts.
 */

type MockTxn = VerifiedTransaction;
const store = new Map<string, MockTxn>();

export function mockSetOutcome(txRef: string, amountMinor: number, currency: string, status: VerifiedStatus): MockTxn {
  const existing = store.get(txRef);
  const txn: MockTxn = {
    txRef,
    providerTransactionId: existing?.providerTransactionId ?? `MOCK-${randomCode(10)}`,
    status,
    amountMinor,
    currency,
  };
  store.set(txRef, txn);
  return txn;
}

export function mockSignature(rawBody: string): string {
  return hmacSha256Hex(env().MOCK_WEBHOOK_SECRET ?? '', rawBody);
}

export const mock: PaymentProvider = {
  name: 'mock',

  async initialize(args) {
    return { checkoutUrl: `${env().API_PUBLIC_URL}/api/payments/mock/checkout/${encodeURIComponent(args.txRef)}` };
  },

  async verify({ txRef }) {
    return store.get(txRef) ?? null;
  },

  authenticateWebhook(req: Request) {
    const sig = req.header('x-mock-signature');
    const raw = req.rawBody?.toString('utf8') ?? '';
    if (!sig || !safeEqual(sig, mockSignature(raw))) throw unauthorized('Invalid webhook signature.');
    const body = req.body as { tx_ref?: unknown; transaction_id?: unknown };
    return {
      txRef: typeof body?.tx_ref === 'string' ? body.tx_ref : undefined,
      providerTransactionId: typeof body?.transaction_id === 'string' ? body.transaction_id : undefined,
    };
  },
};
