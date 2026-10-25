/**
 * Adds clearly labelled DEMONSTRATION content to the development database so the
 * storefront and purchase flow can be tested. Safe to re-run: rows are matched by slug
 * and updated, not duplicated.
 *
 *   npm run seed:demo            add or refresh the demo content
 *   npm run seed:demo -- --remove   delete the demo content again (refused if any order uses it)
 *   npm run seed:demo -- --only=SLUG  add/refresh just one demo book (leaves the others untouched)
 *   npm run seed:demo -- --dry-run DIR   build the files locally and list the rows; touches nothing
 *
 * Refuses to run when NODE_ENV=production.
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in backend/.env');
if (process.env.NODE_ENV === 'production') throw new Error('Refusing to add demo content with NODE_ENV=production.');

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const projectRef = new URL(url).hostname.split('.')[0];

// ------------------------------------------------------------------ content

const AUTHORS = [
  {
    slug: 'pageora-editorial',
    display_name: 'Pageora Editorial',
    is_house: true,
    bio: 'Demonstration author profile. In the live store this space introduces the writer behind the book.',
  },
  {
    slug: 'sample-partner-author',
    display_name: 'Sample Partner Author',
    is_house: false,
    bio: 'Demonstration author profile for a partner (independent) author. Not a real person.',
  },
];

interface DemoBook {
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  price_minor: number;
  /** 'free' = added to a reader's library without payment. */
  access_type?: 'paid' | 'free';
  page_count: number;
  is_featured: boolean;
  author: string;
  palette: [string, string, string]; // background, text, accent
  description: string;
  contents: string[];
}

const BOOKS: DemoBook[] = [
  {
    slug: 'demo-the-first-gh100',
    title: 'The First GH₵100',
    subtitle: 'A beginner-friendly guide to budgeting and saving',
    category: 'money-personal-finance',
    price_minor: 2900,
    page_count: 96,
    is_featured: true,
    author: 'pageora-editorial',
    palette: ['#171714', '#F5F0E6', '#B08A6A'],
    description:
      'Demonstration listing — this book is a working concept and is not for sale.\n\n' +
      'A practical, plain-language guide to taking control of everyday money: tracking what comes in and goes out, building a simple monthly budget, and saving your first GH₵100 without giving up everything you enjoy.',
    contents: ['Where the money goes', 'A budget you can keep', 'Saving the first GH₵100', 'Mobile Money habits', 'Planning the next step'],
  },
  {
    slug: 'demo-start-small-build-smart',
    title: 'Start Small, Build Smart',
    subtitle: 'A workbook for testing and launching a small business',
    category: 'business-entrepreneurship',
    price_minor: 3900,
    page_count: 128,
    is_featured: true,
    author: 'pageora-editorial',
    palette: ['#2E3B33', '#EFE8DB', '#C9B27F'],
    description:
      'Demonstration listing — this book is a working concept and is not for sale.\n\n' +
      'A hands-on workbook for turning an idea into a small, tested business: talking to customers, pricing honestly, keeping simple records and launching without large upfront costs.',
    contents: ['Is the idea worth testing?', 'Talking to real customers', 'Pricing and costs', 'Simple records', 'Your first launch'],
  },
  {
    slug: 'demo-the-last-letter-home',
    title: 'The Last Letter Home',
    subtitle: 'A novella',
    category: 'fiction',
    price_minor: 2500,
    page_count: 84,
    is_featured: false,
    author: 'sample-partner-author',
    palette: ['#5A2A27', '#F5ECE0', '#E0B9A0'],
    description:
      'Demonstration listing — this book is a working concept and is not for sale.\n\n' +
      'A short novel about ambition, family and belonging, told through the letters one young woman writes home after leaving for the city.',
    contents: ['Part One: Leaving', 'Part Two: The City', 'Part Three: Home'],
  },
];

BOOKS.push({
  slug: 'demo-free-story',
  title: 'A Short Walk at Dusk',
  subtitle: 'A free demonstration story',
  category: 'fiction',
  price_minor: 0,
  access_type: 'free',
  page_count: 12,
  is_featured: false,
  author: 'pageora-editorial',
  palette: ['#23304A', '#EEE8DC', '#C2A878'],
  description:
    'Demonstration listing — this is a placeholder used to test free books. It is not a real story.\n\n' +
    'Free books are added to your Pageora library without payment and download like any other book.',
  contents: ['Part One', 'Part Two'],
});

