import { useSearchParams } from 'react-router-dom';
import { Receipt } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { cedis, formatDateTime } from '../../lib/format';
import type { OrderStatus } from '../../lib/types';
import { Badge, EmptyState, ErrorState, Spinner, cx } from '../../components/ui';
import { AdminHeader, ORDER_TONE, tableClass, tdClass, thClass } from './AdminLayout';

interface Row { id: string; is_test: boolean; order_number: string; email: string; status: OrderStatus; total_minor: number; created_at: string; paid_at: string | null; order_items: { title_snapshot: string }[] }
const FILTERS = ['all', 'paid', 'pending', 'failed', 'cancelled', 'refunded'] as const;

export default function AdminOrders() {
  useDocumentMeta('Admin · Orders', null, { noindex: true });
  const [params, setParams] = useSearchParams();
  const status = (FILTERS as readonly string[]).includes(params.get('status') ?? '') ? params.get('status')! : 'all';
  const { data, error, loading, reload } = useApi<{ orders: Row[] }>(`/admin/orders?status=${status}`);
  return (
    <>
      <AdminHeader title="Orders">Orders are created by the server with catalogue prices. They're marked paid only after the payment provider confirms.</AdminHeader>
      <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button key={f} type="button" aria-pressed={status === f} onClick={() => setParams(f === 'all' ? {} : { status: f })}
            className={cx('rounded-full border px-3 py-1.5 text-sm capitalize', status === f ? 'border-ink bg-ink text-cream' : 'border-ink/15 text-ink-soft hover:border-ink/40')}>{f}</button>
        ))}
      </div>
      {loading ? <Spinner /> : error ? <ErrorState message={error.message} onRetry={reload} /> : !data!.orders.length ? (
        <EmptyState icon={Receipt} title="No orders">Orders appear here when customers check out.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Order</th><th className={thClass}>Customer</th><th className={thClass}>Books</th><th className={thClass}>Status</th><th className={thClass}>Total</th></tr></thead>
            <tbody>
              {data!.orders.map((o) => (
                <tr key={o.id}>
                  <td className={tdClass}><p className="font-medium">{o.order_number}</p><p className="text-xs text-muted">{formatDateTime(o.created_at)}</p></td>
                  <td className={tdClass + ' text-sm'}>{o.email}</td>
                  <td className={tdClass + ' text-sm'}>{o.order_items.map((i) => i.title_snapshot).join(', ')}</td>
                  <td className={tdClass}><Badge tone={ORDER_TONE[o.status]}>{o.status}</Badge>{o.is_test && <Badge tone="warning" className="ml-1">Test — no money</Badge>}</td>
                  <td className={tdClass}>{cedis(o.total_minor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
