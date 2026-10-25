import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../../lib/supabase.js';
import { AppError, badRequest, check, conflict, must, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { detectFileType, MIME, type DetectedType } from '../../lib/files.js';
import { inspectFile } from '../../lib/inspect.js';
import { PUBLIC_BOOK_DETAIL_COLUMNS, toDetail } from '../../services/catalogue.js';
import { ADMIN_LINK_SECONDS, assetUrl, bucketFor, moveBookAssets, requiredLocation, type AssetLocation } from '../../services/bookAssets.js';

export const adminCatalogueRouter = Router();

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens.');
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const uuid = z.string().uuid();

function dbConflict(error: { code?: string; message: string } | null, what: string) {
  if (error?.code === '23505') throw conflict(`That ${what} slug is already in use.`, 'DUPLICATE');
  if (error?.code === '23503') throw conflict(`This ${what} is still in use and cannot be removed.`, 'IN_USE');
  if (error?.code === '23514') throw badRequest(`Some ${what} values are not allowed.`, 'CONSTRAINT');
}

// ------------------------------------------------------------------ books

const ADMIN_BOOK_COLUMNS = `*, category:categories ( id, slug, name ),
  book_authors ( credit, position, author:authors ( id, slug, display_name ) )`;

async function mapAdminBook(b: Record<string, any>) {
  const { book_authors, ...rest } = b;
  const loc = (b.assets_location ?? 'public') as AssetLocation;
  return {
    ...rest,
    // Private covers/previews are shown to admins through short-lived links.
    cover_url: await assetUrl('cover', b.cover_path, loc, ADMIN_LINK_SECONDS),
    preview_url: await assetUrl('preview', b.preview_path, loc, ADMIN_LINK_SECONDS),
    // True when the files are not where the book's status requires (e.g. hidden book, public files).
    assets_need_sync: loc !== requiredLocation(b.status),
    has_file: !!b.file_path,
    file_name: b.file_path ? String(b.file_path).split('/').pop() : null,
    authors: ((book_authors ?? []) as any[])
      .sort((a, c) => a.position - c.position)
      .map((ba) => ({ id: ba.author?.id, slug: ba.author?.slug, name: ba.author?.display_name, credit: ba.credit })),
  };
}

adminCatalogueRouter.get('/books', async (req, res) => {
  const { status, q } = z
    .object({ status: z.enum(['draft', 'published', 'unpublished', 'archived', 'all']).default('all'), q: z.string().max(80).optional() })
    .parse(req.query);
  let query = db().from('books').select(ADMIN_BOOK_COLUMNS).order('updated_at', { ascending: false }).limit(500);
  if (status !== 'all') query = query.eq('status', status);
  if (q) query = query.ilike('title', `%${q.replace(/[%_]/g, '')}%`);
  const rows = check(await query, 'admin books') as Record<string, any>[];
  res.json({ books: await Promise.all(rows.map(mapAdminBook)) });
});

/** Shows any book (including drafts) exactly as its public page would, for checking before publishing. */
adminCatalogueRouter.get('/books/:id/preview', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const row = check(await db().from('books').select(`${PUBLIC_BOOK_DETAIL_COLUMNS}, status, assets_location`).eq('id', id).maybeSingle(), 'preview') as Record<string, any> | null;
  if (!row) throw notFound('Book not found.');
  const book = toDetail(row);
  if (row.assets_location === 'private') {
    book.cover_url = await assetUrl('cover', row.cover_path, 'private', ADMIN_LINK_SECONDS);
    book.preview_url = await assetUrl('preview', row.preview_path, 'private', ADMIN_LINK_SECONDS);
  }
  res.json({ book, status: row.status, related: [] });
});

adminCatalogueRouter.get('/books/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const row = check(await db().from('books').select(ADMIN_BOOK_COLUMNS).eq('id', id).maybeSingle(), 'admin book');
  if (!row) throw notFound('Book not found.');
  res.json({ book: await mapAdminBook(row) });
});

export const bookFields = z.object({
  slug,
  title: z.string().trim().min(1).max(200),
  subtitle: optionalText(250),
  description: optionalText(10000),
  contents: optionalText(5000),
  category_id: uuid.nullable().optional(),
  price_minor: z.number().int().min(0).max(10_000_000),
  // No .default() in these schemas: they are also used for partial edits, where a default
  // would silently overwrite fields the admin didn't send. The database supplies defaults on insert.
  format: z.enum(['PDF', 'EPUB', 'PDF & EPUB']).optional(),
  page_count: z.number().int().positive().max(20000).nullable().optional(),
  language: z.string().trim().min(2).max(40).optional(),
  isbn: optionalText(20),
  is_featured: z.boolean().optional(),
  rights_cleared: z.boolean().optional(),
  rights_notes: optionalText(2000),
  copyright_holder: optionalText(200),
  source: z.enum(['house', 'partner']).optional(),
  access_type: z.enum(['paid', 'free']).optional(),
  author_ids: z.array(uuid).max(10).optional(),
});

