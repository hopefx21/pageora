/**
 * Loads Pageora's finished books (content/books/<slug>/) into the catalogue as hidden DRAFTS.
 *
 * Uses the same rules as the admin screens:
 *  - every file is type-checked and safety-inspected exactly like an admin upload;
 *  - files are stored with the same naming as admin uploads;
 *  - drafts keep their cover and preview in the private bucket (never the public ones).
 * It never publishes anything, never changes a book it did not create, and skips books that already
 * exist, so running it twice cannot create duplicates. If a previous run stopped half-way, it finishes
 * the missing files on the drafts it created itself.
 *
 *   npm run books:load              dry run: shows what would be added (changes nothing)
 *   npm run books:load -- --apply   add the drafts
 *   npm run books:load -- --replace=<slug> [--apply]
 *       replace the cover, preview and PDF of a draft this script created (for example after a rebuild);
 *       like an admin re-upload, the old stored files are removed. Never touches a published book.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { db } from '../src/lib/supabase.js';
import { audit } from '../src/lib/audit.js';
import { detectFileType, MIME, type DetectedType } from '../src/lib/files.js';
import { inspectFile } from '../src/lib/inspect.js';
import { bucketFor } from '../src/services/bookAssets.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BOOKS = join(ROOT, 'content', 'books');
const MARKER = 'Loaded as a draft by scripts/load-books.ts.';

// Owner-approved draft prices (minor units, GH₵). A draft cannot be bought; payments stay off.
const BOOKS_TO_LOAD: { slug: string; price_minor: number; notes: string }[] = [
  {
    slug: 'a-life-between-crises',
    price_minor: 2500,
    notes: 'Before publishing: confirm rights; confirm that the person named "Yes Edem" agrees to be named; choose the copyright-page statement (work of fiction / inspired by real events).',
  },
  { slug: 'the-second-yes', price_minor: 3500, notes: 'Written with the assistance of artificial intelligence (stated on the copyright page). Before publishing: confirm rights.' },
  { slug: 'money-is-blood', price_minor: 3500, notes: 'Written with the assistance of artificial intelligence (stated on the copyright page). Before publishing: confirm rights.' },
];
const AUTHOR = { slug: 'hope-akakpo', display_name: 'Hope Akakpo' };

const KINDS = {
  cover: { column: 'cover_path', file: (s: string) => 'cover.png', allowed: ['png', 'jpg', 'webp'] as DetectedType[], max: 5 * 1024 * 1024 },
  preview: { column: 'preview_path', file: (s: string) => `${s}-preview.pdf`, allowed: ['pdf'] as DetectedType[], max: 15 * 1024 * 1024 },
  ebook: { column: 'file_path', file: (s: string) => `${s}.pdf`, allowed: ['pdf', 'epub'] as DetectedType[], max: 50 * 1024 * 1024 },
} as const;
type Kind = keyof typeof KINDS;

const apply = process.argv.includes('--apply');
const replaceSlug = (process.argv.find((a) => a.startsWith('--replace=')) ?? '').slice('--replace='.length) || null;
const ref = new URL(process.env.SUPABASE_URL ?? 'https://unknown').hostname.split('.')[0];
console.log(`${apply ? 'APPLY' : 'DRY RUN'} on project "${ref}"`);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
};

// 1. Read and check every book and file locally before touching the database.
const { data: fiction } = await db().from('categories').select('id').eq('slug', 'fiction').single();
if (!fiction) throw new Error('Category "fiction" not found');

const prepared = BOOKS_TO_LOAD.map((b) => {
  const dir = join(BOOKS, b.slug);
  const meta = JSON.parse(readFileSync(join(dir, 'book.json'), 'utf8'));
  const report = JSON.parse(readFileSync(join(dir, 'build', 'report.json'), 'utf8'));
  if (meta.author !== AUTHOR.display_name) throw new Error(`${b.slug}: author in book.json is "${meta.author}"`);
  const files = {} as Record<Kind, { buf: Buffer; type: DetectedType; hash: string }>;
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const cfg = KINDS[kind];
    const path = join(dir, 'build', cfg.file(b.slug));
    if (!existsSync(path)) throw new Error(`${b.slug}: missing ${cfg.file(b.slug)} (run content/tools/build-books.mjs)`);
    const buf = readFileSync(path);
    const type = detectFileType(buf);
    if (!type || !cfg.allowed.includes(type)) throw new Error(`${b.slug} ${kind}: not an allowed file type (${type})`);
    if (buf.length > cfg.max) throw new Error(`${b.slug} ${kind}: too large`);
    const inspection = inspectFile(buf, type);
    if (!inspection.ok) throw new Error(`${b.slug} ${kind}: failed the upload safety inspection: ${inspection.reason}`);
    files[kind] = { buf, type, hash: sha(buf) };
  }
  const contents = report.chapters.map((c: { number: string; title: string }) => `Chapter ${c.number}: ${c.title}`).join('\n');
  const row = {
    slug: b.slug,
    title: meta.title,
    subtitle: null,
    description: meta.description,
    contents,
    category_id: fiction.id,
    price_minor: b.price_minor,
    currency: 'GHS',
    format: 'PDF',
    page_count: report.pdf.pages,
    language: meta.language,
    is_featured: false,
    is_demo: false,
    rights_cleared: false,
    rights_notes: `${MARKER} ${b.notes}`,
    copyright_holder: meta.copyrightHolder,
    source: 'house',
    access_type: 'paid',
    status: 'draft',
    assets_location: 'private',
  };
  return { ...b, row, files, words: report.words };
});

// 2. Author.
let { data: author } = await db().from('authors').select('id, display_name').eq('slug', AUTHOR.slug).maybeSingle();
console.log(author ? `  author  ${AUTHOR.display_name}: exists, reused` : `  author  ${AUTHOR.display_name}: ${apply ? 'adding' : 'would add'} (active, not demo)`);
if (!author && apply) {
  author = must(await db().from('authors').insert({ ...AUTHOR, is_house: false, is_demo: false, status: 'active' }).select('id, display_name').single(), 'create author');
  await audit(null, 'author.created', 'author', author!.id, { by: 'scripts/load-books.ts', display_name: AUTHOR.display_name });
}

// 3. Books and files.
for (const b of prepared) {
  const existing = must(await db().from('books').select('id, status, rights_notes, cover_path, preview_path, file_path').eq('slug', b.slug).maybeSingle(), 'look up book') as Record<string, any> | null;
  const ours = existing && typeof existing.rights_notes === 'string' && existing.rights_notes.startsWith(MARKER) && existing.status === 'draft';
  if (existing && !ours) {
    console.log(`  skip    ${b.slug}: a book with this slug already exists (status ${existing.status}) and was not created by this script - left unchanged`);
    continue;
  }
  const replacing = !!existing && replaceSlug === b.slug;
  if (replaceSlug && replaceSlug !== b.slug) continue;
  const missing = replacing ? (Object.keys(KINDS) as Kind[]) : (Object.keys(KINDS) as Kind[]).filter((k) => !existing || !existing[KINDS[k].column]);
  if (existing && !missing.length) {
    console.log(`  skip    ${b.slug}: already loaded (draft, all files present)`);
    continue;
  }
  console.log(`  ${replacing ? (apply ? 'replace' : 'would replace') : existing ? 'finish' : apply ? 'add' : 'would add'}  ${b.slug}: "${b.row.title}", ${b.words} words, ${b.row.page_count} pages, GH₵${(b.row.price_minor / 100).toFixed(2)}, status draft, files private`);
  for (const k of missing) {
    const f = b.files[k];
    const bucket = k === 'ebook' ? 'ebooks' : bucketFor(k, 'private');
    console.log(`            ${k.padEnd(7)} ${f.type.toUpperCase()} ${(f.buf.length / 1024).toFixed(0)} KB -> ${bucket}/<book id>/${k}-<time>.${f.type}  (sha256 ${f.hash}, inspection passed)`);
  }
  if (!apply) continue;
  if (replacing) {
    must(await db().from('books').update({ description: b.row.description, contents: b.row.contents, page_count: b.row.page_count }).eq('id', existing!.id).eq('status', 'draft'), 'refresh details');
  }

  let id = existing?.id as string | undefined;
  if (!id) {
    id = must(await db().from('books').insert(b.row).select('id').single(), `create ${b.slug}`)!.id as string;
    must(await db().from('book_authors').insert({ book_id: id, author_id: author!.id, credit: 'author', position: 0 }), 'link author');
    await audit(null, 'book.created', 'book', id, { by: 'scripts/load-books.ts', slug: b.slug, status: 'draft' });
  }
  for (const k of missing) {
    const f = b.files[k];
    const bucket = k === 'ebook' ? 'ebooks' : bucketFor(k, 'private');
    const path = `${id}/${k}-${Date.now()}.${f.type}`;
    const up = await db().storage.from(bucket).upload(path, f.buf, { contentType: MIME[f.type], upsert: false, cacheControl: k === 'ebook' ? '0' : '3600' });
    if (up.error) throw new Error(`${b.slug} ${k}: upload failed: ${up.error.message}`);
    const update: Record<string, unknown> = { [KINDS[k].column]: path };
    if (k === 'ebook') update.file_size_bytes = f.buf.length;
    must(await db().from('books').update(update).eq('id', id).eq('status', 'draft'), `save ${k} path`);
    const old = replacing ? (existing![KINDS[k].column] as string | null) : null;
    if (old && old !== path) { await db().storage.from(bucket).remove([old]); console.log(`            removed old ${bucket}/${old}`); }
    await audit(null, 'book.file_uploaded', 'book', id, { by: 'scripts/load-books.ts', kind: k, size: f.buf.length, type: f.type, sha256: f.hash });
    console.log(`            stored  ${bucket}/${path}`);
  }
}
console.log(apply ? 'Done. All books are drafts; nothing was published.' : 'Dry run only. Nothing was changed.');