/** Stays a draft with no files: used to check that unpublished books are hidden. */
const DRAFT_BOOK = {
  slug: 'demo-unpublished-draft',
  title: 'Unpublished Draft (Demo)',
  subtitle: 'This draft must never appear in the public store',
  category: 'personal-growth',
  price_minor: 1500,
  author: 'pageora-editorial',
};

/** Demonstration agreement so royalty calculation can be tested (50% of the gross sale). */
const DEMO_AGREEMENT = {
  author: 'sample-partner-author',
  book: 'demo-the-last-letter-home',
  revenue_share_bps: 5000,
  notes: 'DEMONSTRATION AGREEMENT — not a real contract. Created by the demo seed script for testing royalty calculation.',
};

const RIGHTS_NOTE = 'Demonstration content written by Pageora for testing. Contains no third-party material.';

// ------------------------------------------------------------------ file builders

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if ((line + ' ' + word).trim().length > max) {
      lines.push(line.trim());
      line = word;
    } else line += ' ' + word;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

function coverSvg(b: DemoBook, authorName: string): string {
  const [bg, fg, accent] = b.palette;
  const titleLines = wrap(b.title, 13);
  const title = titleLines
    .map((l, i) => `<text x="60" y="${330 + i * 78}" font-family="Georgia, 'Times New Roman', serif" font-size="68" fill="${fg}">${esc(l)}</text>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900" width="600" height="900">
<rect width="600" height="900" fill="${bg}"/>
<rect x="30" y="30" width="540" height="840" fill="none" stroke="${accent}" stroke-opacity="0.45"/>
<rect x="60" y="120" width="120" height="2" fill="${accent}"/>
${title}
<text x="60" y="760" font-family="Helvetica, Arial, sans-serif" font-size="20" letter-spacing="4" fill="${accent}">${esc(authorName.toUpperCase())}</text>
<text x="60" y="812" font-family="Georgia, serif" font-size="26" fill="${fg}" fill-opacity="0.7">pageora.</text>
<rect x="330" y="64" width="210" height="34" rx="17" fill="${accent}"/>
<text x="435" y="87" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="14" font-weight="bold" letter-spacing="1.5" fill="${bg}">DEMONSTRATION</text>
</svg>`;
}

/** Builds a small, valid PDF with one page per string array (ASCII text only). */
function makePdf(pages: string[][]): Buffer {
  const pdfText = (s: string) => s.replace(/GH₵/g, 'GHS ').replace(/[^\x20-\x7e]/g, '-').replace(/([\\()])/g, '\\$1');
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) && objects.length;
  const catalog = add('');
  const pagesObj = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const kids: number[] = [];
  for (const lines of pages) {
    const ops = ['BT', '/F2 20 Tf', '72 760 Td', `(${pdfText(lines[0] ?? '')}) Tj`, '/F1 12 Tf', '0 -34 Td'];
    for (const l of lines.slice(1)) ops.push(`(${pdfText(l)}) Tj`, '0 -18 Td');
    ops.push('ET');
    const stream = ops.join('\n');
    const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${content} 0 R >>`),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const DEMO_NOTICE = [
  'DEMONSTRATION CONTENT - NOT A REAL BOOK',
  'This file was generated by Pageora for testing the store.',
  'It is not for sale and contains no real book content.',
];

function previewPdf(b: DemoBook) {
  return makePdf([[`${b.title} - Free preview`, ...DEMO_NOTICE, '', 'Contents:', ...b.contents.map((c, i) => `${i + 1}. ${c}`)]]);
}

function ebookPdf(b: DemoBook) {
  return makePdf([
    [b.title, b.subtitle, '', ...DEMO_NOTICE],
    ...b.contents.map((c, i) => [`Chapter ${i + 1}: ${c}`, ...DEMO_NOTICE, '', 'In the real book, this chapter would contain the full text.']),
  ]);
}

// ------------------------------------------------------------------ helpers

/** Result that may legitimately be empty (e.g. "does this already exist?"). */
async function maybe<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

/** Result that must exist. */
async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>, what: string): Promise<NonNullable<T>> {
  const data = await maybe(p, what);
  if (data == null) throw new Error(`${what}: no data returned`);
  return data as NonNullable<T>;
}

async function upload(bucket: string, path: string, body: Buffer | string, contentType: string) {
  const { error } = await db.storage.from(bucket).upload(path, typeof body === 'string' ? Buffer.from(body) : body, { contentType, upsert: true });
  if (error) throw new Error(`upload ${bucket}/${path}: ${error.message}`);
}

// ------------------------------------------------------------------ add

async function seed() {
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length);
  console.log(`Adding demonstration content to Supabase project "${projectRef}"${only ? ` (only ${only})` : ''}…`);

  const authorIds = new Map<string, string>();
  for (const a of AUTHORS) {
    const row = await must(
      db.from('authors').upsert({ ...a, is_demo: true, status: 'active' }, { onConflict: 'slug' }).select('id').single(),
      `author ${a.slug}`,
    );
    authorIds.set(a.slug, row.id);
  }

  const cats = await must(db.from('categories').select('id, slug'), 'categories');
  const catId = (slug: string) => {
    const c = cats.find((x) => x.slug === slug);
    if (!c) throw new Error(`Category ${slug} is missing — run the database migrations first.`);
    return c.id;
  };

  for (const b of BOOKS.filter((x) => !only || x.slug === only)) {
    const authorName = AUTHORS.find((a) => a.slug === b.author)!.display_name;
    const base = `demo/${b.slug}`;
    await upload('covers', `${base}/cover.svg`, coverSvg(b, authorName), 'image/svg+xml');
    await upload('previews', `${base}/preview.pdf`, previewPdf(b), 'application/pdf');
    const ebook = ebookPdf(b);
    await upload('ebooks', `${base}/ebook.pdf`, ebook, 'application/pdf');

    const book = await must(
      db
        .from('books')
        .upsert(
          {
            slug: b.slug,
            title: b.title,
            subtitle: b.subtitle,
            description: b.description,
            contents: b.contents.join('\n'),
            category_id: catId(b.category),
            price_minor: b.price_minor,
            access_type: b.access_type ?? 'paid',
            currency: 'GHS',
            format: 'PDF',
            page_count: b.page_count,
            language: 'English',
            cover_path: `${base}/cover.svg`,
            preview_path: `${base}/preview.pdf`,
            file_path: `${base}/ebook.pdf`,
            file_size_bytes: ebook.length,
            status: 'published',
            is_featured: b.is_featured,
            is_demo: true,
            rights_cleared: true,
            rights_notes: RIGHTS_NOTE,
            // Required by the database for published books (migration 20261025000100).
            copyright_holder: 'Pageora (demonstration content)',
            // Published, so its cover/preview live in the public buckets (migration 20261025000200).
            assets_location: 'public',
            source: AUTHORS.find((x) => x.slug === b.author)!.is_house ? 'house' : 'partner',
            published_at: new Date().toISOString(),
          },
          { onConflict: 'slug' },
        )
        .select('id')
        .single(),
      `book ${b.slug}`,
    );
    await maybe(db.from('book_authors').upsert({ book_id: book.id, author_id: authorIds.get(b.author)!, credit: 'Author', position: 0 }), `book author ${b.slug}`);
    console.log(`  ✓ ${b.title} (published, demo${b.access_type === 'free' ? ', free' : ''})`);
  }
  if (only) {
    console.log('Done (only one book).');
    return;
  }

  const draft = await must(
    db
      .from('books')
      .upsert(
        {
          slug: DRAFT_BOOK.slug,
          title: DRAFT_BOOK.title,
          subtitle: DRAFT_BOOK.subtitle,
          description: 'Demonstration draft used to check that unpublished books stay hidden.',
          category_id: catId(DRAFT_BOOK.category),
          price_minor: DRAFT_BOOK.price_minor,
          status: 'draft',
          is_demo: true,
        },
        { onConflict: 'slug' },
      )
      .select('id')
      .single(),
    'draft book',
  );
  await maybe(db.from('book_authors').upsert({ book_id: draft.id, author_id: authorIds.get(DRAFT_BOOK.author)!, position: 0 }), 'draft author');
  console.log(`  ✓ ${DRAFT_BOOK.title} (draft, hidden)`);

  const agreementBook = await must(db.from('books').select('id').eq('slug', DEMO_AGREEMENT.book).single(), 'agreement book');
  const existing = await maybe(
    db.from('author_agreements').select('id').eq('author_id', authorIds.get(DEMO_AGREEMENT.author)!).eq('book_id', agreementBook.id).maybeSingle(),
    'existing agreement',
  );
  const agreement = {
    author_id: authorIds.get(DEMO_AGREEMENT.author)!,
    book_id: agreementBook.id,
    rights_scope: 'Ebook (PDF) sale via Pageora website — demonstration only',
    territory: 'Worldwide',
    exclusivity: 'non_exclusive',
    revenue_share_bps: DEMO_AGREEMENT.revenue_share_bps,
    calculation_basis: 'gross_sale',
    status: 'signed',
    signed_at: new Date().toISOString().slice(0, 10),
    notes: DEMO_AGREEMENT.notes,
  };
  if (existing) await maybe(db.from('author_agreements').update(agreement).eq('id', existing.id), 'update agreement');
  else await maybe(db.from('author_agreements').insert(agreement), 'insert agreement');
  console.log('  ✓ Demonstration agreement (50% royalty) for The Last Letter Home');

  console.log('Done. Remove it again any time with: npm run seed:demo -- --remove');
}

// ------------------------------------------------------------------ remove

async function remove() {
  console.log(`Removing demonstration content from Supabase project "${projectRef}"…`);
  const books = await must(db.from('books').select('id, slug').eq('is_demo', true), 'demo books');
  const ids = books.map((b) => b.id);
  if (ids.length) {
    const { count } = await db.from('order_items').select('id', { count: 'exact', head: true }).in('book_id', ids);
    if ((count ?? 0) > 0) {
      throw new Error(`Demo books appear in ${count} order item(s). Unpublish them instead (they are kept for order history).`);
    }
  }
  const authors = await must(db.from('authors').select('id').eq('is_demo', true), 'demo authors');
  const authorIds = authors.map((a) => a.id);
  if (authorIds.length) await maybe(db.from('author_agreements').delete().in('author_id', authorIds), 'delete agreements');
  if (ids.length) await maybe(db.from('books').delete().in('id', ids), 'delete books'); // book_authors cascade
  if (authorIds.length) await maybe(db.from('authors').delete().in('id', authorIds), 'delete authors');
  for (const b of books) {
    const base = `demo/${b.slug}`;
    // Covers/previews may be in the public buckets or, if the book was unpublished, the private one.
    await db.storage.from('covers').remove([`${base}/cover.svg`]);
    await db.storage.from('previews').remove([`${base}/preview.pdf`]);
    await db.storage.from('withdrawn-assets').remove([`${base}/cover.svg`, `${base}/preview.pdf`]);
    await db.storage.from('ebooks').remove([`${base}/ebook.pdf`]);
  }
  console.log(`Removed ${books.length} demo book(s) and ${authorIds.length} demo author(s).`);
}

// ------------------------------------------------------------------ dry run

/** Writes the generated files to a local folder and prints the rows. Never contacts Supabase. */
async function dryRun() {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { join, resolve } = await import('node:path');
  const dir = resolve(process.argv[process.argv.indexOf('--dry-run') + 1] ?? 'demo-preview');
  console.log(`DRY RUN — nothing is written to Supabase project "${projectRef}". Files go to ${dir}\n`);
  console.log('authors (is_demo = true):');
  for (const a of AUTHORS) console.log(`  ${a.slug}  "${a.display_name}"  house=${a.is_house}`);
  console.log('\nbooks (is_demo = true):');
  for (const b of BOOKS) {
    const authorName = AUTHORS.find((a) => a.slug === b.author)!.display_name;
    const sub = join(dir, b.slug);
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'cover.svg'), coverSvg(b, authorName));
    writeFileSync(join(sub, 'preview.pdf'), previewPdf(b));
    writeFileSync(join(sub, 'ebook.pdf'), ebookPdf(b));
    console.log(`  ${b.slug}  "${b.title}"  GHS ${(b.price_minor / 100).toFixed(2)}  status=published  featured=${b.is_featured}  author=${b.author}`);
    console.log(`     files: covers/demo/${b.slug}/cover.svg (public), previews/demo/${b.slug}/preview.pdf (public), ebooks/demo/${b.slug}/ebook.pdf (PRIVATE)`);
  }
  console.log(`  ${DRAFT_BOOK.slug}  "${DRAFT_BOOK.title}"  status=draft  no files`);
  console.log(`\nauthor_agreements: ${DEMO_AGREEMENT.author} / ${DEMO_AGREEMENT.book}  share=${DEMO_AGREEMENT.revenue_share_bps / 100}%  status=signed  (marked DEMONSTRATION)`);
}

const run = process.argv.includes('--dry-run') ? dryRun : process.argv.includes('--remove') ? remove : seed;
run().catch((e) => {
  console.error(`Failed: ${(e as Error).message}`);
  process.exit(1);
});
