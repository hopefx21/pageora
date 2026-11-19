import { env } from '../config/env.js';
import { flutterwave } from './flutterwave.js';
import { mock } from './mock.js';
import { payswitch } from './payswitch.js';
import { paystack } from './paystack.js';
import { AppError } from '../lib/errors.js';
import type { PaymentProvider, ProviderName } from './types.js';

/** False when PAYMENT_PROVIDER=none: paid books are listed but cannot be bought yet. */
export function paymentsEnabled(): boolean {
  return env().PAYMENT_PROVIDER !== 'none';
}

export function activeProvider(): PaymentProvider {
  const name = env().PAYMENT_PROVIDER;
  if (name === 'none') throw new AppError(503, 'PAYMENTS_DISABLED', 'Purchases are not open yet. Please check back soon.');
  return providerByName(name);
}

export function providerByName(name: ProviderName): PaymentProvider {
  if (name === 'flutterwave') return flutterwave;
  if (name === 'payswitch') return payswitch;
  if (name === 'paystack') return paystack;
  if (name === 'mock') {
    if (env().NODE_ENV === 'production') throw new Error('Mock payments are disabled in production.');
    return mock;
  }
  throw new Error(`Unknown payment provider: ${name satisfies never}`);
}
