import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../../lib/supabase.js';
import { AppError, badRequest, check, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { detectFileType } from '../../lib/files.js';
import { providerByName } from '../../payments/index.js';
import { applyVerifiedTransaction } from '../../services/payments.js';
import type { ProviderName } from '../../payments/types.js';

export const adminOpsRouter = Router();
const uuid = z.string().uuid();
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

// ------------------------------------------------------------------ dashboard

adminOpsRouter.get('/stats', async (_req, res) => {
  const count = async (table: string, filter?: (q: any) => any) => {
    let q = db().from(table).select('id', { count: 'exact', head: true });
    if (filter) q = filter(q);
    const { count: c } = await q;
    return c ?? 0;
  };
  const paid = check(await db().from('orders').select('total_minor').eq('status', 'paid'), 'revenue') as { total_minor: number }[];
  const [published, drafts, pending, openSubs, openSupport, failed30d, attention] = await Promise.all([
    count('books', (q) => q.eq('status', 'published')),
    count('books', (q) => q.in('status', ['draft', 'unpublished'])),
    count('orders', (q) => q.eq('status', 'pending')),
    count('author_submissions', (q) => q.in('status', ['received', 'in_review'])),
    count('support_requests', (q) => q.neq('status', 'resolved')),
    count('orders', (q) => q.eq('status', 'failed').gte('created_at', new Date(Date.now() - 30 * 864e5).toISOString())),
    count('payment_events', (q) => q.in('outcome', ['mismatch', 'duplicate_payment_needs_review', 'paid_after_refund_needs_review'])),
  ]);
  const recent = check(
    await db().from('orders').select('order_number, email, status, total_minor, created_at').order('created_at', { ascending: false }).limit(8),
    'recent orders',
  );
  res.json({
    stats: {
      published_books: published,
      draft_books: drafts,
      paid_orders: paid.length,
      revenue_minor: paid.reduce((s, o) => s + o.total_minor, 0),
      pending_orders: pending,
      failed_orders_30d: failed30d,
      open_submissions: openSubs,
      open_support: openSupport,
      payments_needing_review: attention,
    },
    recent_orders: recent,
  });
});

// ------------------------------------------------------------------ orders

adminOpsRouter.get('/orders', async (req, res) => {
  const { status, q } = z
    .object({ status: z.enum(['pending', 'paid', 'failed', 'cancelled', 'refunded', 'all']).default('all'), q: z.string().max(80).optional() })
    .parse(req.query);
  let query = db()
    .from('orders')
    .select('id, order_number, email, status, total_minor, currency, created_at, paid_at, order_items ( title_snapshot )')
    .order('created_at', { ascending: false })
    .limit(300);
  if (status !== 'all') query = query.eq('status', status);
  if (q) {
    const term = q.replace(/[%_,()]/g, '').trim();
    if (term) query = query.or(`order_number.ilike.%${term}%,email.ilike.%${term}%`);
  }
  res.json({ orders: check(await query, 'admin orders') });
});

adminOpsRouter.get('/orders/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const order = check(
    await db()
      .from('orders')
      .select(`*, order_items ( id, book_id, title_snapshot, price_minor_snapshot, author_share_snapshot ),
        payments ( id, provider, tx_ref, provider_transaction_id, amount_minor, currency, status, failure_reason, verified_at, created_at ),
        entitlements ( book_id, granted_at, revoked_at )`)
      .eq('id', id)
      .maybeSingle(),
    'admin order',
  );
  if (!order) throw notFound('Order not found.');
  const events = check(
    await db().from('audit_log').select('action, details, created_at, actor_id').eq('entity', 'order').eq('entity_id', id).order('created_at'),
    'order audit',
  );
  res.json({ order, events });
});