async function setAuthors(bookId: string, authorIds: string[]) {
  check(await db().from('book_authors').delete().eq('book_id', bookId), 'clear authors');
  if (authorIds.length) {
    const { error } = await db()
      .from('book_authors')
      .insert([...new Set(authorIds)].map((author_id, position) => ({ book_id: bookId, author_id, position })));
    if (error) throw badRequest('One of the selected authors does not exist.');
  }
}

adminCatalogueRouter.post('/books', async (req, res) => {
  const { author_ids, ...fields } = bookFields.parse(req.body);
  const { data, error } = await db().from('books').insert({ ...fields, status: 'draft' }).select('id').single();
  dbConflict(error, 'book');
  check({ data, error }, 'create book');
  await setAuthors(data!.id, author_ids ?? []);
  await audit(req.user!.id, 'book.created', 'book', data!.id, { title: fields.title });
  res.status(201).json({ id: data!.id });
});

adminCatalogueRouter.patch('/books/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { author_ids, ...fields } = bookFields.partial().parse(req.body);
  if (Object.keys(fields).length) {
    const { error } = await db().from('books').update(fields).eq('id', id);
    dbConflict(error, 'book');
    if (error?.code === '23514') throw badRequest('Not allowed: a free book must have no price, and a published book needs a price (if paid), cover, ebook file, copyright owner and rights clearance.');
    check({ data: null, error }, 'update book');
  }
  if (author_ids) await setAuthors(id, author_ids);
  await audit(req.user!.id, 'book.updated', 'book', id, { fields: Object.keys(fields), authors: !!author_ids });
  res.json({ ok: true });
});

/** Explicit publish / unpublish / archive action, with readable reasons when publishing is blocked. */
adminCatalogueRouter.post('/books/:id/status', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { status } = z.object({ status: z.enum(['draft', 'published', 'unpublished', 'archived']) }).parse(req.body);
  const book = check(
    await db().from('books').select('id, title, status, price_minor, access_type, cover_path, preview_path, assets_location, file_path, rights_cleared, copyright_holder, description, category_id, published_at, book_authors ( author_id )').eq('id', id).maybeSingle(),
    'book',
  );
  if (!book) throw notFound('Book not found.');
  if (status === 'published') {
    const missing: string[] = [];
    if (!book.cover_path) missing.push('a cover image');
    if (!book.file_path) missing.push('the private ebook file');
    if (book.access_type === 'paid' && !(book.price_minor > 0)) missing.push('a price above GH₵0');
    if (book.access_type === 'free' && book.price_minor !== 0) missing.push('a price of GH₵0 (it is marked free)');
    if (!book.copyright_holder) missing.push('the copyright owner');
    if (!book.rights_cleared) missing.push('rights clearance confirmation');
    if (!book.description) missing.push('a description');
    if (!book.category_id) missing.push('a category');
    if (!(book.book_authors as unknown[]).length) missing.push('at least one author');
    if (missing.length) throw new AppError(422, 'NOT_READY', `Before publishing, add ${missing.join(', ')}.`, { missing });
  }
  // Publishing: make the cover/preview public FIRST. If that fails, the book stays unpublished.
  if (status === 'published') {
    const moved = await moveBookAssets(book as any, 'public');
    if (!moved.ok) throw new AppError(502, 'ASSET_MOVE_FAILED', 'Could not make the cover and preview public, so the book was not published. Please try again.');
    if (moved.moved.length) await audit(req.user!.id, 'book.assets_restored', 'book', id, { moved: moved.moved });
  }
  check(
    await db()
      .from('books')
      .update({ status, published_at: status === 'published' ? book.published_at ?? new Date().toISOString() : book.published_at })
      .eq('id', id),
    'set status',
  );
  // Hiding: the book is already out of the store; now take its cover/preview out of public storage.
  let assets: { ok: boolean; warning?: string } = { ok: true };
  if (status !== 'published') {
    const moved = await moveBookAssets(book as any, 'private');
    if (!moved.ok) {
      assets = { ok: false, warning: 'The book is hidden from the store, but its cover and preview could not be made private yet. Use "Make files private" to try again.' };
      await audit(req.user!.id, 'book.assets_withdraw_failed', 'book', id, { failed: moved.failed });
    } else if (moved.moved.length) {
      await audit(req.user!.id, 'book.assets_withdrawn', 'book', id, { moved: moved.moved });
    }
  }
  await audit(req.user!.id, `book.${status}`, 'book', id, { from: book.status, to: status, title: book.title });
  res.json({ ok: true, status, assets });
});

