import { Link, useLocation, useParams } from 'react-router-dom';
import { BookOpen, Check, Download, Eye, FileText, Globe, Lock, ShoppingBag } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useClaimFree, useDownload, useOwnedBookIds, useStartCheckout, useStoreConfig } from '../hooks/useLibrary';
import { useCart } from '../context/CartContext';
import type { BookDetail as Book, BookSummary } from '../lib/types';
import { authorLine, cedis, formatDate } from '../lib/format';
import { BookCover } from '../components/BookCover';
import { BookGrid } from '../components/BookCard';
import { Alert, Button, ButtonLink, DemoBadge, ErrorState, Spinner, buttonClass } from '../components/ui';
import NotFound from './NotFound';

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i} className="mb-4 last:mb-0">
          {p}
        </p>
      ))}
    </>
  );
}

/** Buying notes. The payment lines appear only when payments are switched on, so the page never promises a checkout that isn't open. */
function Trust({ payments }: { payments: boolean }) {
  return (
    <ul className="mt-6 space-y-2.5 border-t border-ink/10 pt-5 text-sm text-ink-soft">
      {payments && (
        <>
          <li className="flex gap-2.5"><Lock className="mt-0.5 size-4 shrink-0 text-brown" aria-hidden /> Pay securely with Mobile Money or card on our payment partner's checkout.</li>
          <li className="flex gap-2.5"><Download className="mt-0.5 size-4 shrink-0 text-brown" aria-hidden /> Your book appears in your library as soon as payment is confirmed.</li>
        </>
      )}
      <li className="flex gap-2.5"><BookOpen className="mt-0.5 size-4 shrink-0 text-brown" aria-hidden /> Licensed for your personal reading. <Link to="/refunds" className="underline underline-offset-2">Refund policy</Link></li>
    </ul>
  );
}

const FREE_TRUST = (
  <ul className="mt-6 space-y-2.5 border-t border-ink/10 pt-5 text-sm text-ink-soft">
    <li className="flex gap-2.5"><BookOpen className="mt-0.5 size-4 shrink-0 text-brown" aria-hidden /> Free with a Pageora account. No payment details needed.</li>
    <li className="flex gap-2.5"><Download className="mt-0.5 size-4 shrink-0 text-brown" aria-hidden /> It stays in your library to download whenever you like.</li>
  </ul>
);

function PreviewPanel({ book }: { book: Book }) {
  return (
    <div className="rounded-2xl border border-ink/12 bg-white/55 p-6">
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-serif text-4xl">{book.access_type === 'free' ? 'Free' : book.price_minor > 0 ? cedis(book.price_minor) : 'No price yet'}</p>
        <p className="text-sm text-muted">{book.format} ebook</p>
      </div>
      <Button size="lg" className="mt-5 w-full" disabled>Buy now</Button>
      <p className="mt-2 text-xs text-muted">Buying is switched off in admin preview.</p>
      {book.access_type === 'free' ? FREE_TRUST : <Trust payments />}
    </div>
  );
}

