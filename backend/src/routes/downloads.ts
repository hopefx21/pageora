import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/supabase.js';
import { AppError, check, forbidden, notFound } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { downloadLimiter } from '../middleware/rateLimits.js';
import { env } from '../config/env.js';

export const downloadsRouter = Router();

/**
 * Issues a short-lived signed link for a purchased ebook.
 * Every request re-checks the entitlement, so an expired link can simply be requested again.
 */
downloadsRouter.post('/:bookId', requireAuth, downloadLimiter, async (req, res) => {
  const bookId = z.string().uuid().safeParse(req.params.bookId);
  if (!bookId.success) throw notFound('Book not found.');

  const entitlement = check(
    await db()
      .from('entitlements')
      .select('id')
      .eq('user_id', req.user!.id)
      .eq('book_id', bookId.data)
      .is('revoked_at', null)
      .maybeSingle(),
    'entitlement',
  );
  if (!entitlement) throw forbidden('This book is not in your library. If you just paid, wait a moment and refresh.');

  const book = check(
    await db().from('books').select('slug, file_path').eq('id', bookId.data).maybeSingle(),
    'book file',
  );
  if (!book?.file_path) throw new AppError(409, 'FILE_UNAVAILABLE', 'This file is temporarily unavailable. Please contact support.');

  const ext = book.file_path.split('.').pop() ?? 'pdf';
  const ttl = env().DOWNLOAD_URL_TTL_SECONDS;
  const signed = await db().storage.from('ebooks').createSignedUrl(book.file_path, ttl, { download: `${book.slug}.${ext}` });
  if (signed.error || !signed.data?.signedUrl) {
    throw new AppError(502, 'STORAGE_ERROR', 'We could not prepare your download. Please try again.');
  }
  await db().from('download_events').insert({ user_id: req.user!.id, book_id: bookId.data });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ url: signed.data.signedUrl, expires_in: ttl });
});