/** Puts a book's cover/preview where its status requires (retry after a failed move, or tidy older books). */
adminCatalogueRouter.post('/books/:id/assets/sync', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const book = check(await db().from('books').select('id, status, cover_path, preview_path, assets_location').eq('id', id).maybeSingle(), 'book') as Record<string, any> | null;
  if (!book) throw notFound('Book not found.');
  const target = requiredLocation(book.status);
  const moved = await moveBookAssets(book as any, target);
  if (!moved.ok) throw new AppError(502, 'ASSET_MOVE_FAILED', 'Could not move the files. Please try again.', { failed: moved.failed });
  if (moved.moved.length) await audit(req.user!.id, target === 'private' ? 'book.assets_withdrawn' : 'book.assets_restored', 'book', id, { moved: moved.moved });
  res.json({ ok: true, location: target, moved: moved.moved });
});

adminCatalogueRouter.delete('/books/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const book = check(await db().from('books').select('status, cover_path, preview_path, file_path, assets_location').eq('id', id).maybeSingle(), 'book');
  if (!book) throw notFound('Book not found.');
  if (book.status !== 'draft') throw conflict('Only drafts can be deleted. Archive published books instead.', 'NOT_DRAFT');
  const { error } = await db().from('books').delete().eq('id', id);
  if (error?.code === '23503') throw conflict('This book has orders and cannot be deleted. Archive it instead.', 'IN_USE');
  check({ data: null, error }, 'delete book');
  if (book.cover_path) await db().storage.from(bucketFor('cover', book.assets_location)).remove([book.cover_path]);
  if (book.preview_path) await db().storage.from(bucketFor('preview', book.assets_location)).remove([book.preview_path]);
  if (book.file_path) await db().storage.from('ebooks').remove([book.file_path]);
  await audit(req.user!.id, 'book.deleted', 'book', id);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ uploads

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 } });

const KINDS = {
  cover: { column: 'cover_path', allowed: ['jpg', 'png', 'webp'] as DetectedType[], max: 5 * 1024 * 1024 },
  preview: { column: 'preview_path', allowed: ['pdf'] as DetectedType[], max: 15 * 1024 * 1024 },
  ebook: { column: 'file_path', allowed: ['pdf', 'epub'] as DetectedType[], max: 50 * 1024 * 1024 },
} as const;

adminCatalogueRouter.post('/books/:id/files/:kind', upload.single('file'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const kind = z.enum(['cover', 'preview', 'ebook']).parse(req.params.kind);
  const cfg = KINDS[kind];
  const file = req.file;
  if (!file) throw badRequest('Choose a file to upload.');
  if (file.size > cfg.max) throw badRequest(`That file is too large (max ${Math.round(cfg.max / 1024 / 1024)} MB).`);
  const type = detectFileType(file.buffer);
  if (!type || !cfg.allowed.includes(type)) {
    throw badRequest(`Please upload a ${cfg.allowed.map((t) => t.toUpperCase()).join(' or ')} file.`, 'BAD_FILE_TYPE');
  }
  // Customers download ebooks and previews: refuse scripts, embedded programs and similar.
  const inspection = inspectFile(file.buffer, type);
  if (!inspection.ok) throw badRequest(inspection.reason, 'UNSAFE_FILE');

  const book = check(await db().from('books').select(`id, assets_location, ${cfg.column}`).eq('id', id).maybeSingle(), 'book') as Record<string, any> | null;
  if (!book) throw notFound('Book not found.');
  const oldPath = book[cfg.column] as string | null;
  // Covers/previews go to the bucket matching where this book's files currently live.
  const bucket = kind === 'ebook' ? 'ebooks' : bucketFor(kind, book.assets_location);

  const path = `${id}/${kind}-${Date.now()}.${type}`;
  // Short cache time for public files, so an unpublish is not undone by long-lived caches.
  const up = await db().storage.from(bucket).upload(path, file.buffer, { contentType: MIME[type], upsert: false, cacheControl: kind === 'ebook' ? '0' : '3600' });
  if (up.error) throw new AppError(502, 'STORAGE_ERROR', 'The upload failed. Please try again.');

  const update: Record<string, unknown> = { [cfg.column]: path };
  if (kind === 'ebook') update.file_size_bytes = file.size;
  check(await db().from('books').update(update).eq('id', id), 'save file path');
  if (oldPath && oldPath !== path) await db().storage.from(bucket).remove([oldPath]);
  await audit(req.user!.id, `book.file_uploaded`, 'book', id, { kind, size: file.size, type });
  res.status(201).json({ ok: true, kind });
});

