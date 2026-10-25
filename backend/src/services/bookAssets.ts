import { db, publicFileUrl } from '../lib/supabase.js';
import { log } from '../lib/logger.js';

/*
 * A book's cover and preview are public only while the book is published.
 * Otherwise they live in the private "withdrawn-assets" bucket and are shown through
 * short-lived signed links (admins, and buyers in their own library/orders).
 * Files are moved, never deleted. The ebook itself is always private (bucket "ebooks").
 */

export type AssetKind = 'cover' | 'preview';
export type AssetLocation = 'public' | 'private';

export const PRIVATE_ASSET_BUCKET = 'withdrawn-assets';
export const ADMIN_LINK_SECONDS = 600;
export const BUYER_LINK_SECONDS = 3600;

export function bucketFor(kind: AssetKind, location: AssetLocation): string {
  if (location === 'private') return PRIVATE_ASSET_BUCKET;
  return kind === 'cover' ? 'covers' : 'previews';
}

/** The location a book's assets must be in for its status. */
export function requiredLocation(status: string): AssetLocation {
  return status === 'published' ? 'public' : 'private';
}

interface AssetRow {
  id: string;
  cover_path: string | null;
  preview_path: string | null;
  assets_location: AssetLocation;
}

export interface MoveResult {
  ok: boolean;
  from: AssetLocation;
  to: AssetLocation;
  moved: string[];
  failed: { path: string; error: string }[];
}

async function exists(bucket: string, path: string): Promise<boolean> {
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const name = path.slice(path.lastIndexOf('/') + 1);
  const { data } = await db().storage.from(bucket).list(dir, { search: name, limit: 100 });
  return !!data?.some((o) => o.name === name);
}

/**
 * Moves a book's cover and preview to `target` and records the new location.
 * Safe to retry: a file already in the target bucket counts as moved.
 * The location is only updated when every file is where it should be.
 */
export async function moveBookAssets(book: AssetRow, target: AssetLocation): Promise<MoveResult> {
  const result: MoveResult = { ok: true, from: book.assets_location, to: target, moved: [], failed: [] };
  if (book.assets_location === target) return result;

  const items: [AssetKind, string | null][] = [['cover', book.cover_path], ['preview', book.preview_path]];
  for (const [kind, path] of items) {
    if (!path) continue;
    const src = bucketFor(kind, book.assets_location);
    const dst = bucketFor(kind, target);
    const { error } = await db().storage.from(src).move(path, path, { destinationBucket: dst });
    if (!error) {
      result.moved.push(`${src} -> ${dst}: ${path}`);
      continue;
    }
    // A previous attempt may already have moved it.
    if (!(await exists(src, path)) && (await exists(dst, path))) {
      result.moved.push(`${dst}: ${path} (already there)`);
      continue;
    }
    result.ok = false;
    result.failed.push({ path, error: error.message });
  }

  if (result.ok) {
    const { error } = await db().from('books').update({ assets_location: target }).eq('id', book.id);
    if (error) {
      result.ok = false;
      result.failed.push({ path: '(database)', error: error.message });
    }
  }
  if (!result.ok) log.error('book_assets.move_failed', { bookId: book.id, target, failed: result.failed });
  return result;
}

/** URL for a cover/preview: permanent public URL, or a signed link when the files are private. */
export async function assetUrl(kind: AssetKind, path: string | null | undefined, location: AssetLocation, seconds: number): Promise<string | null> {
  if (!path) return null;
  if (location === 'public') return publicFileUrl(kind === 'cover' ? 'covers' : 'previews', path);
  const { data, error } = await db().storage.from(PRIVATE_ASSET_BUCKET).createSignedUrl(path, seconds);
  if (error) {
    log.warn('book_assets.sign_failed', { path, message: error.message });
    return null;
  }
  return data.signedUrl;
}