function PurchasePanel({ book }: { book: Book }) {
  const location = useLocation();
  const cart = useCart();
  const { owned, loading: ownedLoading, reload: reloadOwned } = useOwnedBookIds();
  const free = useClaimFree(reloadOwned);
  const config = useStoreConfig();
  const { start, busy, error } = useStartCheckout();
  const dl = useDownload();
  const isOwned = owned.has(book.id);
  const inCart = cart.has(book.id);
  const demoBlocked = book.is_demo && config.data && !config.data.demo_purchases_enabled;

  return (
    <div className="rounded-2xl border border-ink/12 bg-white/55 p-6">
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-serif text-4xl">{book.access_type === 'free' ? 'Free' : cedis(book.price_minor)}</p>
        <p className="text-sm text-muted">{book.format} ebook</p>
      </div>

      {isOwned ? (
        <div className="mt-5 space-y-3">
          <Alert tone="success" title="In your library">You own this book. Download it any time.</Alert>
          <Button className="w-full" onClick={() => dl.download(book.id)} loading={dl.busyId === book.id}>
            <Download className="size-4" aria-hidden /> Download
          </Button>
          {dl.error && <Alert tone="error">{dl.error}</Alert>}
          <ButtonLink to="/library" variant="ghost" className="w-full">Go to my library</ButtonLink>
        </div>
      ) : book.access_type === 'free' ? (
        <div className="mt-5 space-y-3">
          <Button className="w-full" size="lg" onClick={() => free.claim(book.id, location.pathname)} loading={free.busy} disabled={ownedLoading}>
            Get it free
          </Button>
          {free.error && <Alert tone="error">{free.error}</Alert>}
        </div>
      ) : config.data && !config.data.payments_enabled ? (
        <div className="mt-5">
          <Alert tone="info" title="Purchases open soon">This book will be available to buy shortly. Our free stories are ready to read now.</Alert>
        </div>
      ) : demoBlocked ? (
        <div className="mt-5">
          <Alert tone="warning" title="Demonstration title">This listing shows how a book page will look. It isn't available to buy.</Alert>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          <Button className="w-full" size="lg" onClick={() => start([book.id], location.pathname)} loading={busy} disabled={ownedLoading}>
            Buy now
          </Button>
          {inCart ? (
            <ButtonLink to="/cart" variant="secondary" className="w-full">
              <Check className="size-4" aria-hidden /> In your cart — view cart
            </ButtonLink>
          ) : (
            <Button variant="secondary" className="w-full" onClick={() => cart.add(book)}>
              <ShoppingBag className="size-4" aria-hidden /> Add to cart
            </Button>
          )}
          {error && <Alert tone="error">{error}</Alert>}
          {book.is_demo && <p className="text-xs text-warning">Demonstration title — test purchases only. No real money moves in test mode.</p>}
        </div>
      )}
      {book.access_type === 'free' ? FREE_TRUST : <Trust payments={!!config.data?.payments_enabled} />}
    </div>
  );
}