adminCatalogueRouter.delete('/books/:id/files/:kind', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const kind = z.enum(['cover', 'preview', 'ebook']).parse(req.params.kind);
  const cfg = KINDS[kind];
  const book = check(await db().from('books').select(`status, assets_location, ${cfg.column}`).eq('id', id).maybeSingle(), 'book') as Record<string, any> | null;
  if (!book) throw notFound('Book not found.');
  if (book.status === 'published' && kind !== 'preview') throw conflict('Unpublish the book before removing its cover or ebook file.');
  if (kind === 'ebook') {
    const { count } = await db().from('entitlements').select('id', { count: 'exact', head: true }).eq('book_id', id).is('revoked_at', null);
    if ((count ?? 0) > 0) throw conflict('Customers own this book. Upload a replacement file instead of removing it.');
  }
  const path = book[cfg.column];
  check(await db().from('books').update({ [cfg.column]: null }).eq('id', id), 'clear file');
  if (path) await db().storage.from(kind === 'ebook' ? 'ebooks' : bucketFor(kind, book.assets_location)).remove([path]);
  await audit(req.user!.id, 'book.file_removed', 'book', id, { kind });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ categories

export const categoryFields = z.object({
  slug,
  name: z.string().trim().min(1).max(80),
  description: optionalText(500),
  sort_order: z.number().int().min(0).max(10000).optional(),
});

adminCatalogueRouter.get('/categories', async (_req, res) => {
  res.json({ categories: check(await db().from('categories').select('*').order('sort_order'), 'categories') });
});
adminCatalogueRouter.post('/categories', async (req, res) => {
  const fields = categoryFields.parse(req.body);
  const { data, error } = await db().from('categories').insert(fields).select('id').single();
  dbConflict(error, 'category');
  check({ data, error }, 'create category');
  await audit(req.user!.id, 'category.created', 'category', data!.id);
  res.status(201).json({ id: data!.id });
});
adminCatalogueRouter.patch('/categories/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { error } = await db().from('categories').update(categoryFields.partial().parse(req.body)).eq('id', id);
  dbConflict(error, 'category');
  check({ data: null, error }, 'update category');
  res.json({ ok: true });
});
adminCatalogueRouter.delete('/categories/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { count } = await db().from('books').select('id', { count: 'exact', head: true }).eq('category_id', id);
  if ((count ?? 0) > 0) throw conflict('Move the books in this category first.', 'IN_USE');
  check(await db().from('categories').delete().eq('id', id), 'delete category');
  await audit(req.user!.id, 'category.deleted', 'category', id);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ authors

export const authorFields = z.object({
  slug,
  display_name: z.string().trim().min(1).max(120),
  bio: optionalText(3000),
  email: z.string().trim().email().max(200).nullable().optional().or(z.literal('').transform(() => null)),
  phone: optionalText(40),
  website: z.string().trim().url().max(300).nullable().optional().or(z.literal('').transform(() => null)),
  is_house: z.boolean().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

adminCatalogueRouter.get('/authors', async (_req, res) => {
  res.json({
    authors: must(
      await db().from('authors').select('*, book_authors ( book_id )').order('display_name'),
      'authors',
    ).map((a: Record<string, any>) => ({ ...a, book_count: (a.book_authors ?? []).length, book_authors: undefined })),
  });
});
adminCatalogueRouter.post('/authors', async (req, res) => {
  const fields = authorFields.parse(req.body);
  const { data, error } = await db().from('authors').insert(fields).select('id').single();
  dbConflict(error, 'author');
  check({ data, error }, 'create author');
  await audit(req.user!.id, 'author.created', 'author', data!.id);
  res.status(201).json({ id: data!.id });
});
adminCatalogueRouter.patch('/authors/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { error } = await db().from('authors').update(authorFields.partial().parse(req.body)).eq('id', id);
  dbConflict(error, 'author');
  check({ data: null, error }, 'update author');
  await audit(req.user!.id, 'author.updated', 'author', id);
  res.json({ ok: true });
});
