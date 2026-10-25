import { Link } from 'react-router-dom';
import type { BookSummary } from '../lib/types';
import { authorLine, cedis } from '../lib/format';
import { BookCover } from './BookCover';
import { DemoBadge } from './ui';

export function BookCard({ book, priority }: { book: BookSummary; priority?: boolean }) {
  const author = authorLine(book.authors);
  return (
    <article className="group relative flex flex-col">
      <Link to={`/books/${book.slug}`} className="block rounded-[3px] focus-visible:outline-offset-4" aria-label={`${book.title} by ${author}`}>
        <div className="transition-transform duration-300 ease-out group-hover:-translate-y-1">
          <BookCover title={book.title} author={author} src={book.cover_url} priority={priority} />
        </div>
      </Link>
      <div className="mt-4 flex flex-1 flex-col">
        {book.category && <p className="eyebrow mb-1.5 !text-[0.66rem] !tracking-[0.14em]">{book.category.name}</p>}
        <h3 className="text-lg leading-snug">
          <Link to={`/books/${book.slug}`} className="hover:text-brown-deep">
            {book.title}
          </Link>
        </h3>
        <p className="mt-0.5 text-sm text-muted">{author}</p>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
          <span className="font-medium">{book.access_type === 'free' ? 'Free' : cedis(book.price_minor)}</span>
          <span className="text-xs text-muted">· {book.format}</span>
          {book.is_demo && <DemoBadge className="ml-auto" />}
        </div>
      </div>
    </article>
  );
}

export function BookGrid({ books, priorityCount = 0 }: { books: BookSummary[]; priorityCount?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4">
      {books.map((b, i) => (
        <BookCard key={b.id} book={b} priority={i < priorityCount} />
      ))}
    </div>
  );
}

export function BookGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="animate-pulse">
          <div className="aspect-[2/3] rounded-[3px] bg-paper" />
          <div className="mt-4 h-3 w-1/3 rounded bg-paper" />
          <div className="mt-2 h-4 w-4/5 rounded bg-paper" />
          <div className="mt-2 h-3 w-1/2 rounded bg-paper" />
        </div>
      ))}
    </div>
  );
}
