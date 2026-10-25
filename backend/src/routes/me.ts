import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/supabase.js';
import { check, notFound } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../lib/errors.js';
import { checkoutLimiter } from '../middleware/rateLimits.js';
import { assetUrl, BUYER_LINK_SECONDS, type AssetLocation } from '../services/bookAssets.js';

/** Cover for a book this customer owns or ordered: public URL, or a 1-hour private link if the book is no longer published. */
const buyerCover = (book: Record<string, any> | null | undefined) =>
  assetUrl('cover', book?.cover_path, (book?.assets_location ?? 'public') as AssetLocation, BUYER_LINK_SECONDS);

export const meRouter = Router();
meRouter.use(requireAuth);

meRouter.get('/', (req, res) => {
  const u = req.user!;
  res.json({ user: { id: u.id, email: u.email, role: u.role, display_name: u.displayName } });
});

meRouter.patch('/', async (req, res) => {
  const { display_name } = z.object({ display_name: z.string().trim().min(1).max(80) }).parse(req.body);
  check(await db().from('profiles').update({ display_name }).eq('id', req.user!.id), 'update profile');
  res.json({ ok: true });
});

meRouter.get('/library', async (req, res) => {
  const rows = check(
    await db()
      .from('entitlements')
      .select(
        `granted_at, source, order:orders ( order_number ),
         book:books ( id, slug, title, subtitle, format, cover_path, assets_location, file_path, status,
           book_authors ( position, author:authors ( display_name ) ) )`,
      )
      .eq('user_id', req.user!.id)
      .is('revoked_at', null)
      .order('granted_at', { ascending: false }),
    'library',
  ) as Record<string, any>[];
  res.json({
    items: await Promise.all(rows
      .filter((r) => r.book)
      .map(async (r) => ({
        granted_at: r.granted_at,
        // 'free' = claimed without payment; 'purchase' = bought.
        source: r.source,
        order_number: r.order?.order_number ?? null,
        book: {
          id: r.book.id,
          slug: r.book.slug,
          title: r.book.title,
          subtitle: r.book.subtitle,
          format: r.book.format,
          cover_url: await buyerCover(r.book),
          // Customers keep access even if a listing is later unpublished.
          listing_available: r.book.status === 'published',
          file_available: !!r.book.file_path,
          authors: ((r.book.book_authors ?? []) as any[])
            .sort((a, b) => a.position - b.position)
            .map((ba) => ba.author?.display_name)
            .filter(Boolean),
        },
      }))),
  });
});

const ORDER_COLUMNS = `id, order_number, status, currency, total_minor, created_at, paid_at, is_test,
  order_items ( book_id, title_snapshot, price_minor_snapshot, book:books ( slug, status, cover_path, assets_location ) ),
  payments ( status, provider, created_at )`;

async function mapOrder(o: Record<string, any>) {
  const payments = ((o.payments ?? []) as any[]).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return {
    order_number: o.order_number,
    status: o.status,
    currency: o.currency,
    total_minor: o.total_minor,
    created_at: o.created_at,
    paid_at: o.paid_at,
    // A test (mock) payment: no real money was received.
    is_test: !!o.is_test,
    latest_payment_status: payments[0]?.status ?? null,
    items: await Promise.all(((o.order_items ?? []) as any[]).map(async (i) => ({
      book_id: i.book_id,
      title: i.title_snapshot,
      price_minor: i.price_minor_snapshot,
      // Only link to the store page while the book is listed.
      slug: i.book?.status === 'published' ? i.book.slug : null,
      cover_url: await buyerCover(i.book),
    }))),
  };
}

/** Adds a FREE published book to the reader's library. No order or payment is created. */
meRouter.post('/library/:bookId/claim', checkoutLimiter, async (req, res) => {
  const bookId = z.string().uuid().safeParse(req.params.bookId);
  if (!bookId.success) throw notFound('Book not found.');
  const { data, error } = await db().rpc('claim_free_book', { p_user_id: req.user!.id, p_book_id: bookId.data });
  if (error?.message.includes('NOT_FREE')) throw new AppError(409, 'NOT_FREE', 'This book is not free. Buy it to add it to your library.');
  if (error?.message.includes('BOOK_UNAVAILABLE')) throw notFound('Book not found.');
  check({ data, error }, 'claim free book');
  // The database function records the claim in the audit log.
  res.status(data === 'added' ? 201 : 200).json({ result: data });
});

meRouter.get('/orders', async (req, res) => {
  const rows = check(
    await db().from('orders').select(ORDER_COLUMNS).eq('user_id', req.user!.id).order('created_at', { ascending: false }).limit(100),
    'orders',
  ) as Record<string, any>[];
  res.json({ orders: await Promise.all(rows.map(mapOrder)) });
});

meRouter.get('/orders/:orderNumber', async (req, res) => {
  const row = check(
    await db()
      .from('orders')
      .select(ORDER_COLUMNS)
      .eq('order_number', String(req.params.orderNumber).slice(0, 40))
      // Ownership check: another customer's order number simply isn't found.
      .eq('user_id', req.user!.id)
      .maybeSingle(),
    'order',
  );
  if (!row) throw notFound('Order not found.');
  res.json({ order: await mapOrder(row) });
});
