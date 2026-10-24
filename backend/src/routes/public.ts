import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/supabase.js';
import { check, must, notFound } from '../lib/errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { formLimiter } from '../middleware/rateLimits.js';
import { PUBLIC_BOOK_COLUMNS, PUBLIC_BOOK_DETAIL_COLUMNS, sanitizeSearch, toDetail, toSummary } from '../services/catalogue.js';
import { randomCode } from '../lib/crypto.js';
import { sendEmail } from '../lib/email.js';
import { env } from '../config/env.js';

export const publicRouter = Router();

publicRouter.get('/health', async (_req, res) => {
  const started = Date.now();
  const { error } = await db().from('categories').select('id', { head: true, count: 'exact' });
  res.status(error ? 503 : 200).json({
    status: error ? 'degraded' : 'ok',
    database: error ? 'unreachable' : 'ok',
    payment_provider: env().PAYMENT_PROVIDER,
    latency_ms: Date.now() - started,
  });
});

publicRouter.get('/config', (_req, res) => {
  // Non-secret settings the storefront needs to show the right messages.
  res.json({
    payment_provider: env().PAYMENT_PROVIDER,
    demo_purchases_enabled: env().ALLOW_DEMO_PURCHASES,
  });
});

publicRouter.get('/categories', async (_req, res) => {
  const categories = must(
    await db().from('categories').select('id, slug, name, description, sort_order').order('sort_order'),
    'categories',
  );
  const counts = check(
    await db().from('books').select('category_id').eq('status', 'published'),
    'category counts',
  ) as { category_id: string | null }[];
  const countBy = new Map<string, number>();
  for (const b of counts) if (b.category_id) countBy.set(b.category_id, (countBy.get(b.category_id) ?? 0) + 1);
  res.json({
    categories: categories.map((c) => ({
      slug: c.slug,
      name: c.name,
      description: c.description,
      book_count: countBy.get(c.id) ?? 0,
    })),
  });
});

const listQuery = z.object({
  q: z.string().max(120).optional(),
  category: z.string().max(80).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'title']).default('newest'),
  featured: z.enum(['1', 'true']).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
});

publicRouter.get('/books', async (req, res) => {
  const p = listQuery.parse(req.query);
  let query = db().from('books').select(PUBLIC_BOOK_COLUMNS, { count: 'exact' }).eq('status', 'published');

  if (p.category) {
    const cat = check(await db().from('categories').select('id').eq('slug', p.category).maybeSingle(), 'category');
    if (!cat) return res.json({ books: [], total: 0, page: p.page, limit: p.limit });
    query = query.eq('category_id', cat.id);
  }
  if (p.featured) query = query.eq('is_featured', true);

  const q = p.q ? sanitizeSearch(p.q) : '';
  if (q) {
    // Match title/subtitle/description, plus books by authors whose name matches.
    const authors = check(
      await db().from('authors').select('id').ilike('display_name', `%${q}%`).limit(50),
      'author search',
    ) as { id: string }[];
    let authorBookIds: string[] = [];
    if (authors.length) {
      const links = check(
        await db().from('book_authors').select('book_id').in('author_id', authors.map((a) => a.id)),
        'author books',
      ) as { book_id: string }[];
      authorBookIds = links.map((l) => l.book_id);
    }
    const parts = [`title.ilike.%${q}%`, `subtitle.ilike.%${q}%`, `description.ilike.%${q}%`];
    if (authorBookIds.length) parts.push(`id.in.(${authorBookIds.join(',')})`);
    query = query.or(parts.join(','));
  }

  switch (p.sort) {
    case 'price_asc':
      query = query.order('price_minor', { ascending: true });
      break;
    case 'price_desc':
      query = query.order('price_minor', { ascending: false });
      break;
    case 'title':
      query = query.order('title', { ascending: true });
      break;
    default:
      query = query.order('published_at', { ascending: false, nullsFirst: false });
  }
  const from = (p.page - 1) * p.limit;
  const result = await query.range(from, from + p.limit - 1);
  const rows = check(result, 'books list') ?? [];
  res.json({ books: rows.map(toSummary), total: result.count ?? rows.length, page: p.page, limit: p.limit });
});

