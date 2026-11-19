/**
 * Publishes the books loaded by scripts/load-books.ts, using the same code as the admin "Publish" button
 * (services/bookStatus.ts): every publishing requirement is checked, and only the cover and preview
 * move to public storage. The full ebook file always stays private.
 *
 * Before publishing it records the owner's confirmations on each book (rights cleared, with the date)
 * and marks it featured. It only acts on drafts created by load-books.ts.
 *
 *   npm run books:publish             dry run: shows what would happen (changes nothing)
 *   npm run books:publish -- --apply  publish
 * To undo, unpublish a book from the admin screens (same code; files move back to private storage).
 */
import { db } from '../src/lib/supabase.js';
import { audit } from '../src/lib/audit.js';
import { changeBookStatus } from '../src/services/bookStatus.js';

const LOADER_MARKER = 'Loaded as a draft by scripts/load-books.ts.';
const CONFIRMED_ON = '2026-11-19';
const BOOKS: { slug: string; confirmation: string }[] = [
  {
    slug: 'a-life-between-crises',
    confirmation: `Owner Hope Akakpo confirmed on ${CONFIRMED_ON}: holds the rights to publish; Yes Edem agreed to be named; copyright page states the book is fiction.`,
  },
  { slug: 'the-second-yes', confirmation: `Owner Hope Akakpo confirmed on ${CONFIRMED_ON}: holds the rights to publish.` },
  { slug: 'money-is-blood', confirmation: `Owner Hope Akakpo confirmed on ${CONFIRMED_ON}: holds the rights to publish.` },
];

const apply = process.argv.includes('--apply');
const ref = new URL(process.env.SUPABASE_URL ?? 'https://unknown').hostname.split('.')[0];
console.log(`${apply ? 'APPLY' : 'DRY RUN'} on project "${ref}"`);

let failures = 0;
for (const b of BOOKS) {
  const { data: book, error } = await db()
    .from('books')
    .select('id, slug, title, status, price_minor, access_type, cover_path, preview_path, file_path, rights_cleared, rights_notes, copyright_holder, description, category_id, is_featured, assets_location, book_authors ( author_id )')
    .eq('slug', b.slug)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!book) { console.log(`  FAIL  ${b.slug}: not found`); failures++; continue; }
  if (book.status === 'published') { console.log(`  skip  ${b.slug}: already published`); continue; }
  if (!String(book.rights_notes ?? '').startsWith(LOADER_MARKER) || book.status !== 'draft') {
    console.log(`  FAIL  ${b.slug}: not a draft created by load-books.ts (status ${book.status}) - left unchanged`);
    failures++;
    continue;
  }
  const missing: string[] = [];
  if (!book.cover_path) missing.push('cover');
  if (!book.preview_path) missing.push('preview');
  if (!book.file_path) missing.push('ebook file');
  if (book.access_type !== 'paid' || !(book.price_minor > 0)) missing.push('price');
  if (!book.copyright_holder) missing.push('copyright holder');
  if (!book.description) missing.push('description');
  if (!book.category_id) missing.push('category');
  if (!(book.book_authors as unknown[]).length) missing.push('author');
  if (missing.length) { console.log(`  FAIL  ${b.slug}: missing ${missing.join(', ')}`); failures++; continue; }

  console.log(`  ${apply ? 'publish' : 'would publish'}  ${b.slug}: "${book.title}", GH₵${(book.price_minor / 100).toFixed(2)}, featured, rights confirmed`);
  console.log(`             cover + preview: private -> public buckets; ebook stays private in "ebooks"`);
  if (!apply) continue;

  const notes = `${book.rights_notes}\n${b.confirmation}`;
  const upd = await db().from('books').update({ rights_cleared: true, rights_notes: notes, is_featured: true }).eq('id', book.id).eq('status', 'draft');
  if (upd.error) throw new Error(`${b.slug}: ${upd.error.message}`);
  await audit(null, 'book.rights_confirmed', 'book', book.id, { by: 'scripts/publish-books.ts', confirmation: b.confirmation });
  try {
    const result = await changeBookStatus(book.id, 'published', null);
    console.log(`             published (${result.assets.ok ? 'files moved' : 'WARNING: ' + result.assets.warning})`);
  } catch (e) {
    failures++;
    console.log(`  FAIL  ${b.slug}: ${(e as Error).message} - the book stays a draft`);
  }
}
console.log(failures ? `${failures} problem(s)` : apply ? 'Done.' : 'Dry run only. Nothing was changed.');
if (failures) process.exit(1);
