import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import type { Category } from '../lib/types';
import { ErrorState, PageHeader, Spinner } from '../components/ui';

export default function Categories() {
  useDocumentMeta('Categories', 'Browse Pageora ebooks by category: money, business, fiction, personal growth, culture and history.');
  const { data, error, loading, reload } = useApi<{ categories: Category[] }>('/categories');
  return (
    <div className="container-page">
      <PageHeader eyebrow="Browse" title="Categories">
        A small, carefully chosen shelf — organised so you can find the right book quickly.
      </PageHeader>
      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : (
        <ul className="mt-10 divide-y divide-ink/10 border-y border-ink/10">
          {data!.categories.map((c, i) => (
            <li key={c.slug}>
              <Link to={`/books?category=${c.slug}`} className="group grid grid-cols-[3rem_1fr_auto] items-baseline gap-4 py-7 sm:grid-cols-[4rem_1fr_auto]">
                <span className="font-serif text-2xl text-brown-light">{String(i + 1).padStart(2, '0')}</span>
                <span>
                  <span className="block font-serif text-2xl transition-colors group-hover:text-brown-deep sm:text-3xl">{c.name}</span>
                  {c.description && <span className="mt-1 block text-muted">{c.description}</span>}
                </span>
                <span className="flex items-center gap-2 text-sm text-muted">
                  <span className="hidden sm:inline">{c.book_count} {c.book_count === 1 ? 'title' : 'titles'}</span>
                  <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
