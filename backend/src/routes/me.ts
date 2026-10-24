import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/supabase.js';
import { check, notFound } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { publicFileUrl } from '../lib/supabase.js';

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
        `granted_at, order:orders ( order_number ),
         book:books ( id, slug, title, subtitle, format, cover_path, file_path, status,
           book_authors ( position, author:authors ( display_name ) ) )`,
      )
      .eq('user_id', req.user!.id)
      .is('revoked_at', null)
      .order('granted_at', { ascending: false }),
    'library',
  ) as Record<string, any>[];
  res.json({
    items: rows
      .filter((r) => r.book)
      .map((r) => ({
        granted_at: r.granted_at,
        order_number: r.order?.order_number ?? null,
        book: {
          id: r.book.id,
          slug: r.book.slug,
          title: r.book.title,
          subtitle: r.book.subtitle,
          format: r.book.format,
          cover_url: publicFileUrl('covers', r.book.cover_path),
          // Customers keep access even if a listing is later unpublished.
          listing_available: r.book.status === 'published',
          file_available: !!r.book.file_path,
          authors: ((r.book.book_authors ?? []) as any[])
            .sort((a, b) => a.position - b.position)
            .map((ba) => ba.author?.display_name)
            .filter(Boolean),
        },
      })),
  });
});

const ORDER_COLUMNS = `id, order_number, status, currency, total_minor, created_at, paid_at,
  order_items ( book_id, title_snapshot, price_minor_snapshot, book:books ( slug, cover_path ) ),
  payments ( status, provider, created_at )`;

function mapOrder(o: Record<string, any>) {
  const payments = ((o.payments ?? []) as any[]).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return {
    order_number: o.order_number,
    status: o.status,
    currency: o.currency,
    total_minor: o.total_minor,
    created_at: o.created_at,
    paid_at: o.paid_at,
    latest_payment_status: payments[0]?.status ?? null,
    items: ((o.order_items ?? []) as any[]).map((i) => ({
      book_id: i.book_id,
      title: i.title_snapshot,
      price_minor: i.price_minor_snapshot,
      slug: i.book?.slug ?? null,
      cover_url: publicFileUrl('covers', i.book?.cover_path),
    })),
  };
}

meRouter.get('/orders', async (req, res) => {
  const rows = check(
    await db().from('orders').select(ORDER_COLUMNS).eq('user_id', req.user!.id).order('created_at', { ascending: false }).limit(100),
    'orders',
  ) as Record<string, any>[];
  res.json({ orders: rows.map(mapOrder) });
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
  res.json({ order: mapOrder(row) });
});
