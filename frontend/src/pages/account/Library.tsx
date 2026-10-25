import { Link } from 'react-router-dom';
import { BookOpen, Download } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { useDownload } from '../../hooks/useLibrary';
import type { LibraryItem } from '../../lib/types';
import { formatDate } from '../../lib/format';
import { BookCover } from '../../components/BookCover';
import { Alert, Button, ButtonLink, EmptyState, ErrorState, PageHeader, Spinner } from '../../components/ui';

export default function Library() {
  useDocumentMeta('My library', null, { noindex: true });
  const { data, error, loading, reload } = useApi<{ items: LibraryItem[] }>('/me/library');
  const dl = useDownload();

  return (
    <div className="container-page">
      <PageHeader eyebrow="Your books" title="My library">
        Everything you've bought or added free, ready to download. Each download link is created fresh and expires after a few minutes — just click again whenever you need it.
      </PageHeader>
      {dl.error && <Alert tone="error" className="mt-6">{dl.error}</Alert>}
      {loading ? (
        <Spinner label="Opening your library" />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !data?.items.length ? (
        <div className="mt-10">
          <EmptyState icon={BookOpen} title="Your library is empty" action={<ButtonLink to="/books">Browse books</ButtonLink>}>
            Books you buy appear here as soon as the payment is confirmed. Paid but don't see a book? Check <Link to="/account/orders" className="underline">your orders</Link> or <Link to="/contact?topic=payment" className="underline">contact us</Link>.
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {data.items.map(({ book, granted_at, order_number, source }) => (
            <li key={book.id} className="flex gap-5">
              <div className="w-28 shrink-0">
                <BookCover title={book.title} author={book.authors.join(', ')} src={book.cover_url} size="sm" />
              </div>
              <div className="flex min-w-0 flex-col">
                <h2 className="text-lg leading-snug">
                  {book.listing_available ? <Link to={`/books/${book.slug}`} className="hover:text-brown-deep">{book.title}</Link> : book.title}
                </h2>
                <p className="text-sm text-muted">{book.authors.join(', ')}</p>
                <p className="mt-1 text-xs text-muted">{book.format} · {source === 'free' ? 'Free' : 'Bought'} · Added {formatDate(granted_at)}</p>
                {order_number && <p className="text-xs text-muted">Order {order_number}</p>}
                <div className="mt-auto pt-3">
                  {book.file_available ? (
                    <Button size="sm" onClick={() => dl.download(book.id)} loading={dl.busyId === book.id}>
                      <Download className="size-4" aria-hidden /> Download
                    </Button>
                  ) : (
                    <p className="text-sm text-warning">File temporarily unavailable — <Link to="/contact" className="underline">contact us</Link>.</p>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
