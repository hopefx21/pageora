import { publicFileUrl } from '../lib/supabase.js';

/** Columns that are safe to show publicly. Never include file_path or rights notes here. */
export const PUBLIC_BOOK_COLUMNS = `
  id, slug, title, subtitle, price_minor, currency, format, page_count, language,
  cover_path, is_featured, is_demo, published_at, access_type,
  category:categories ( slug, name ),
  book_authors ( credit, position, author:authors ( slug, display_name ) )
`;

export const PUBLIC_BOOK_DETAIL_COLUMNS = `
  id, slug, title, subtitle, description, contents, price_minor, currency, format, page_count, language,
  cover_path, preview_path, is_featured, is_demo, published_at, category_id, access_type,
  category:categories ( slug, name ),
  book_authors ( credit, position, author:authors ( slug, display_name, bio, is_demo ) )
`;

type Row = Record<string, any>;

export interface PublicAuthor {
  slug: string;
  name: string;
  credit: string;
  bio?: string | null;
}

export interface BookSummary {
  id: string;
  /** 'free' books are added to a reader's library without payment. */
  access_type: 'paid' | 'free';
  slug: string;
  title: string;
  subtitle: string | null;
  price_minor: number;
  currency: string;
  format: string;
  page_count: number | null;
  language: string;
  cover_url: string | null;
  is_featured: boolean;
  is_demo: boolean;
  published_at: string | null;
  category: { slug: string; name: string } | null;
  authors: PublicAuthor[];
}

export interface BookDetail extends BookSummary {
  description: string | null;
  contents: string | null;
  preview_url: string | null;
}

function mapAuthors(row: Row, withBio = false): PublicAuthor[] {
  return ((row.book_authors ?? []) as Row[])
    .filter((ba) => ba.author)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((ba) => ({
      slug: ba.author.slug,
      name: ba.author.display_name,
      credit: ba.credit,
      ...(withBio ? { bio: ba.author.bio ?? null } : {}),
    }));
}

export function toSummary(row: Row): BookSummary {
  return {
    id: row.id,
    access_type: row.access_type === 'free' ? 'free' : 'paid',
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle ?? null,
    price_minor: row.price_minor,
    currency: row.currency,
    format: row.format,
    page_count: row.page_count ?? null,
    language: row.language,
    cover_url: publicFileUrl('covers', row.cover_path),
    is_featured: !!row.is_featured,
    is_demo: !!row.is_demo,
    published_at: row.published_at ?? null,
    category: row.category ? { slug: row.category.slug, name: row.category.name } : null,
    authors: mapAuthors(row),
  };
}

export function toDetail(row: Row): BookDetail {
  return {
    ...toSummary(row),
    authors: mapAuthors(row, true),
    description: row.description ?? null,
    contents: row.contents ?? null,
    preview_url: publicFileUrl('previews', row.preview_path),
  };
}

/** Removes characters that have meaning in PostgREST filter syntax so search text stays plain text. */
export function sanitizeSearch(q: string): string {
  return q
    .replace(/[%_,.()*\\:"'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}
