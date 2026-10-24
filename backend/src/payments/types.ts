import type { Request } from 'express';

export type ProviderName = 'flutterwave' | 'mock';
export type VerifiedStatus = 'successful' | 'failed' | 'cancelled' | 'pending';

export interface InitializeArgs {
  txRef: string;
  amountMinor: number;
  currency: string;
  customer: { email: string; name?: string | null };
  redirectUrl: string;
  description: string;
}

/** A transaction state fetched directly from the provider's API (never from the browser). */
export interface VerifiedTransaction {
  txRef: string;
  providerTransactionId: string;
  status: VerifiedStatus;
  amountMinor: number;
  currency: string;
}

export interface WebhookReference {
  txRef?: string;
  providerTransactionId?: string;
}

export interface PaymentProvider {
  name: ProviderName;
  initialize(args: InitializeArgs): Promise<{ checkoutUrl: string }>;
  /** Re-fetches the transaction from the provider. Returns null if the provider has no transaction yet. */
  verify(ref: { txRef: string; providerTransactionId?: string }): Promise<VerifiedTransaction | null>;
  /** Checks webhook authenticity. Throws 401 when invalid; returns the reference to verify. */
  authenticateWebhook(req: Request): WebhookReference;
}
