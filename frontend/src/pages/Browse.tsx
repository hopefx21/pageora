import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SearchX } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import type { BookSummary, Category } from '../lib/types';
import { BookGrid, BookGridSkeleton } from '../components/BookCard';
import { Button, EmptyState, ErrorState, PageHeader, cx } from '../components/ui';

const SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
];
const PAGE_SIZE = 24;

export default function Browse() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const category = params.get('category') ?? '';
  const sort = params.get('sort') ?? 'newest';
  const access = params.get('access') === 'free' ? 'free' : '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);

  const cats = useApi<{ categories: Category[] }>('/categories');
  const activeCat = cats.data?.categories.find((c) => c.slug === category);
  useDocumentMeta(activeCat ? activeCat.name : q ? `Search: ${q}` : 'Browse books', activeCat?.description);

  const query = new URLSearchParams({ sort, page: String(page), limit: String(PAGE_SIZE) });
  if (q) query.set('q', q);
  if (category) query.set('category', category);
  if (access) query.set('access', access);
  const books = useApi<{ books: BookSummary[]; total: number }>(`/books?${query}`);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next);
  };

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    update({ q: draft.trim() || null });
  };

  const total = books.data?.total ?? 0;
  const pages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="container-page">
      <PageHeader eyebrow="The catalogue" title={activeCat ? activeCat.name : 'Browse books'}>
        {activeCat?.description ?? 'Search by title or author, filter by category and sort by what matters to you.'}
      </PageHeader>

      <div className="sticky top-16 z-20 -mx-4 border-b border-ink/10 bg-cream/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <form role="search" onSubmit={onSearch} className="relative flex-1">
            <label htmlFor="browse-q" className="sr-only">Search books</label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input id="browse-q" type="search" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Search titles, authors, topics…" className="input !rounded-full !pl-10" />
          </form>
          <div className="flex gap-3">
            <label htmlFor="browse-cat" className="sr-only">Category</label>
            <select id="browse-cat" value={category} onChange={(e) => update({ category: e.target.value || null })} className="input !w-auto min-w-0 flex-1 !rounded-full md:flex-none">
              <option value="">All categories</option>
              {cats.data?.categories.map((c) => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
            </select>
            <label htmlFor="browse-sort" className="sr-only">Sort by</label>
            <select id="browse-sort" value={sort} onChange={(e) => update({ sort: e.target.value })} className="input !w-auto min-w-0 flex-1 !rounded-full md:flex-none">
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>
        {cats.data && (
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            <button
              type="button"
              onClick={() => update({ access: access ? null : 'free' })}
              aria-pressed={!!access}
              className={cx('shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition-colors', access ? 'border-brown bg-brown text-white' : 'border-brown/40 text-brown-deep hover:border-brown')}
            >
              Free to read
            </button>
            {[{ slug: '', name: 'All' }, ...cats.data.categories].map((c) => (
              <button
                key={c.slug}
                type="button"
                onClick={() => update({ category: c.slug || null })}
                aria-pressed={category === c.slug}
                className={cx(
                  'shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition-colors',
                  category === c.slug ? 'border-ink bg-ink text-cream' : 'border-ink/15 text-ink-soft hover:border-ink/40',
                )}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <section className="pt-8" aria-live="polite" aria-busy={books.loading}>
        {!books.loading && !books.error && (
          <p className="mb-6 text-sm text-muted">
            {total} {total === 1 ? 'book' : 'books'}
            {q && <> matching “<span className="text-ink">{q}</span>”</>}
          </p>
        )}
        {books.loading ? (
          <BookGridSkeleton />
        ) : books.error ? (
          <ErrorState message={books.error.message} onRetry={books.reload} />
        ) : books.data?.books.length ? (
          <>
            <BookGrid books={books.data.books} priorityCount={4} />
            {pages > 1 && (
              <nav className="mt-14 flex items-center justify-center gap-3" aria-label="Pagination">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>Previous</Button>
                <span className="text-sm text-muted">Page {page} of {pages}</span>
                <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>Next</Button>
              </nav>
            )}
          </>
        ) : (
          <EmptyState
            icon={SearchX}
            title="No books found"
            action={(q || category) && <Button variant="secondary" onClick={() => setParams({})}>Clear search and filters</Button>}
          >
            {q || category ? 'Try a different word, or browse all categories.' : 'The shelf is empty for now. Please check back soon.'}
          </EmptyState>
        )}
      </section>
    </div>
  );
}
