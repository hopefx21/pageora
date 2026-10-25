import { db } from '../lib/supabase.js';
import { AppError, check, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { moveBookAssets } from './bookAssets.js';

export type BookStatus = 'draft' | 'published' | 'unpublished' | 'archived';

export interface StatusChangeResult {
  ok: true;
  status: BookStatus;
  assets: { ok: boolean; warning?: string };
}

const BOOK_COLUMNS =
  'id, title, status, price_minor, access_type, cover_path, preview_path, assets_location, file_path, rights_cleared, copyright_holder, description, category_id, published_at, book_authors ( author_id )';

/**
 * The single implementation of publish / unpublish / archive / back-to-draft.
 * Used by the admin "status" action and by operational scripts, so both behave identically.
 *
 * - Publishing: checks every requirement, makes the cover/preview public FIRST, then publishes.
 * - Hiding (any other status): hides the book first, then moves its cover/preview to private storage.
 *   Files are moved, never deleted. Orders and customers' library access are never touched.
 */
export async function changeBookStatus(bookId: string, status: BookStatus, actorId: string | null): Promise<StatusChangeResult> {
  const book = check(await db().from('books').select(BOOK_COLUMNS).eq('id', bookId).maybeSingle(), 'book') as Record<string, any> | null;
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

    // Make the cover/preview public FIRST. If that fails, the book stays unpublished.
    const moved = await moveBookAssets(book as any, 'public');
    if (!moved.ok) throw new AppError(502, 'ASSET_MOVE_FAILED', 'Could not make the cover and preview public, so the book was not published. Please try again.');
    if (moved.moved.length) await audit(actorId, 'book.assets_restored', 'book', bookId, { moved: moved.moved });
  }

  check(
    await db()
      .from('books')
      .update({ status, published_at: status === 'published' ? book.published_at ?? new Date().toISOString() : book.published_at })
      .eq('id', bookId),
    'set status',
  );

  // Hiding: the book is already out of the store; now take its cover/preview out of public storage.
  let assets: { ok: boolean; warning?: string } = { ok: true };
  if (status !== 'published') {
    const moved = await moveBookAssets(book as any, 'private');
    if (!moved.ok) {
      assets = { ok: false, warning: 'The book is hidden from the store, but its cover and preview could not be made private yet. Use "Make files private" to try again.' };
      await audit(actorId, 'book.assets_withdraw_failed', 'book', bookId, { failed: moved.failed });
    } else if (moved.moved.length) {
      await audit(actorId, 'book.assets_withdrawn', 'book', bookId, { moved: moved.moved });
    }
  }
  await audit(actorId, `book.${status}`, 'book', bookId, { from: book.status, to: status, title: book.title });
  return { ok: true, status, assets };
}
