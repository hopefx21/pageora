import { env } from '../config/env.js';
import { flutterwave } from './flutterwave.js';
import { mock } from './mock.js';
import type { PaymentProvider, ProviderName } from './types.js';

export function activeProvider(): PaymentProvider {
  return providerByName(env().PAYMENT_PROVIDER);
}

export function providerByName(name: ProviderName): PaymentProvider {
  if (name === 'flutterwave') return flutterwave;
  if (name === 'mock') {
    if (env().NODE_ENV === 'production') throw new Error('Mock payments are disabled in production.');
    return mock;
  }
  throw new Error(`Unknown payment provider: ${name satisfies never}`);
}
