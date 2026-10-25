import { Link } from 'react-router-dom';
import { Receipt } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import type { Order, OrderStatus } from '../../lib/types';
import { cedis, formatDateTime } from '../../lib/format';
import { Badge, ButtonLink, EmptyState, ErrorState, PageHeader, Spinner } from '../../components/ui';

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  paid: { label: 'Paid', tone: 'success' },
  pending: { label: 'Awaiting payment', tone: 'warning' },
  failed: { label: 'Payment failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  refunded: { label: 'Refunded', tone: 'neutral' },
};

export default function Orders() {
  useDocumentMeta('My orders', null, { noindex: true });
  const { data, error, loading, reload } = useApi<{ orders: Order[] }>('/me/orders');

  return (
    <div className="container-page">
      <PageHeader eyebrow="Account" title="Order history" />
      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !data?.orders.length ? (
        <div className="mt-10">
          <EmptyState icon={Receipt} title="No orders yet" action={<ButtonLink to="/books">Browse books</ButtonLink>}>Your purchases will be listed here.</EmptyState>
        </div>
      ) : (
        <ul className="mt-8 space-y-4">
          {data.orders.map((o) => {
            const s = ORDER_STATUS[o.status];
            return (
              <li key={o.order_number} className="rounded-xl border border-ink/12 bg-white/50 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">Order {o.order_number}</p>
                    <p className="text-sm text-muted">{formatDateTime(o.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge tone={s.tone}>{s.label}</Badge>
                    {o.is_test && <Badge tone="warning">Test payment — no money charged</Badge>}
                    <span className="font-medium">{cedis(o.total_minor)}</span>
                  </div>
                </div>
                <ul className="mt-3 border-t border-ink/10 pt-3 text-[15px] text-ink-soft">
                  {o.items.map((i) => (
                    <li key={i.book_id} className="flex justify-between gap-3 py-0.5">
                      <span>{i.slug ? <Link to={`/books/${i.slug}`} className="hover:underline">{i.title}</Link> : i.title}</span>
                      <span>{cedis(i.price_minor)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap gap-3 text-sm">
                  {o.status === 'paid' && <Link to="/library" className="font-medium underline underline-offset-2">Open in library</Link>}
                  {(o.status === 'pending' || o.status === 'failed' || o.status === 'cancelled') && (
                    <>
                      <Link to={`/checkout/${o.order_number}`} className="font-medium underline underline-offset-2">{o.status === 'pending' ? 'Complete payment' : 'Try payment again'}</Link>
                      {o.status === 'pending' && o.latest_payment_status && (
                        <Link to={`/checkout/status/${o.order_number}`} className="text-muted underline underline-offset-2">Check payment status</Link>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
