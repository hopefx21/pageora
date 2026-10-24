import { useState } from 'react';
import { cx } from './ui';

// Rich, bookish tones for the typographic fallback cover (used when no cover image exists).
const PALETTES = [
  { bg: '#171714', fg: '#F5F0E6', accent: '#B08A6A' },
  { bg: '#3B2A20', fg: '#F2E6D5', accent: '#D7B48A' },
  { bg: '#2E3B33', fg: '#EFE8DB', accent: '#C9B27F' },
  { bg: '#5A2A27', fg: '#F5ECE0', accent: '#E0B9A0' },
  { bg: '#23304A', fg: '#EEE8DC', accent: '#C2A878' },
  { bg: '#E5DED1', fg: '#171714', accent: '#8B6548' },
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

interface Props {
  title: string;
  author?: string;
  src?: string | null;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Eager-load covers that appear above the fold. */
  priority?: boolean;
}

export function BookCover({ title, author, src, className, size = 'md', priority }: Props) {
  const [failed, setFailed] = useState(false);
  const p = PALETTES[hash(title) % PALETTES.length];
  const showImage = src && !failed;

  return (
    <div
      className={cx(
        'relative aspect-[2/3] w-full overflow-hidden rounded-[3px] bg-paper',
        size === 'lg' ? 'shadow-book-lg' : 'shadow-book',
        className,
      )}
    >
      {showImage ? (
        <img
          src={src}
          alt={`Cover of ${title}`}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <div
          role="img"
          aria-label={`Cover of ${title}`}
          className="absolute inset-0 flex flex-col justify-between p-[9%]"
          style={{ background: p.bg, color: p.fg }}
        >
          <div className="h-px w-1/3" style={{ background: p.accent }} />
          <p
            className={cx('font-serif leading-[1.05]', size === 'sm' ? 'text-[0.95rem]' : size === 'lg' ? 'text-[2rem]' : 'text-[1.35rem]')}
            style={{ textWrap: 'balance' }}
          >
            {title}
          </p>
          <div>
            {author && (
              <p className={cx('font-sans uppercase tracking-[0.16em]', size === 'sm' ? 'text-[0.5rem]' : 'text-[0.62rem]')} style={{ color: p.accent }}>
                {author}
              </p>
            )}
            <p className={cx('mt-2 font-serif', size === 'sm' ? 'text-[0.55rem]' : 'text-[0.7rem]')} style={{ opacity: 0.7 }}>
              pageora.
            </p>
          </div>
        </div>
      )}
      {/* Spine highlight for a physical-book feel */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-[6%]"
        style={{ background: 'linear-gradient(90deg, rgba(0,0,0,0.22), rgba(255,255,255,0.08) 60%, transparent)' }}
      />
    </div>
  );
}
