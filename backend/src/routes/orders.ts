import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/supabase.js';
import { AppError, check } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { checkoutLimiter } from '../middleware/rateLimits.js';
import { env } from '../config/env.js';
import { paymentsEnabled } from '../payments/index.js';

export const ordersRouter = Router();

const ERRORS: Record<string, [number, string]> = {
  EMPTY_CART: [400, 'Your cart is empty.'],
  TOO_MANY_ITEMS: [400, 'Please buy at most 20 books at a time.'],
  BOOK_UNAVAILABLE: [409, 'One or more books are no longer available. Please review your cart.'],
  ALREADY_OWNED: [409, 'You already own one or more of these books. Check your library.'],
  FREE_BOOK: [409, 'Free books are added straight to your library: use "Get it free" on the book page.'],
  USER_NOT_FOUND: [401, 'Please sign in again.'],
};

/**
 * Creates a pending order. The browser sends only book IDs: prices and titles
 * are read from the database inside create_pending_order.
 */
ordersRouter.post('/', requireAuth, checkoutLimiter, async (req, res) => {
  const { book_ids } = z.object({ book_ids: z.array(z.string().uuid()).min(1).max(20) }).parse(req.body);
  // No orders while purchases are switched off, so nobody ends up with an order they cannot pay.
  if (!paymentsEnabled()) throw new AppError(503, 'PAYMENTS_DISABLED', 'Purchases are not open yet. Please check back soon.');
  const { data, error } = await db().rpc('create_pending_order', {
    p_user_id: req.user!.id,
    p_book_ids: book_ids,
    p_allow_demo: env().ALLOW_DEMO_PURCHASES,
  });
  if (error) {
    const code = Object.keys(ERRORS).find((k) => error.message.includes(k));
    if (code) throw new AppError(ERRORS[code][0], code, ERRORS[code][1]);
    check({ data: null, error }, 'create order');
  }
  const order = data as { id: string; order_number: string; total_minor: number; currency: string; status: string };
  const items = check(
    await db().from('order_items').select('book_id, title_snapshot, price_minor_snapshot').eq('order_id', order.id),
    'order items',
  ) as { book_id: string; title_snapshot: string; price_minor_snapshot: number }[];
  res.status(201).json({
    order: {
      order_number: order.order_number,
      status: order.status,
      currency: order.currency,
      total_minor: order.total_minor,
      items: items.map((i) => ({ book_id: i.book_id, title: i.title_snapshot, price_minor: i.price_minor_snapshot })),
    },
  });
});
