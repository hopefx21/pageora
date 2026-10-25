import { Link, useSearchParams } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { formatDate } from '../../lib/format';
import { Badge, EmptyState, ErrorState, Spinner, cx } from '../../components/ui';
import { AdminHeader, SUBMISSION_STATUS } from './AdminLayout';

interface Row {
  id: string; reference: string; full_name: string; email: string; pen_name: string | null; working_title: string;
  genre: string | null; status: string; created_at: string; decided_at: string | null; converted_book_id: string | null;
  category: { name: string } | null;
}

const FILTERS = [
  { v: 'open', l: 'To review' },
  { v: 'accepted', l: 'Accepted' },
  { v: 'rejected', l: 'Not accepted' },
  { v: 'all', l: 'All' },
];

export default function AdminSubmissions() {
  useDocumentMeta('Admin · Submissions', null, { noindex: true });
  const [params, setParams] = useSearchParams();
  const status = FILTERS.some((f) => f.v === params.get('status')) ? params.get('status')! : 'open';
  const { data, error, loading, reload } = useApi<{ submissions: Row[] }>(`/admin/submissions?status=${status}`);

  return (
    <>
      <AdminHeader title="Submissions">
        Books proposed by independent authors through the Submit a Book form. Nothing here is published automatically.
      </AdminHeader>
      <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="Filter">
        {FILTERS.map((f) => (
          <button key={f.v} type="button" aria-pressed={status === f.v} onClick={() => setParams(f.v === 'open' ? {} : { status: f.v })}
            className={cx('rounded-full border px-3 py-1.5 text-sm', status === f.v ? 'border-ink bg-ink text-cream' : 'border-ink/15 text-ink-soft hover:border-ink/40')}>
            {f.l}
          </button>
        ))}
      </div>
      {loading ? <Spinner /> : error ? <ErrorState message={error.message} onRetry={reload} /> : !data!.submissions.length ? (
        <EmptyState icon={Inbox} title={status === 'open' ? 'Nothing waiting for review' : 'No submissions here'}>
          New submissions from <Link to="/submit" className="underline">Submit a Book</Link> appear here as “Pending review”.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-ink/10 border-y border-ink/10">
          {data!.submissions.map((s) => {
            const st = SUBMISSION_STATUS[s.status] ?? { label: s.status, tone: 'neutral' as const };
            return (
              <li key={s.id}>
                <Link to={`/admin/submissions/${s.id}`} className="flex flex-col gap-1 py-4 hover:bg-white/40 sm:flex-row sm:items-center sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-serif text-lg">{s.working_title}</p>
                    <p className="text-sm text-muted">{s.pen_name || s.full_name} · {s.category?.name ?? s.genre ?? 'No category'} · {s.reference}</p>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <Badge tone={st.tone}>{st.label}</Badge>
                    {s.converted_book_id && <Badge tone="brown">Draft book created</Badge>}
                    <span className="text-muted">{formatDate(s.created_at)}</span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
