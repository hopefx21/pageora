import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, LayoutDashboard, LogOut, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { cx } from './ui';

const NAV = [
  { to: '/books', label: 'Browse' },
  { to: '/categories', label: 'Categories' },
  { to: '/about', label: 'About' },
  { to: '/submit', label: 'Submit a Book' },
  { to: '/help', label: 'Help' },
];

function SearchBox({ onDone, autoFocus, id }: { onDone?: () => void; autoFocus?: boolean; id: string }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/books?q=${encodeURIComponent(term)}` : '/books');
    onDone?.();
  };
  return (
    <form role="search" onSubmit={submit} className="relative w-full">
      <label htmlFor={id} className="sr-only">
        Search books and authors
      </label>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        id={id}
        type="search"
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search titles, authors…"
        className="h-10 w-full rounded-full border border-ink/15 bg-white/60 pl-9 pr-4 text-sm placeholder:text-muted/80 focus:border-brown focus:bg-white focus:outline-none focus:ring-2 focus:ring-brown/20"
      />
    </form>
  );
}

function AccountMenu() {
  const { me, session, isAdmin, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!session) {
    return (
      <Link to="/signin" className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-3 text-sm font-medium hover:bg-ink/5">
        <User className="size-4" aria-hidden />
        <span className="hidden sm:inline">Sign in</span>
      </Link>
    );
  }

  const item = 'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm hover:bg-cream';
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-sm font-medium hover:bg-ink/5"
      >
        <User className="size-4" aria-hidden />
        <span className="hidden max-w-[9rem] truncate sm:inline">{me?.display_name || 'Account'}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-ink/10 bg-white p-1.5 shadow-xl">
          <p className="truncate px-3 py-2 text-xs text-muted">{me?.email ?? session.user.email}</p>
          <Link role="menuitem" to="/library" className={item} onClick={() => setOpen(false)}>
            <BookOpen className="size-4" aria-hidden /> My library
          </Link>
          <Link role="menuitem" to="/account/orders" className={item} onClick={() => setOpen(false)}>
            <ShoppingBag className="size-4" aria-hidden /> Orders
          </Link>
          <Link role="menuitem" to="/account" className={item} onClick={() => setOpen(false)}>
            <User className="size-4" aria-hidden /> Account
          </Link>
          {isAdmin && (
            <Link role="menuitem" to="/admin" className={item} onClick={() => setOpen(false)}>
              <LayoutDashboard className="size-4" aria-hidden /> Admin
            </Link>
          )}
          <div className="my-1 border-t border-ink/10" />
          <button
            role="menuitem"
            type="button"
            className={item}
            onClick={async () => {
              setOpen(false);
              await signOut();
              navigate('/');
            }}
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { count } = useCart();
  const { session } = useAuth();
  const location = useLocation();

  useEffect(() => setMenuOpen(false), [location.pathname, location.search]);
  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-40 border-b border-ink/10 bg-cream/90 backdrop-blur supports-[backdrop-filter]:bg-cream/80">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded focus:bg-ink focus:px-3 focus:py-2 focus:text-cream">
        Skip to content
      </a>
      <div className="container-page flex h-16 items-center gap-4">
        <button
          type="button"
          className="-ml-2 inline-flex size-10 items-center justify-center rounded-full hover:bg-ink/5 lg:hidden"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
        >
          {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
        <Logo />
        <nav aria-label="Main" className="ml-4 hidden lg:block xl:ml-6">
          <ul className="flex items-center gap-1">
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink
                  to={n.to}
                  className={({ isActive }) =>
                    cx('whitespace-nowrap rounded-full px-3 py-2 text-[14px] font-medium transition-colors', isActive ? 'text-brown-deep' : 'text-ink-soft hover:text-ink')
                  }
                >
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto hidden w-56 xl:w-64 md:block">
          <SearchBox id="header-search" />
        </div>
        <div className="ml-auto flex items-center md:ml-2">
          {session && (
            <Link to="/library" className="hidden h-10 items-center gap-2 rounded-full px-3 text-sm font-medium hover:bg-ink/5 sm:inline-flex">
              <BookOpen className="size-4" aria-hidden />
              Library
            </Link>
          )}
          <AccountMenu />
          <Link to="/cart" className="relative inline-flex size-10 items-center justify-center rounded-full hover:bg-ink/5" aria-label={`Cart, ${count} item${count === 1 ? '' : 's'}`}>
            <ShoppingBag className="size-5" aria-hidden />
            {count > 0 && (
              <span className="absolute right-0.5 top-0.5 inline-flex min-w-[1.15rem] items-center justify-center rounded-full bg-brown px-1 text-[11px] font-semibold leading-[1.15rem] text-white">
                {count}
              </span>
            )}
          </Link>
        </div>
      </div>

      {menuOpen && (
        <div id="mobile-menu" className="fixed inset-x-0 bottom-0 top-16 z-40 overflow-y-auto bg-cream lg:hidden">
          <div className="container-page py-5">
            <SearchBox id="mobile-search" onDone={() => setMenuOpen(false)} />
            <nav aria-label="Mobile" className="mt-6">
              <ul className="divide-y divide-ink/10 border-y border-ink/10">
                {[{ to: '/', label: 'Home' }, ...NAV, ...(session ? [{ to: '/library', label: 'My library' }, { to: '/account/orders', label: 'Orders' }] : [{ to: '/signin', label: 'Sign in' }])].map((n) => (
                  <li key={n.to}>
                    <NavLink to={n.to} end className={({ isActive }) => cx('block py-4 font-serif text-2xl', isActive ? 'text-brown-deep' : 'text-ink')}>
                      {n.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            <p className="mt-8 font-serif italic text-muted">Every page opens a new world.</p>
          </div>
        </div>
      )}
    </header>
  );
}
