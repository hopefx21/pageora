export interface Category {
  slug: string;
  name: string;
  description: string | null;
  book_count: number;
}

export interface PublicAuthor {
  slug: string;
  name: string;
  credit: string;
  bio?: string | null;
}

export interface BookSummary {
  id: string;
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

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';

export interface OrderItem {
  book_id: string;
  title: string;
  price_minor: number;
  slug?: string | null;
  cover_url?: string | null;
}

export interface Order {
  order_number: string;
  status: OrderStatus;
  currency: string;
  total_minor: number;
  created_at?: string;
  paid_at?: string | null;
  latest_payment_status?: string | null;
  /** Paid through the development mock provider: no real money. */
  is_test?: boolean;
  items: OrderItem[];
}

export interface LibraryItem {
  granted_at: string;
  source: 'purchase' | 'free';
  order_number: string | null;
  book: {
    id: string;
    slug: string;
    title: string;
    subtitle: string | null;
    format: string;
    cover_url: string | null;
    listing_available: boolean;
    file_available: boolean;
    authors: string[];
  };
}

export interface Me {
  id: string;
  email: string;
  role: 'customer' | 'admin';
  display_name: string | null;
}
