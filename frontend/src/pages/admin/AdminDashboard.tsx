import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { cedis, formatDateTime } from '../../lib/format';
import type { OrderStatus } from '../../lib/types';
import { Badge, ButtonLink, ErrorState, Spinner } from '../../components/ui';
import { AdminHeader, ORDER_TONE } from './AdminLayout';

interface Stats {
  published_books: number; draft_books: number; paid_orders: number; revenue_minor: number; pending_orders: number;
  test_paid_orders: number; test_value_minor: number;
  failed_orders_30d: number; open_submissions: number; open_support: number; payments_needing_review: number;
}

const STEPS = [
  'Books → Create book. Enter the title, author, description, category, language and price in GH₵. Save — it starts as a hidden draft.',
  'Upload the final ebook file (PDF or EPUB). It goes to private storage that customers can never open directly.',
  'Upload the cover image, and a free preview PDF if you have one.',
  'Record the copyright owner and tick “Rights confirmed” only when you hold the right to sell the book.',
  'For an external author: add their agreement under Agreements & royalties, and mark it signed only once it is.',
  'Preview the product page, then Publish. The server refuses to publish if anything required is missing.',
  'Open the public page to confirm it appears and can be bought.',
];

export default function AdminDashboard() {
  useDocumentMeta('Admin dashboard', null, { noindex: true });
  const { data, error, loading, reload } = useApi<{ stats: Stats; recent_orders: { order_number: string; email: string; status: OrderStatus; total_minor: number; created_at: string; is_test: boolean }[] }>('/admin/stats');

  if (loading) return <Spinner />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  const s = data!.stats;
  const cards = [
    { label: 'Published books', value: s.published_books, to: '/admin/books?status=published' },
    { label: 'Drafts & unpublished', value: s.draft_books, to: '/admin/books?status=draft' },
    { label: 'Open submissions', value: s.open_submissions, to: '/admin/submissions' },
    { label: 'Paid orders (real money)', value: s.paid_orders, to: '/admin/orders?status=paid' },
    { label: 'Revenue (real money only)', value: cedis(s.revenue_minor), to: '/admin/orders?status=paid' },
    { label: 'Test orders (no money)', value: `${s.test_paid_orders} · ${cedis(s.test_value_minor)}`, to: '/admin/orders?status=paid' },
    { label: 'Open messages', value: s.open_support, to: '/admin/messages' },
  ];

  return (
    <>
      <AdminHeader title="Dashboard" actions={<ButtonLink to="/admin/books/new"><Plus className="size-4" aria-hidden /> Create book</ButtonLink>} />
      {s.payments_needing_review > 0 && (
        <p className="mb-6 rounded-lg border border-danger/30 bg-danger/[0.06] px-4 py-3 text-danger" role="alert">
          {s.payments_needing_review} payment event(s) need review (amount mismatch or duplicate payment). Check recent orders.
        </p>
      )}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {cards.map((c) => (
          <li key={c.label}>
            <Link to={c.to} className="block rounded-xl border border-ink/12 bg-white/55 p-4 hover:border-ink/30">
              <p className="text-sm text-muted">{c.label}</p>
              <p className="mt-1 font-serif text-3xl">{c.value}</p>
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-10 grid gap-8 xl:grid-cols-2">
        <section className="rounded-2xl border border-ink/12 p-6">
          <h2 className="text-2xl">How to publish a book</h2>
          <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-[15px] text-ink-soft">
            {STEPS.map((t) => <li key={t}>{t}</li>)}
          </ol>
          <p className="mt-4 text-sm text-muted">Unpublishing hides a book from the store but keeps every order and every customer's access to copies they bought.</p>
        </section>
        <section>
          <h2 className="text-2xl">Recent orders</h2>
          {data!.recent_orders.length === 0 ? (
            <p className="mt-3 text-muted">No orders yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-ink/10 border-y border-ink/10">
              {data!.recent_orders.map((o) => (
                <li key={o.order_number} className="flex flex-wrap items-center justify-between gap-2 py-3 text-[15px]">
                  <span>
                    <span className="font-medium">{o.order_number}</span>
                    <span className="block text-sm text-muted">{o.email} · {formatDateTime(o.created_at)}</span>
                  </span>
                  <span className="flex items-center gap-3">{o.is_test && <Badge tone="warning">Test</Badge>}<Badge tone={ORDER_TONE[o.status]}>{o.status}</Badge>{cedis(o.total_minor)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