/** Asks the provider again for every unpaid attempt on this order (reconciliation for missed webhooks). */
adminOpsRouter.post('/orders/:id/reverify', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const payments = check(
    await db().from('payments').select('tx_ref, provider, provider_transaction_id, status').eq('order_id', id),
    'payments',
  ) as { tx_ref: string; provider: ProviderName; provider_transaction_id: string | null; status: string }[];
  const results: { tx_ref: string; outcome: string }[] = [];
  for (const p of payments) {
    if (p.status === 'successful') continue;
    const provider = providerByName(p.provider);
    const txn = await provider.verify({ txRef: p.tx_ref, providerTransactionId: p.provider_transaction_id ?? undefined });
    results.push({ tx_ref: p.tx_ref, outcome: txn ? await applyVerifiedTransaction(provider, txn) : 'not_found_at_provider' });
  }
  await audit(req.user!.id, 'order.reverified', 'order', id, { results });
  res.json({ results });
});

/** Record a refund that was already made in the provider dashboard. Removes library access. */
adminOpsRouter.post('/orders/:id/refund', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { note } = z.object({ note: z.string().trim().min(3).max(500) }).parse(req.body);
  const { error } = await db().rpc('mark_order_refunded', { p_order_id: id, p_actor_id: req.user!.id, p_note: note });
  if (error?.message.includes('ORDER_NOT_REFUNDABLE')) throw conflict('Only paid orders can be marked as refunded.');
  check({ data: null, error }, 'refund');
  res.json({ ok: true });
});

// ------------------------------------------------------------------ submissions

adminOpsRouter.get('/submissions', async (req, res) => {
  const { status } = z
    .object({ status: z.enum(['received', 'in_review', 'info_requested', 'offered', 'declined', 'accepted', 'all']).default('all') })
    .parse(req.query);
  let q = db().from('author_submissions').select('*').order('created_at', { ascending: false }).limit(300);
  if (status !== 'all') q = q.eq('status', status);
  res.json({ submissions: check(await q, 'submissions') });
});

adminOpsRouter.patch('/submissions/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const fields = z
    .object({
      status: z.enum(['received', 'in_review', 'info_requested', 'offered', 'declined', 'accepted']).optional(),
      admin_notes: optionalText(5000),
    })
    .parse(req.body);
  check(await db().from('author_submissions').update(fields).eq('id', id), 'update submission');
  await audit(req.user!.id, 'submission.updated', 'submission', id, { status: fields.status });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ agreements & royalties

const agreementFields = z.object({
  author_id: uuid,
  book_id: uuid.nullable().optional(),
  rights_scope: z.string().trim().min(3).max(500),
  territory: z.string().trim().min(2).max(200).default('Worldwide'),
  exclusivity: z.enum(['exclusive', 'non_exclusive']).default('non_exclusive'),
  start_date: z.string().date().nullable().optional(),
  end_date: z.string().date().nullable().optional(),
  revenue_share_bps: z.number().int().min(0).max(10000),
  calculation_basis: z.enum(['gross_sale', 'net_receipts']).default('gross_sale'),
  status: z.enum(['draft', 'sent', 'signed', 'terminated']).default('draft'),
  signed_at: z.string().date().nullable().optional(),
  notes: optionalText(5000),
});

function checkAgreement(a: Partial<z.infer<typeof agreementFields>>) {
  if (a.status === 'signed' && !a.signed_at) throw badRequest('Enter the date the agreement was signed.');
  if (a.start_date && a.end_date && a.end_date < a.start_date) throw badRequest('The end date must be after the start date.');
}

adminOpsRouter.get('/agreements', async (_req, res) => {
  res.json({
    agreements: check(
      await db()
        .from('author_agreements')
        .select('*, author:authors ( display_name ), book:books ( title )')
        .order('created_at', { ascending: false }),
      'agreements',
    ),
  });
});

adminOpsRouter.post('/agreements', async (req, res) => {
  const fields = agreementFields.parse(req.body);
  checkAgreement(fields);
  const { data, error } = await db().from('author_agreements').insert(fields).select('id').single();
  if (error?.code === '23503') throw badRequest('Choose an existing author and book.');
  check({ data, error }, 'create agreement');
  await audit(req.user!.id, 'agreement.created', 'agreement', data!.id, { status: fields.status, share_bps: fields.revenue_share_bps });
  res.status(201).json({ id: data!.id });
});

adminOpsRouter.patch('/agreements/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const fields = agreementFields.partial().parse(req.body);
  const current = check(await db().from('author_agreements').select('*').eq('id', id).maybeSingle(), 'agreement');
  if (!current) throw notFound('Agreement not found.');
  checkAgreement({ ...current, ...fields });
  check(await db().from('author_agreements').update(fields).eq('id', id), 'update agreement');
  await audit(req.user!.id, 'agreement.updated', 'agreement', id, { fields: Object.keys(fields) });
  res.json({ ok: true });
});

const pdfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

adminOpsRouter.post('/agreements/:id/file', pdfUpload.single('file'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  if (!req.file) throw badRequest('Choose a PDF to upload.');
  if (detectFileType(req.file.buffer) !== 'pdf') throw badRequest('Please upload the signed agreement as a PDF.');
  const current = check(await db().from('author_agreements').select('agreement_file_path').eq('id', id).maybeSingle(), 'agreement');
  if (!current) throw notFound('Agreement not found.');
  const path = `${id}/agreement-${Date.now()}.pdf`;
  const up = await db().storage.from('agreements').upload(path, req.file.buffer, { contentType: 'application/pdf' });
  if (up.error) throw new AppError(502, 'STORAGE_ERROR', 'The upload failed. Please try again.');
  check(await db().from('author_agreements').update({ agreement_file_path: path }).eq('id', id), 'save agreement file');
  if (current.agreement_file_path) await db().storage.from('agreements').remove([current.agreement_file_path]);
  await audit(req.user!.id, 'agreement.file_uploaded', 'agreement', id);
  res.status(201).json({ ok: true });
});

adminOpsRouter.post('/agreements/:id/file-link', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const a = check(await db().from('author_agreements').select('agreement_file_path').eq('id', id).maybeSingle(), 'agreement');
  if (!a?.agreement_file_path) throw notFound('No agreement file uploaded.');
  const signed = await db().storage.from('agreements').createSignedUrl(a.agreement_file_path, 120);
  if (signed.error) throw new AppError(502, 'STORAGE_ERROR', 'Could not open the file.');
  res.json({ url: signed.data.signedUrl });
});

adminOpsRouter.get('/royalties', async (req, res) => {
  const { status } = z.object({ status: z.enum(['accrued', 'approved', 'paid', 'void', 'all']).default('all') }).parse(req.query);
  let q = db()
    .from('author_royalties')
    .select('*, author:authors ( display_name ), order_item:order_items ( title_snapshot, order:orders ( order_number, paid_at ) )')
    .order('created_at', { ascending: false })
    .limit(500);
  if (status !== 'all') q = q.eq('status', status);
  res.json({ royalties: check(await q, 'royalties') });
});

adminOpsRouter.patch('/royalties/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { status, payout_reference } = z
    .object({ status: z.enum(['accrued', 'approved', 'paid', 'void']), payout_reference: optionalText(120) })
    .parse(req.body);
  if (status === 'paid' && !payout_reference) throw badRequest('Enter the payout reference (e.g. MoMo or bank transfer ID).');
  check(
    await db()
      .from('author_royalties')
      .update({ status, payout_reference, paid_at: status === 'paid' ? new Date().toISOString() : null })
      .eq('id', id),
    'update royalty',
  );
  await audit(req.user!.id, `royalty.${status}`, 'royalty', id, { payout_reference });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ support

adminOpsRouter.get('/support', async (_req, res) => {
  res.json({
    requests: check(await db().from('support_requests').select('*').order('created_at', { ascending: false }).limit(300), 'support'),
  });
});

adminOpsRouter.patch('/support/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { status } = z.object({ status: z.enum(['open', 'in_progress', 'resolved']) }).parse(req.body);
  check(await db().from('support_requests').update({ status }).eq('id', id), 'update support');
  res.json({ ok: true });
});
