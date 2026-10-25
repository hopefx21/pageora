import { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { Alert, Badge, EmptyState, ErrorState, Spinner } from '../../components/ui';
import { AdminHeader } from './AdminLayout';

interface Msg { id: string; name: string; email: string; topic: string; order_number: string | null; message: string; status: 'open' | 'in_progress' | 'resolved'; created_at: string }

export default function AdminMessages() {
  useDocumentMeta('Admin · Messages', null, { noindex: true });
  const { data, error, loading, reload } = useApi<{ requests: Msg[] }>('/admin/support');
  const [err, setErr] = useState<string | null>(null);
  const setStatus = async (id: string, status: Msg['status']) => {
    try { await api(`/admin/support/${id}`, { method: 'PATCH', body: { status } }); reload(); } catch (e) { setErr(errorMessage(e)); }
  };
  return (
    <>
      <AdminHeader title="Messages">
        Messages from the contact form. Reply from your own email to the address shown — Pageora doesn't send replies for you yet.
      </AdminHeader>
      {err && <Alert tone="error" className="mb-4">{err}</Alert>}
      {loading ? <Spinner /> : error ? <ErrorState message={error.message} onRetry={reload} /> : !data!.requests.length ? (
        <EmptyState icon={MessageSquare} title="No messages yet" />
      ) : (
        <ul className="space-y-3">
          {data!.requests.map((m) => (
            <li key={m.id} className="rounded-xl border border-ink/12 bg-white/50 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{m.name}</p>
                <a href={`mailto:${m.email}`} className="text-sm underline">{m.email}</a>
                <Badge tone="brown">{m.topic}</Badge>
                {m.order_number && <span className="text-sm text-muted">Order {m.order_number}</span>}
                <span className="ml-auto text-xs text-muted">{formatDateTime(m.created_at)}</span>
              </div>
              <p className="mt-2 whitespace-pre-line text-[15px] text-ink-soft">{m.message}</p>
              <label className="mt-3 inline-flex items-center gap-2 text-sm">
                Status
                <select className="input !w-auto !py-1.5" value={m.status} onChange={(e) => setStatus(m.id, e.target.value as Msg['status'])}>
                  <option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option>
                </select>
              </label>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