/** The book page itself. Used by the public page and by the admin preview (preview = no buying). */
export function BookDetailView({ book, related, preview }: { book: Book; related: BookSummary[]; preview?: boolean }) {
  const author = authorLine(book.authors);
  const facts = [
    { icon: FileText, label: 'Format', value: book.format },
    book.page_count ? { icon: BookOpen, label: 'Length', value: `About ${book.page_count} pages` } : null,
    { icon: Globe, label: 'Language', value: book.language },
  ].filter(Boolean) as { icon: typeof FileText; label: string; value: string }[];
  const panel = preview ? <PreviewPanel book={book} /> : <PurchasePanel book={book} />;

  return (
    <div className="container-page">
      <nav aria-label="Breadcrumb" className="pt-6 text-sm text-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li><Link to="/books" className="hover:text-ink">Books</Link></li>
          {book.category && (
            <>
              <li aria-hidden>/</li>
              <li><Link to={`/books?category=${book.category.slug}`} className="hover:text-ink">{book.category.name}</Link></li>
            </>
          )}
        </ol>
      </nav>

      <div className="grid gap-10 pt-8 lg:grid-cols-[minmax(0,340px)_1fr] lg:gap-16">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="mx-auto max-w-[260px] sm:max-w-[300px] lg:max-w-none">
            <BookCover title={book.title} author={author} src={book.cover_url} size="lg" priority />
          </div>
          {book.preview_url && (
            <a href={book.preview_url} target="_blank" rel="noopener noreferrer" className={buttonClass('ghost', 'md', 'mt-5 w-full border border-ink/15')}>
              <Eye className="size-4" aria-hidden /> Read a free preview
            </a>
          )}
        </div>

        <div className="min-w-0">
          {book.is_demo && <DemoBadge className="mb-4" />}
          {book.category && <p className="eyebrow">{book.category.name}</p>}
          <h1 className="mt-3 text-4xl sm:text-5xl">{book.title}</h1>
          {book.subtitle && <p className="mt-3 font-serif text-xl italic text-ink-soft">{book.subtitle}</p>}
          <p className="mt-4 text-lg">
            by{' '}
            {book.authors.length === 0 ? <span className="text-muted">(no author yet)</span> : book.authors.map((a, i) => (
              <span key={a.slug}>
                {i > 0 && (i === book.authors.length - 1 ? ' & ' : ', ')}
                <a href={`#author-${a.slug}`} className="font-medium underline decoration-ink/20 underline-offset-4 hover:decoration-brown">{a.name}</a>
              </span>
            ))}
          </p>

          <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3 border-y border-ink/10 py-4 text-sm">
            {facts.map((f) => (
              <div key={f.label} className="flex items-center gap-2">
                <f.icon className="size-4 text-brown" aria-hidden />
                <dt className="text-muted">{f.label}:</dt>
                <dd className="font-medium">{f.value}</dd>
              </div>
            ))}
            {book.published_at && (
              <div className="flex items-center gap-2">
                <dt className="text-muted">Published:</dt>
                <dd className="font-medium">{formatDate(book.published_at)}</dd>
              </div>
            )}
          </dl>

          <div className="mt-8 grid gap-10 xl:grid-cols-[1fr_320px]">
            <div className="min-w-0 xl:order-1">
              <div className="xl:hidden">{panel}</div>
              {book.description && (
                <section className="prose-pageora mt-10 text-[17px] xl:mt-0">
                  <h2 className="!mt-0 sr-only">About this book</h2>
                  <Paragraphs text={book.description} />
                </section>
              )}
              {book.contents && (
                <section className="mt-10">
                  <h2 className="text-2xl">Contents</h2>
                  <ol className="mt-4 space-y-2 border-l border-brown/30 pl-5 text-ink-soft">
                    {book.contents.split('\n').filter(Boolean).map((line, i) => (
                      <li key={i}>{line.replace(/^\s*[-•\d.]+\s*/, '')}</li>
                    ))}
                  </ol>
                </section>
              )}
              {book.authors.some((a) => a.bio) && (
                <section className="mt-12 border-t border-ink/10 pt-8">
                  <h2 className="text-2xl">About the {book.authors.length > 1 ? 'authors' : 'author'}</h2>
                  {book.authors.map((a) => (
                    <div key={a.slug} id={`author-${a.slug}`} className="mt-5 scroll-mt-24">
                      <h3 className="text-lg">{a.name}</h3>
                      {a.bio && <div className="prose-pageora mt-2"><Paragraphs text={a.bio} /></div>}
                    </div>
                  ))}
                </section>
              )}
            </div>
            <aside className="hidden xl:order-2 xl:block">
              <div className="sticky top-24">{panel}</div>
            </aside>
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-24">
          <div className="mb-8 border-b border-ink/15 pb-4">
            <p className="eyebrow mb-2">More like this</p>
            <h2 className="text-3xl">Related titles</h2>
          </div>
          <BookGrid books={related} />
        </section>
      )}
    </div>
  );
}

export default function BookDetail() {
  const { slug } = useParams();
  const { data, error, loading, reload } = useApi<{ book: Book; related: BookSummary[] }>(`/books/${slug}`);
  const book = data?.book;
  useDocumentMeta(book ? `${book.title} by ${authorLine(book.authors)}` : null, book?.subtitle ?? book?.description?.slice(0, 160), { image: book?.cover_url });

  if (loading) return <Spinner label="Opening the book" />;
  if (error?.status === 404) return <NotFound title="We couldn't find that book" message="It may have been moved or is no longer listed." />;
  if (error || !book) return <div className="container-page"><ErrorState message={error?.message ?? 'Unknown error'} onRetry={reload} /></div>;
  return <BookDetailView book={book} related={data!.related} />;
}
