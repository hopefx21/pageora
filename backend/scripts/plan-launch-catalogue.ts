/**
 * Adds Pageora's five planned launch titles as hidden DRAFTS. They have no files and are not
 * published: each one still needs a manuscript, cover, sample, rights confirmation and editorial
 * review before it can go on sale (the database refuses to publish a book without them).
 *
 * Only adds titles that do not exist yet. Never changes an existing book.
 *
 *   npm run catalogue:plan            show what would be added (changes nothing)
 *   npm run catalogue:plan -- --apply add the missing drafts
 */
import { db } from '../src/lib/supabase.js';

const OUTSTANDING =
  'PLANNED TITLE - not ready for sale. Outstanding: final manuscript (ebook file), cover image, ' +
  'approved sample/preview, author and copyright owner, rights confirmation, editorial review and proofreading.';

interface Planned {
  slug: string;
  title: string;
  subtitle: string | null;
  access_type: 'free' | 'paid';
  price_minor: number;
  category: string;
  description: string | null;
}

// Facts come only from the Pageora documentation pack and the owner's launch plan.
const TITLES: Planned[] = [
  { slug: 'the-last-bus-home', title: 'The Last Bus Home', subtitle: null, access_type: 'free', price_minor: 0, category: 'fiction', description: null },
  { slug: 'the-day-everything-changed', title: 'The Day Everything Changed', subtitle: null, access_type: 'free', price_minor: 0, category: 'fiction', description: null },
  {
    slug: 'the-first-gh100', title: 'The First GH₵100', subtitle: 'A beginner-friendly guide to budgeting and saving',
    access_type: 'paid', price_minor: 2900, category: 'money-personal-finance',
    description: 'A beginner-friendly budgeting and saving guide. (Draft description from the working concept - replace with the final copy.)',
  },
  {
    slug: 'start-small-build-smart', title: 'Start Small, Build Smart', subtitle: 'A small-business validation and launch workbook',
    access_type: 'paid', price_minor: 3900, category: 'business-entrepreneurship',
    description: 'A workbook for validating and launching a small business. (Draft description from the working concept - replace with the final copy.)',
  },
  {
    slug: 'the-last-letter-home', title: 'The Last Letter Home', subtitle: 'A novella',
    access_type: 'paid', price_minor: 2500, category: 'fiction',
    description: 'An original fiction novella about ambition, family and belonging. (Draft description from the working concept - replace with the final copy.)',
  },
];

const apply = process.argv.includes('--apply');
const ref = new URL(process.env.SUPABASE_URL ?? 'https://unknown').hostname.split('.')[0];
console.log(`${apply ? 'APPLY' : 'DRY RUN'} on project "${ref}"`);

const { data: cats, error: catErr } = await db().from('categories').select('id, slug');
if (catErr) throw new Error(catErr.message);

let added = 0;
for (const t of TITLES) {
  const { data: existing } = await db().from('books').select('id, status').eq('slug', t.slug).maybeSingle();
  if (existing) {
    console.log(`  skip  ${t.slug}: already exists (status ${existing.status}) - left unchanged`);
    continue;
  }
  const category_id = cats!.find((c) => c.slug === t.category)?.id ?? null;
  const row = {
    slug: t.slug,
    title: t.title,
    subtitle: t.subtitle,
    description: t.description,
    category_id,
    access_type: t.access_type,
    price_minor: t.price_minor,
    format: 'PDF',
    language: 'English',
    status: 'draft',
    is_demo: false,
    source: 'house',
    rights_cleared: false,
    rights_notes: OUTSTANDING,
    // assets_location defaults to 'private'; no cover, preview or ebook file yet.
  };
  if (!apply) {
    console.log(`  would add  ${t.slug}: "${t.title}" ${t.access_type === 'free' ? 'FREE' : `GHS ${(t.price_minor / 100).toFixed(2)}`} (draft, no files)`);
    continue;
  }
  const { data, error } = await db().from('books').insert(row).select('id').single();
  if (error) throw new Error(`${t.slug}: ${error.message}`);
  await db().from('audit_log').insert({ actor_id: null, action: 'book.created', entity: 'book', entity_id: data.id, details: { title: t.title, planned: true, by: 'scripts/plan-launch-catalogue.ts' } });
  added++;
  console.log(`  added ${t.slug}`);
}
if (apply) console.log(`Done: ${added} draft(s) added.`);
