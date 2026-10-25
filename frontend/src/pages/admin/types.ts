export interface AdminBook {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  contents: string | null;
  category_id: string | null;
  category: { id: string; slug: string; name: string } | null;
  price_minor: number;
  format: 'PDF' | 'EPUB' | 'PDF & EPUB';
  page_count: number | null;
  language: string;
  isbn: string | null;
  status: 'draft' | 'published' | 'unpublished' | 'archived';
  is_featured: boolean;
  is_demo: boolean;
  rights_cleared: boolean;
  rights_notes: string | null;
  copyright_holder: string | null;
  source: 'house' | 'partner';
  access_type: 'paid' | 'free';
  /** Where the cover/preview live: public buckets only while published. */
  assets_location: 'public' | 'private';
  assets_need_sync: boolean;
  cover_url: string | null;
  preview_url: string | null;
  has_file: boolean;
  file_name: string | null;
  file_size_bytes: number | null;
  published_at: string | null;
  updated_at: string;
  authors: { id: string; slug: string; name: string; credit: string }[];
}

export interface AdminAuthor {
  id: string;
  slug: string;
  display_name: string;
  bio: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  is_house: boolean;
  is_demo: boolean;
  status: 'active' | 'inactive';
  book_count: number;
}

export interface AdminCategory {
  id: string;
  slug: string;
  name: string;
}

export interface Agreement {
  id: string;
  author_id: string;
  book_id: string | null;
  rights_scope: string;
  territory: string;
  exclusivity: 'exclusive' | 'non_exclusive';
  start_date: string | null;
  end_date: string | null;
  revenue_share_bps: number;
  calculation_basis: 'gross_sale' | 'net_receipts';
  status: 'draft' | 'sent' | 'signed' | 'terminated';
  signed_at: string | null;
  agreement_file_path: string | null;
  notes: string | null;
  created_at: string;
  author: { display_name: string } | null;
  book: { title: string } | null;
}
