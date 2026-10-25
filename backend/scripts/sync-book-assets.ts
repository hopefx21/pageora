/**
 * Puts every book's cover and preview where its status requires:
 * public buckets while published, the private "withdrawn-assets" bucket otherwise.
 * Files are moved, never deleted. Uses the same code as the admin "Make files private" action.
 *
 *   npm run assets:sync            show what would move (changes nothing)
 *   npm run assets:sync -- --apply move the files
 */
import { db } from '../src/lib/supabase.js';
import { moveBookAssets, requiredLocation, type AssetLocation } from '../src/services/bookAssets.js';

const apply = process.argv.includes('--apply');
const ref = new URL(process.env.SUPABASE_URL ?? 'https://unknown').hostname.split('.')[0];

const { data, error } = await db().from('books').select('id, slug, status, cover_path, preview_path, assets_location').order('slug');
if (error) throw new Error(error.message);

const mismatched = (data ?? []).filter((b) => b.assets_location !== requiredLocation(b.status));
console.log(`${apply ? 'APPLY' : 'DRY RUN'} on project "${ref}": ${data?.length ?? 0} books, ${mismatched.length} need their files moved.`);
let failures = 0;
for (const b of mismatched) {
  const target = requiredLocation(b.status) as AssetLocation;
  const files = [b.cover_path, b.preview_path].filter(Boolean).join(', ') || '(no files)';
  if (!apply) {
    console.log(`  would move ${b.slug} (${b.status}): ${b.assets_location} -> ${target}  [${files}]`);
    continue;
  }
  const r = await moveBookAssets(b as any, target);
  if (r.ok) {
    console.log(`  moved ${b.slug}: ${r.from} -> ${r.to}`);
    for (const m of r.moved) console.log(`     ${m}`);
    await db().from('audit_log').insert({ actor_id: null, action: target === 'private' ? 'book.assets_withdrawn' : 'book.assets_restored', entity: 'book', entity_id: b.id, details: { moved: r.moved, by: 'scripts/sync-book-assets.ts' } });
  } else {
    failures++;
    console.log(`  FAILED ${b.slug}: ${JSON.stringify(r.failed)}`);
  }
}
if (failures) process.exit(1);
