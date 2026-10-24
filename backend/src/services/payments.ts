import { db } from '../lib/supabase.js';
import { must } from '../lib/errors.js';
import { log } from '../lib/logger.js';
import { sendEmail } from '../lib/email.js';
import { formatCedis } from '../lib/money.js';
import { primaryFrontendUrl } from '../config/env.js';
import type { PaymentProvider, VerifiedTransaction } from '../payments/types.js';

export type ApplyOutcome =
  | 'paid'
  | 'duplicate'
  | 'already_successful'
  | 'mismatch'
  | 'failed'
  | 'cancelled'
  | 'pending'
  | 'unknown_reference'
  | 'duplicate_payment_needs_review'
  | 'paid_after_refund_needs_review';

/**
 * Records a provider-verified transaction. All the money-critical work happens inside one
 * Postgres function (apply_payment_result) so it is atomic, and the event key makes it idempotent:
 * the same provider transaction + status is only ever applied once.
 */
export async function applyVerifiedTransaction(provider: PaymentProvider, txn: VerifiedTransaction): Promise<ApplyOutcome> {
  const eventKey = `${provider.name}:${txn.providerTransactionId}:${txn.status}`;
  const { data, error } = await db().rpc('apply_payment_result', {
    p_provider: provider.name,
    p_tx_ref: txn.txRef,
    p_provider_transaction_id: txn.providerTransactionId,
    p_status: txn.status,
    p_amount_minor: txn.amountMinor,
    p_currency: txn.currency,
    p_event_key: eventKey,
    // Store only the verified essentials, not the full provider payload (may contain customer data).
    p_payload: { status: txn.status, amount_minor: txn.amountMinor, currency: txn.currency },
  });
  if (error) {
    log.error('payment.apply_failed', { txRef: txn.txRef, message: error.message });
    throw error;
  }
  const outcome = data as ApplyOutcome;
  log.info('payment.applied', { txRef: txn.txRef, status: txn.status, outcome });
  if (outcome === 'mismatch' || outcome.endsWith('needs_review')) {
    log.warn('payment.needs_attention', { txRef: txn.txRef, outcome });
  }
  if (outcome === 'paid') void sendOrderConfirmation(txn.txRef);
  return outcome;
}

async function sendOrderConfirmation(txRef: string) {
  try {
    const payment = must(
      await db().from('payments').select('order_id').eq('tx_ref', txRef).single(),
      'payment lookup',
    );
    const order = must(
      await db()
        .from('orders')
        .select('order_number, email, total_minor, order_items ( title_snapshot, price_minor_snapshot )')
        .eq('id', payment.order_id)
        .single(),
      'order lookup',
    );
    const lines = (order.order_items as { title_snapshot: string; price_minor_snapshot: number }[])
      .map((i) => `• ${i.title_snapshot} — ${formatCedis(i.price_minor_snapshot)}`)
      .join('\n');
    await sendEmail({
      to: order.email,
      subject: `Your Pageora order ${order.order_number} is confirmed`,
      text: `Thank you for your purchase.\n\nOrder ${order.order_number}\n${lines}\nTotal: ${formatCedis(order.total_minor)}\n\nYour books are ready in your library:\n${primaryFrontendUrl()}/library\n\nIf you need help, reply to this email or visit ${primaryFrontendUrl()}/help.`,
    });
  } catch (e) {
    log.warn('email.order_confirmation_failed', { txRef, error: (e as Error).message });
  }
}
