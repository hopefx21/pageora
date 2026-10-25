import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Clock, Feather, ShieldCheck, Smartphone } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useStoreConfig } from '../hooks/useLibrary';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import type { BookSummary, Category } from '../lib/types';
import { BookGrid, BookGridSkeleton } from '../components/BookCard';
import { BookCover } from '../components/BookCover';
import { ButtonLink, EmptyState, ErrorState } from '../components/ui';
import { NewsletterForm } from '../components/Footer';
import { authorLine } from '../lib/format';

function SectionHeading({ index, eyebrow, title, link }: { index: string; eyebrow: string; title: string; link?: { to: string; label: string } }) {
  return (
    <div className="mb-10 flex items-end justify-between gap-6 border-b border-ink/15 pb-5">
      <div>
        <p className="eyebrow mb-2">
          <span className="text-muted">{index} —</span> {eyebrow}
        </p>
        <h2 className="text-3xl sm:text-4xl">{title}</h2>
      </div>
      {link && (
        <Link to={link.to} className="hidden shrink-0 items-center gap-1.5 text-sm font-medium text-ink hover:text-brown-deep sm:inline-flex">
          {link.label} <ArrowRight className="size-4" aria-hidden />
        </Link>
      )}
    </div>
  );
}

function HeroCovers({ books }: { books: BookSummary[] | null }) {
  const picks = (books ?? []).slice(0, 3);
  // Middle slot is the most prominent, so the first pick goes there.
  const order = picks.length >= 3 ? [picks[1], picks[0], picks[2]] : picks.length === 2 ? [picks[1], picks[0]] : picks;
  const transforms = ['-rotate-6 -translate-x-[58%] translate-y-6', 'z-10', 'rotate-6 translate-x-[58%] translate-y-6'];
  // While loading show three placeholders; once loaded show only real books (no empty slots).
  const slots = books === null ? [0, 1, 2] : order.map((_, i) => i);
  if (books !== null && picks.length === 0) return null;
  return (
    <div className="relative mx-auto flex h-[340px] w-full max-w-md items-center justify-center sm:h-[420px]" aria-hidden={books === null}>
      <div className="absolute inset-x-6 bottom-6 h-10 rounded-[50%] bg-ink/10 blur-2xl" />
      {slots.map((i) => {
        const b = books === null ? undefined : order[i];
        return (
          <div key={i} className={`absolute w-[42%] transition-transform ${transforms[books !== null && order.length === 1 ? 1 : i]}`}>
            {b ? (
              <Link to={`/books/${b.slug}`} tabIndex={order.length === 1 || i === 1 ? 0 : -1} aria-label={b.title}>
                <BookCover title={b.title} author={authorLine(b.authors)} src={b.cover_url} size="lg" priority />
              </Link>
            ) : (
              <div className="aspect-[2/3] animate-pulse rounded-[3px] bg-paper shadow-book" />
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function Home() {
  useDocumentMeta(null);
  const featured = useApi<{ books: BookSummary[] }>('/books?featured=1&limit=8');
  const latest = useApi<{ books: BookSummary[] }>('/books?sort=newest&limit=8');
  const cats = useApi<{ categories: Category[] }>('/categories');

  // Featured books first, topped up with the newest so the three hero slots are never left empty.
  const heroBooks =
    featured.loading || latest.loading
      ? null
      : [...(featured.data?.books ?? []), ...(latest.data?.books ?? [])].filter((b, i, all) => all.findIndex((x) => x.id === b.id) === i);
  const anyDemo = [...(featured.data?.books ?? []), ...(latest.data?.books ?? [])].some((b) => b.is_demo);

  // Mention paying only once the server confirms purchases are open (never while loading or switched off).
  const config = useStoreConfig();
  const paymentsOpen = config.data?.payments_enabled === true;

  // A book section is shown while loading, on error (so it can be retried) or when it has books;
  // an empty one is hidden. If both are empty, one note explains that the first titles are coming.
  const showSection = (s: { loading: boolean; error: unknown; data: { books: BookSummary[] } | null }) =>
    s.loading || !!s.error || !!s.data?.books.length;
  const showFeatured = showSection(featured);
  const showLatest = showSection(latest);
  // Section numbers follow what is actually shown.
  const sections = [showFeatured && 'featured', 'browse', showLatest && 'latest', 'why'].filter(Boolean) as string[];
  const num = (key: string) => String(sections.indexOf(key) + 1).padStart(2, '0');

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-ink/10">
        <div className="container-page grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[1.1fr_1fr] lg:py-24">
          <div>
            <p className="eyebrow mb-5">A Ghana-first digital bookstore</p>
            <h1 className="text-[2.75rem] leading-[1.02] sm:text-6xl lg:text-[4.4rem]">
              Every page opens a <em className="font-serif italic text-brown-deep">new world.</em>
            </h1>
            <p className="mt-6 max-w-lg text-lg text-ink-soft">
              {paymentsOpen
                ? 'Carefully made ebooks — practical guides, fresh fiction and ideas worth keeping — priced in Ghana cedis and ready to read on your phone the moment you buy.'
                : 'Carefully made ebooks — practical guides, fresh fiction and ideas worth keeping — priced in Ghana cedis and made for reading on your phone.'}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink to="/books" size="lg">
                Browse books <ArrowRight className="size-4" aria-hidden />
              </ButtonLink>
              <ButtonLink to="/submit" variant="secondary" size="lg">
                Publish with us
              </ButtonLink>
            </div>
            <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
              {paymentsOpen ? (
                <li className="flex items-center gap-2"><Smartphone className="size-4 text-brown" aria-hidden /> Mobile Money &amp; card</li>
              ) : (
                <li className="flex items-center gap-2"><Clock className="size-4 text-brown" aria-hidden /> Purchases open soon</li>
              )}
              <li className="flex items-center gap-2"><ShieldCheck className="size-4 text-brown" aria-hidden /> Secure, private downloads</li>
              <li className="flex items-center gap-2"><BookOpen className="size-4 text-brown" aria-hidden /> PDF for any device</li>
            </ul>
          </div>
          <HeroCovers books={heroBooks} />
        </div>
      </section>

      {anyDemo && (
        <div className="border-b border-warning/20 bg-warning/[0.07]">
          <p className="container-page py-3 text-center text-sm text-warning">
            This store is showing <strong>demonstration titles</strong> while Pageora prepares its first releases. They are examples, not books for sale.
          </p>
        </div>
      )}

      {/* Featured (hidden when there are no featured books) */}
      {showFeatured && (
        <section className="container-page pt-20">
          <SectionHeading index={num('featured')} eyebrow="Featured" title="Chosen for you" link={{ to: '/books', label: 'All books' }} />
          {featured.loading ? (
            <BookGridSkeleton count={4} />
          ) : featured.error ? (
            <ErrorState message={featured.error.message} onRetry={featured.reload} />
          ) : (
            <BookGrid books={featured.data!.books.slice(0, 4)} />
          )}
        </section>
      )}

      {/* Nothing published yet: one short note instead of two empty sections */}
      {!showFeatured && !showLatest && (
        <section className="container-page pt-20">
          <EmptyState icon={BookOpen} title="Our first titles are on their way">
            We're finishing, editing and proofreading our launch books. Join the list below to hear the day they arrive.
          </EmptyState>
        </section>
      )}

      {/* Categories */}
      <section className={`container-page ${showFeatured || !showLatest ? 'pt-24' : 'pt-20'}`}>
        <SectionHeading index={num('browse')} eyebrow="Browse" title="Find your next read" link={{ to: '/categories', label: 'All categories' }} />
        {cats.error ? (
          <ErrorState message={cats.error.message} onRetry={cats.reload} />
        ) : (
          <ul className="grid gap-px overflow-hidden rounded-xl border border-ink/10 bg-ink/10 sm:grid-cols-2 lg:grid-cols-3">
            {(cats.data?.categories ?? Array.from({ length: 5 }, () => null)).map((c, i) => (
              <li key={c?.slug ?? i} className="bg-cream">
                {c ? (
                  <Link to={`/books?category=${c.slug}`} className="group flex h-full flex-col p-6 transition-colors hover:bg-cream-deep">
                    <span className="font-serif text-xl group-hover:text-brown-deep">{c.name}</span>
                    <span className="mt-2 text-sm text-muted">{c.description}</span>
                    <span className="mt-4 text-xs font-medium uppercase tracking-[0.14em] text-brown-deep">
                      {c.book_count} {c.book_count === 1 ? 'title' : 'titles'}
                    </span>
                  </Link>
                ) : (
                  <div className="h-36 animate-pulse p-6" />
                )}
              </li>
            ))}
            <li className="bg-ink">
              <Link to="/books" className="flex h-full flex-col justify-between p-6 text-cream hover:bg-ink-soft">
                <span className="font-serif text-xl">Everything</span>
                <span className="mt-6 inline-flex items-center gap-2 text-sm">
                  Browse the full catalogue <ArrowRight className="size-4" aria-hidden />
                </span>
              </Link>
            </li>
          </ul>
        )}
      </section>

      {/* New releases (hidden when there are no books) */}
      {showLatest && (
        <section className="container-page pt-24">
          <SectionHeading index={num('latest')} eyebrow="New releases" title="Fresh on the shelf" link={{ to: '/books?sort=newest', label: 'See newest' }} />
          {latest.loading ? (
            <BookGridSkeleton count={8} />
          ) : latest.error ? (
            <ErrorState message={latest.error.message} onRetry={latest.reload} />
          ) : (
            <BookGrid books={latest.data!.books} />
          )}
        </section>
      )}

      {/* Why Pageora */}
      <section className="mt-24 border-y border-ink/10 bg-cream-deep">
        <div className="container-page py-20">
          <p className="eyebrow mb-3">{num('why')} — Why Pageora</p>
          <h2 className="max-w-2xl text-3xl sm:text-4xl">Books made with care, sold simply.</h2>
          <div className="mt-12 grid gap-10 md:grid-cols-3">
            {[
              { title: 'Edited, not just uploaded', body: 'Before a book goes on sale, it is complete, edited and proofread, with the right to sell it confirmed in writing.' },
              paymentsOpen
                ? { title: 'Pay the way you already pay', body: 'Prices are in Ghana cedis. Pay with Mobile Money or card through a secure, provider-hosted checkout.' }
                : { title: 'Priced in Ghana cedis', body: 'Every price is shown in Ghana cedis. Purchases are not open yet; when they are, payment will go through a secure, provider-hosted checkout.' },
              { title: 'Yours to keep', body: 'Purchases live in your library. Download again on any device whenever you need to.' },
            ].map((f, i) => (
              <div key={f.title}>
                <p className="font-serif text-5xl text-brown-light">{String(i + 1).padStart(2, '0')}</p>
                <h3 className="mt-3 text-xl">{f.title}</h3>
                <p className="mt-2 text-ink-soft">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Author invitation + newsletter */}
      <section className="container-page grid gap-6 pt-24 lg:grid-cols-2">
        <div className="flex flex-col justify-between rounded-2xl bg-ink p-8 text-cream sm:p-10">
          <div>
            <Feather className="size-7 text-brown-light" aria-hidden />
            <h2 className="mt-5 text-3xl text-cream">Have a book worth reading?</h2>
            <p className="mt-3 max-w-md text-cream/75">
              We publish a small number of independent authors under clear, written agreements. Tell us about your manuscript — we review every submission personally.
            </p>
          </div>
          <div className="mt-8">
            <ButtonLink to="/submit" variant="secondary" className="!border-cream !text-cream hover:!bg-cream hover:!text-ink">
              Submit your book
            </ButtonLink>
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-2xl border border-ink/15 p-8 sm:p-10">
          <div>
            <p className="eyebrow">The Pageora letter</p>
            <h2 className="mt-4 text-3xl">Hear about new books first.</h2>
            <p className="mt-3 max-w-md text-ink-soft">One short email when something new is on the shelf. No noise.</p>
          </div>
          <div className="mt-8">
            <NewsletterForm />
          </div>
        </div>
      </section>
    </>
  );
}