publicRouter.get('/books/:slug', async (req, res) => {
  const slug = z.string().max(120).regex(/^[a-z0-9-]+$/).safeParse(req.params.slug);
  if (!slug.success) throw notFound('Book not found.');
  const row = check(
    await db().from('books').select(PUBLIC_BOOK_DETAIL_COLUMNS).eq('slug', slug.data).eq('status', 'published').maybeSingle(),
    'book detail',
  );
  if (!row) throw notFound('Book not found.');

  let relatedRows: Record<string, unknown>[] = [];
  if (row.category_id) {
    relatedRows = check(
      await db()
        .from('books')
        .select(PUBLIC_BOOK_COLUMNS)
        .eq('status', 'published')
        .eq('category_id', row.category_id)
        .neq('id', row.id)
        .limit(4),
      'related books',
    ) ?? [];
  }
  res.json({ book: toDetail(row), related: relatedRows.map(toSummary) });
});

// ---------------------------------------------------------------- forms

const submissionSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  pen_name: z.string().trim().max(120).optional().or(z.literal('')),
  working_title: z.string().trim().min(1).max(200),
  genre: z.string().trim().max(80).optional().or(z.literal('')),
  synopsis: z.string().trim().min(50, 'Please write at least 50 characters.').max(5000),
  word_count: z.coerce.number().int().min(0).max(2_000_000).optional(),
  sample_url: z.string().trim().url().max(500).optional().or(z.literal('')),
  third_party_content: z.string().trim().max(2000).optional().or(z.literal('')),
  confirms_rights: z.literal(true, { message: 'You must confirm you hold the rights to submit this work.' }),
  // Honeypot field: real people leave it empty.
  website: z.string().max(0).optional().or(z.literal('')),
});

publicRouter.post('/submissions', formLimiter, optionalAuth, async (req, res) => {
  const s = submissionSchema.parse(req.body);
  const reference = `SUB-${randomCode(8)}`;
  check(
    await db().from('author_submissions').insert({
      reference,
      user_id: req.user?.id ?? null,
      full_name: s.full_name,
      email: s.email,
      phone: s.phone || null,
      pen_name: s.pen_name || null,
      working_title: s.working_title,
      genre: s.genre || null,
      synopsis: s.synopsis,
      word_count: s.word_count ?? null,
      sample_url: s.sample_url || null,
      third_party_content: s.third_party_content || null,
      confirms_rights: true,
    }),
    'insert submission',
  );
  void sendEmail({
    to: s.email,
    subject: `We received your submission (${reference})`,
    text: `Hello ${s.full_name},\n\nThank you for submitting "${s.working_title}" to Pageora. Your reference is ${reference}.\n\nOur team reviews every submission manually. Submitting does not transfer any rights to Pageora, and we only publish after a written agreement is signed. We will contact you at this address.`,
  });
  res.status(201).json({ reference });
});

const supportSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  topic: z.enum(['order', 'download', 'payment', 'refund', 'author', 'copyright', 'other']),
  order_number: z.string().trim().max(40).optional().or(z.literal('')),
  message: z.string().trim().min(10).max(5000),
  website: z.string().max(0).optional().or(z.literal('')),
});

publicRouter.post('/support', formLimiter, optionalAuth, async (req, res) => {
  const s = supportSchema.parse(req.body);
  check(
    await db().from('support_requests').insert({
      user_id: req.user?.id ?? null,
      name: s.name,
      email: s.email,
      topic: s.topic,
      order_number: s.order_number || null,
      message: s.message,
    }),
    'insert support',
  );
  if (env().SUPPORT_EMAIL) {
    void sendEmail({
      to: env().SUPPORT_EMAIL!,
      subject: `New support request: ${s.topic}`,
      text: `From: ${s.name} <${s.email}>\nOrder: ${s.order_number || '—'}\n\n${s.message}`,
    });
  }
  res.status(201).json({ ok: true });
});

publicRouter.post('/newsletter', formLimiter, async (req, res) => {
  const { email } = z.object({ email: z.string().trim().email().max(200) }).parse(req.body);
  const { error } = await db().from('newsletter_subscribers').insert({ email: email.toLowerCase() });
  // A duplicate address is fine: respond the same way so we don't reveal who subscribed.
  if (error && error.code !== '23505') check({ data: null, error }, 'newsletter');
  res.status(201).json({ ok: true });
});
