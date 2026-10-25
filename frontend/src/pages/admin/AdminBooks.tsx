import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookCopy, Plus } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { cedis, formatDate } from '../../lib/format';
import { BookCover } from '../../components/BookCover';
import { Badge, ButtonLink, EmptyState, ErrorState, Spinner, cx } from '../../components/ui';
import { AdminHeader, BOOK_STATUS } from './AdminLayout';
import type { AdminBook } from './types';

const FILTERS = ['all', 'draft', 'published', 'unpublished', 'archived'] as const;

export default function AdminBooks() {
  useDocumentMeta('Admin · Books', null, { noindex: true });
  const [params, setParams] = useSearchParams();
  const status = (FILTERS as readonly string[]).includes(params.get('status') ?? '') ? params.get('status')! : 'all';
  const [q, setQ] = useState('');
  const query = new URLSearchParams({ status });
  if (q.trim()) query.set('q', q.trim());
  const { data, error, loading, reload } = useApi<{ books: AdminBook[] }>(`/admin/books?${query}`);

  return (
    <>
      <AdminHeader title="Books" actions={<ButtonLink to="/admin/books/new"><Plus className="size-4" aria-hidden /> Create book</ButtonLink>}>
        Drafts are never visible to customers. Only published books appear in the store.
      </AdminHeader>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={status === f}
              onClick={() => setParams(f === 'all' ? {} : { status: f })}
              className={cx('rounded-full border px-3 py-1.5 text-sm capitalize', status === f ? 'border-ink bg-ink text-cream' : 'border-ink/15 text-ink-soft hover:border-ink/40')}
            >
              {f}
            </button>
          ))}
        </div>
        <label className="sm:ml-auto">
          <span className="sr-only">Search titles</span>
          <input className="input !rounded-full sm:w-64" type="search" placeholder="Search titles…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {loading ? <Spinner /> : error ? <ErrorState message={error.message} onRetry={reload} /> : !data!.books.length ? (
        <EmptyState icon={BookCopy} title="No books here" action={<ButtonLink to="/admin/books/new">Create your first book</ButtonLink>}>
          Create a book to start. It will be saved as a draft until you publish it.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-ink/10 border-y border-ink/10">
          {data!.books.map((b) => {
            const st = BOOK_STATUS[b.status];
            return (
              <li key={b.id}>
                <Link to={`/admin/books/${b.id}`} className="flex gap-4 py-4 hover:bg-white/40">
                  <div className="w-12 shrink-0"><BookCover title={b.title} src={b.cover_url} size="sm" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="font-serif text-lg leading-snug">{b.title}</p>
                    <p className="text-sm text-muted">{b.authors.map((a) => a.name).join(', ') || 'No author yet'} · {b.category?.name ?? 'No category'}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {b.is_demo && <Badge tone="warning">Demo</Badge>}
                      {b.source === 'partner' && <Badge tone="brown">Partner author</Badge>}
                      {!b.has_file && <Badge tone="danger">No ebook file</Badge>}
                      <span className="text-muted">Updated {formatDate(b.updated_at)}</span>
                    </div>
                  </div>
                  <p className="shrink-0 font-medium">{b.price_minor > 0 ? cedis(b.price_minor) : '—'}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
