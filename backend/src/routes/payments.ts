import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { db } from '../lib/supabase.js';
import { AppError, check, conflict, must, notFound } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { checkoutLimiter, verifyLimiter, webhookLimiter } from '../middleware/rateLimits.js';
import { activeProvider, paymentsEnabled, providerByName } from '../payments/index.js';
import { mockSetOutcome } from '../payments/mock.js';
import { applyVerifiedTransaction } from '../services/payments.js';
import { randomCode } from '../lib/crypto.js';
import { env, paystackTestMode, primaryFrontendUrl } from '../config/env.js';
import { formatCedis } from '../lib/money.js';
import { log } from '../lib/logger.js';
import type { ProviderName } from '../payments/types.js';

export const paymentsRouter = Router();

const statusPageUrl = (orderNumber: string) => `${primaryFrontendUrl()}/checkout/status/${encodeURIComponent(orderNumber)}`;

/** Starts a payment for one of the signed-in customer's own orders. */
paymentsRouter.post('/initialize', requireAuth, checkoutLimiter, async (req, res) => {
  const { order_number } = z.object({ order_number: z.string().min(5).max(40) }).parse(req.body);
  if (!paymentsEnabled()) throw new AppError(503, 'PAYMENTS_DISABLED', 'Purchases are not open yet. Please check back soon.');
  const order = check(
    await db()
      .from('orders')
      .select('id, order_number, status, total_minor, currency, email, order_items ( title_snapshot )')
      .eq('order_number', order_number)
      .eq('user_id', req.user!.id)
      .maybeSingle(),
    'order',
  );
  if (!order) throw notFound('Order not found.');
  if (order.status === 'paid') throw conflict('This order is already paid.', 'ALREADY_PAID');
  if (order.status === 'refunded') throw conflict('This order was refunded. Please start a new order.', 'REFUNDED');

  // Retrying after a failed/cancelled attempt puts the order back to pending.
  if (order.status !== 'pending') {
    check(await db().from('orders').update({ status: 'pending' }).eq('id', order.id).in('status', ['failed', 'cancelled']), 'reopen order');
  }

  const provider = activeProvider();
  const isTest = provider.name === 'mock' || (provider.name === 'paystack' && paystackTestMode());
  // Paystack test keys on the live site: only listed accounts may buy (test cards would otherwise unlock paid books).
  if (provider.name === 'paystack' && isTest && env().NODE_ENV === 'production') {
    const allowed = (env().PAYSTACK_TEST_BUYERS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (!allowed.includes(order.email.toLowerCase())) {
      throw new AppError(503, 'PAYMENTS_DISABLED', 'Purchases are not open yet. Please check back soon.');
    }
  }
  const txRef = provider.newReference ? provider.newReference() : `PGT-${randomCode(14)}`;
  check(
    await db().from('payments').insert({
      order_id: order.id,
      provider: provider.name,
      tx_ref: txRef,
      amount_minor: order.total_minor,
      currency: order.currency,
      status: 'initialized',
      is_test: isTest,
    }),
    'create payment',
  );

  const titles = (order.order_items as { title_snapshot: string }[]).map((i) => i.title_snapshot);
  const description = titles.length === 1 ? titles[0] : `${titles.length} ebooks`;
  const { checkoutUrl } = await provider.initialize({
    txRef,
    amountMinor: order.total_minor,
    currency: order.currency,
    customer: { email: order.email, name: req.user!.displayName },
    redirectUrl: provider.returnUrl ? provider.returnUrl(order.order_number) : statusPageUrl(order.order_number),
    description: `${description} (${formatCedis(order.total_minor)})`.slice(0, 200),
  });
  check(await db().from('payments').update({ checkout_url: checkoutUrl }).eq('tx_ref', txRef), 'save checkout url');
  res.status(201).json({ checkout_url: checkoutUrl, tx_ref: txRef, provider: provider.name });
});

/**
 * Called by the payment status page after the customer returns from checkout.
 * It never trusts the redirect: it asks the provider directly, then applies the result idempotently.
 */
paymentsRouter.post('/verify', requireAuth, verifyLimiter, async (req, res) => {
  const body = z
    .object({
      order_number: z.string().min(5).max(40),
      transaction_id: z.string().max(40).optional(),
    })
    .parse(req.body);
  const order = check(
    await db()
      .from('orders')
      .select('id, order_number, status, payments ( tx_ref, provider, status, created_at )')
      .eq('order_number', body.order_number)
      .eq('user_id', req.user!.id)
      .maybeSingle(),
    'order',
  );
  if (!order) throw notFound('Order not found.');

  const payments = (order.payments as { tx_ref: string; provider: ProviderName; status: string; created_at: string }[]).sort(
    (a, b) => (a.created_at < b.created_at ? 1 : -1),
  );
  const latest = payments[0];
  let orderStatus: string = order.status;
  if (latest && order.status !== 'paid' && order.status !== 'refunded') {
    // The payment's provider may be unavailable here (e.g. an old test payment on a production server):
    // then we report the stored status instead of verifying.
    let provider = null;
    try { provider = providerByName(latest.provider); } catch { provider = null; }
    const txn = provider ? await provider.verify({ txRef: latest.tx_ref, providerTransactionId: body.transaction_id }) : null;
    if (provider && txn) {
      await applyVerifiedTransaction(provider, txn);
      const fresh = must(await db().from('orders').select('status').eq('id', order.id).single(), 'order status');
      orderStatus = fresh.status;
    }
  }
  const latestPayment = check(
    await db().from('payments').select('status').eq('order_id', order.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    'payment status',
  );
  res.json({ order_number: order.order_number, status: orderStatus, payment_status: latestPayment?.status ?? null });
});

/** Provider webhook. Authenticated by the provider's signature, then re-verified via the provider API. */
async function handleWebhook(providerName: ProviderName, req: Request, res: Response) {
  const provider = providerByName(providerName);
  const ref = provider.authenticateWebhook(req); // throws 401 if the signature is wrong
  if (!ref.txRef && !ref.providerTransactionId) {
    return res.status(200).json({ received: true, ignored: 'no reference' });
  }
  if (!ref.txRef) return res.status(200).json({ received: true, ignored: 'no tx_ref' });

  const payment = check(
    await db().from('payments').select('tx_ref').eq('tx_ref', ref.txRef).eq('provider', providerName).maybeSingle(),
    'payment lookup',
  );
  if (!payment) {
    log.warn('webhook.unknown_reference', { provider: providerName });
    return res.status(200).json({ received: true, ignored: 'unknown reference' });
  }

  const txn = await provider.verify({ txRef: ref.txRef, providerTransactionId: ref.providerTransactionId });
  if (!txn) return res.status(200).json({ received: true, ignored: 'not verifiable yet' });
  const outcome = await applyVerifiedTransaction(provider, txn);
  res.status(200).json({ received: true, outcome });
}

paymentsRouter.post('/webhook/flutterwave', webhookLimiter, (req, res) => handleWebhook('flutterwave', req, res));
paymentsRouter.post('/webhook/paystack', webhookLimiter, (req, res) => handleWebhook('paystack', req, res));

/**
 * theTeller sends the customer back here (GET with query parameters, or a form POST) after checkout.
 * Nothing in the request is trusted: we only use the reference to find the order, start a server-side
 * check with theTeller, and send the customer on to the payment status page, which checks again.
 */
async function payswitchReturn(req: Request, res: Response) {
  const raw = (req.query.transaction_id ?? (req.body as Record<string, unknown> | undefined)?.transaction_id) as unknown;
  const txRef = typeof raw === 'string' && /^\d{12}$/.test(raw) ? raw : null;
  const fallback = `${primaryFrontendUrl()}/account/orders`;
  if (!txRef) return res.redirect(303, fallback);
  const payment = check(
    await db().from('payments').select('tx_ref, status, order:orders ( order_number )').eq('tx_ref', txRef).eq('provider', 'payswitch').maybeSingle(),
    'payment lookup',
  ) as { tx_ref: string; status: string; order: { order_number: string } | null } | null;
  if (!payment?.order) return res.redirect(303, fallback);
  if (payment.status === 'initialized' || payment.status === 'pending') {
    void (async () => {
      try {
        const provider = providerByName('payswitch');
        const txn = await provider.verify({ txRef });
        if (txn) await applyVerifiedTransaction(provider, txn);
      } catch (e) {
        log.warn('payswitch.return_check_failed', { message: (e as Error).message });
      }
    })();
  }
  res.redirect(303, statusPageUrl(payment.order.order_number));
}
paymentsRouter.get('/return/payswitch', verifyLimiter, payswitchReturn);
paymentsRouter.post('/return/payswitch', verifyLimiter, payswitchReturn);

// ------------------------------------------------------------------
// Development-only mock checkout. These routes do not exist in production.
// ------------------------------------------------------------------
if (env().PAYMENT_PROVIDER === 'mock' && env().NODE_ENV !== 'production') {
  paymentsRouter.post('/webhook/mock', webhookLimiter, (req, res) => handleWebhook('mock', req, res));

  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  paymentsRouter.get('/mock/checkout/:txRef', async (req, res) => {
    const payment = check(
      await db()
        .from('payments')
        .select('tx_ref, amount_minor, currency, status, order:orders ( order_number )')
        .eq('tx_ref', req.params.txRef)
        .eq('provider', 'mock')
        .maybeSingle(),
      'mock payment',
    ) as Record<string, any> | null;
    if (!payment) throw notFound('Unknown test payment.');
    const action = `/api/payments/mock/checkout/${encodeURIComponent(payment.tx_ref)}`;
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${primaryFrontendUrl()}; frame-ancestors 'none'`,
    );
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test checkout — not a real payment</title>
<style>body{font-family:system-ui,sans-serif;background:#F5F0E6;color:#171714;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px}
main{background:#fff;border:1px solid #E5DED1;border-radius:12px;padding:28px;max-width:420px;width:100%}
.warn{background:#FFF3CD;border:1px solid #E0C36A;padding:10px 12px;border-radius:8px;font-size:14px}
button{display:block;width:100%;padding:12px;margin-top:10px;border-radius:8px;border:1px solid #171714;font-size:15px;cursor:pointer;background:#fff}
button.pay{background:#171714;color:#F5F0E6}</style></head><body><main>
<p class="warn"><strong>Development test checkout.</strong> No money moves. This page only exists when the server runs with the mock provider.</p>
<h1 style="font-size:20px">Order ${esc(payment.order?.order_number ?? '')}</h1>
<p>Amount: <strong>${esc(formatCedis(payment.amount_minor))}</strong></p>
<form method="post" action="${action}">
<button class="pay" name="outcome" value="successful">Simulate successful payment</button>
<button name="outcome" value="failed">Simulate failed payment</button>
<button name="outcome" value="cancelled">Cancel</button>
</form></main></body></html>`);
  });

  paymentsRouter.post('/mock/checkout/:txRef', async (req, res) => {
    const { outcome } = z.object({ outcome: z.enum(['successful', 'failed', 'cancelled']) }).parse(req.body);
    const payment = check(
      await db()
        .from('payments')
        .select('tx_ref, amount_minor, currency, order:orders ( order_number )')
        .eq('tx_ref', req.params.txRef)
        .eq('provider', 'mock')
        .maybeSingle(),
      'mock payment',
    ) as Record<string, any> | null;
    if (!payment) throw notFound('Unknown test payment.');
    const txn = mockSetOutcome(payment.tx_ref, payment.amount_minor, payment.currency, outcome);
    // Simulates the provider calling our webhook.
    await applyVerifiedTransaction(providerByName('mock'), txn);
    const url = new URL(statusPageUrl(payment.order.order_number));
    url.searchParams.set('status', outcome);
    url.searchParams.set('tx_ref', txn.txRef);
    url.searchParams.set('transaction_id', txn.providerTransactionId);
    res.redirect(303, url.toString());
  });

  // Test-only helper for scripts: set the mock provider's view of a transaction without applying it.
  paymentsRouter.post('/mock/set-outcome', (req, res) => {
    const s = z
      .object({
        tx_ref: z.string(),
        amount_minor: z.number().int().positive(),
        currency: z.string().length(3),
        status: z.enum(['successful', 'failed', 'cancelled', 'pending']),
        secret: z.string(),
      })
      .parse(req.body);
    if (s.secret !== env().MOCK_WEBHOOK_SECRET) throw new AppError(401, 'UNAUTHORIZED', 'Bad secret.');
    const txn = mockSetOutcome(s.tx_ref, s.amount_minor, s.currency, s.status);
    res.json({ transaction_id: txn.providerTransactionId });
  });
}
