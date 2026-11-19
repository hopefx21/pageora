import { db } from '../lib/supabase.js';
import { log } from '../lib/logger.js';
import { env } from '../config/env.js';
import { providerByName } from '../payments/index.js';
import { applyVerifiedTransaction } from './payments.js';
import type { PaymentProvider } from '../payments/types.js';

/*
 * Background check for waiting payments. theTeller documents no server notification, so a customer who
 * pays and then closes the browser would otherwise never be confirmed. Every few minutes we ask the
 * provider about recent payments that are still waiting and apply the verified result (idempotently,
 * through the same database function as everything else).
 *
 * A payment the provider still has no record of after ABANDON_AFTER_HOURS is marked cancelled
 * (the customer never paid). If money does arrive later, the database function still honours it.
 */

export const RECONCILE_EVERY_MS = 5 * 60 * 1000;
export const ABANDON_AFTER_HOURS = 48;
const LOOK_BACK_DAYS = 7;
const BATCH = 50;

interface WaitingPayment {
  tx_ref: string;
  amount_minor: number;
  currency: string;
  created_at: string;
}

export interface ReconcileSummary {
  checked: number;
  applied: number;
  abandoned: number;
  errors: number;
}

export async function reconcileWaitingPayments(provider: PaymentProvider, now = new Date()): Promise<ReconcileSummary> {
  const since = new Date(now.getTime() - LOOK_BACK_DAYS * 86_400_000).toISOString();
  const { data, error } = await db()
    .from('payments')
    .select('tx_ref, amount_minor, currency, created_at')
    .eq('provider', provider.name)
    .in('status', ['initialized', 'pending'])
    .gte('created_at', since)
    .order('created_at', { ascending: true })
    .limit(BATCH);
  if (error) throw new Error(`reconcile lookup: ${error.message}`);

  const summary: ReconcileSummary = { checked: 0, applied: 0, abandoned: 0, errors: 0 };
  for (const p of (data ?? []) as WaitingPayment[]) {
    summary.checked++;
    try {
      const txn = await provider.verify({ txRef: p.tx_ref });
      if (txn) {
        if (txn.status !== 'pending') {
          await applyVerifiedTransaction(provider, txn);
          summary.applied++;
        }
        continue;
      }
      const ageHours = (now.getTime() - new Date(p.created_at).getTime()) / 3_600_000;
      if (ageHours >= ABANDON_AFTER_HOURS) {
        await applyVerifiedTransaction(provider, {
          txRef: p.tx_ref,
          providerTransactionId: p.tx_ref,
          status: 'cancelled',
          amountMinor: p.amount_minor,
          currency: p.currency,
        });
        summary.abandoned++;
      }
    } catch (e) {
      summary.errors++;
      log.warn('reconcile.check_failed', { provider: provider.name, message: (e as Error).message });
    }
  }
  if (summary.checked) log.info('reconcile.done', { provider: provider.name, ...summary });
  return summary;
}

/** Starts the background check when the active provider has no server notifications (PaySwitch). */
export function startReconciler(): (() => void) | null {
  if (env().PAYMENT_PROVIDER !== 'payswitch') return null;
  const provider = providerByName('payswitch');
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await reconcileWaitingPayments(provider);
    } catch (e) {
      log.warn('reconcile.failed', { message: (e as Error).message });
    } finally {
      running = false;
    }
  };
  const first = setTimeout(() => void tick(), 30_000);
  const timer = setInterval(() => void tick(), RECONCILE_EVERY_MS);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
