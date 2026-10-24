import { Link } from 'react-router-dom';
import { cx } from './ui';

export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <Link to="/" className={cx('inline-flex items-baseline font-serif text-[1.65rem] leading-none tracking-[-0.03em]', light ? 'text-cream' : 'text-ink', className)} aria-label="Pageora home">
      pageora<span className="text-brown-light">.</span>
    </Link>
  );
}
