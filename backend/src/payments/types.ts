import type { Request } from 'express';

export type ProviderName = 'flutterwave' | 'mock' | 'payswitch' | 'paystack';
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
  /** Optional provider-specific reference format (e.g. theTeller needs exactly 12 digits). */
  newReference?(): string;
  /** Optional: where the provider sends the customer back to (defaults to the payment status page). */
  returnUrl?(orderNumber: string): string;
  initialize(args: InitializeArgs): Promise<{ checkoutUrl: string }>;
  /** Re-fetches the transaction from the provider. Returns null if the provider has no transaction yet. */
  verify(ref: { txRef: string; providerTransactionId?: string }): Promise<VerifiedTransaction | null>;
  /** Checks webhook authenticity. Throws 401 when invalid; returns the reference to verify. */
  authenticateWebhook(req: Request): WebhookReference;
}
