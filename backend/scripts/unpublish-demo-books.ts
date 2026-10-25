/**
 * Takes the demonstration books (is_demo = true) out of the public store before launch.
 * Each book goes through changeBookStatus(..., 'unpublished') - exactly what the admin "Unpublish" button runs:
 * the book is hidden, then its cover/preview move to private storage (moved, never deleted).
 * Orders, payments, entitlements (customers' library access) and ebook files are not touched.
 *
 *   npm run demo:unpublish            show what would change (changes nothing)
 *   npm run demo:unpublish -- --apply unpublish them
 */
import { db } from '../src/lib/supabase.js';
import { bucketFor } from '../src/services/bookAssets.js';
import { changeBookStatus } from '../src/services/bookStatus.js';

const apply = process.argv.includes('--apply');
const ref = new URL(process.env.SUPABASE_URL ?? 'https://unknown').hostname.split('.')[0];

const { data, error } = await db()
  .from('books')
  .select('id, slug, title, status, cover_path, preview_path, assets_location, file_path')
  .eq('is_demo', true)
  .eq('status', 'published')
  .order('slug');
if (error) throw new Error(error.message);
const books = data ?? [];

console.log(`${apply ? 'APPLY' : 'DRY RUN'} on project "${ref}": ${books.length} published demo book(s).`);

/** Read-only check that a file is where the database says it is. */
async function exists(bucket: string, path: string): Promise<boolean> {
  const dir = path.split('/').slice(0, -1).join('/');
  const name = path.split('/').pop()!;
  const { data: list } = await db().storage.from(bucket).list(dir, { search: name });
  return (list ?? []).some((f) => f.name === name);
}

let failures = 0;
for (const b of books) {
  if (!apply) {
    console.log(`  would unpublish ${b.slug} ("${b.title}"): published -> unpublished`);
    for (const [kind, path] of [['cover', b.cover_path], ['preview', b.preview_path]] as const) {
      if (!path) continue;
      const from = bucketFor(kind, b.assets_location);
      const found = await exists(from, path);
      console.log(`     would move ${from}/${path} -> ${bucketFor(kind, 'private')}/${path}${found ? '' : '   (NOT FOUND - check before applying)'}`);
    }
    console.log(`     ebook ebooks/${b.file_path} stays where it is (always private)`);
    continue;
  }
  try {
    const r = await changeBookStatus(b.id, 'unpublished', null);
    console.log(`  unpublished ${b.slug}: files ${r.assets.ok ? 'made private' : 'NOT moved - ' + r.assets.warning}`);
    if (!r.assets.ok) failures++;
  } catch (e) {
    failures++;
    console.log(`  FAILED ${b.slug}: ${(e as Error).message}`);
  }
}
if (failures) process.exit(1);
