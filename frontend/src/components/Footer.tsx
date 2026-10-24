import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from './Logo';
import { api, errorMessage } from '../lib/api';

export function NewsletterForm({ dark }: { dark?: boolean }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('loading');
    try {
      await api('/newsletter', { body: { email }, auth: false });
      setState('done');
    } catch (err) {
      setError(errorMessage(err));
      setState('error');
    }
  };
  if (state === 'done') {
    return <p className={dark ? 'text-cream' : 'text-success'} role="status">Thank you — you're on the list. We write only when there's something worth reading.</p>;
  }
  return (
    <form onSubmit={submit} className="w-full">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor={`nl-${dark ? 'd' : 'l'}`} className="sr-only">
          Email address
        </label>
        <input
          id={`nl-${dark ? 'd' : 'l'}`}
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className={
            dark
              ? 'h-11 flex-1 rounded-full border border-cream/25 bg-transparent px-4 text-cream placeholder:text-cream/50 focus:border-brown-light focus:outline-none'
              : 'input h-11 flex-1 !rounded-full'
          }
        />
        <button
          type="submit"
          disabled={state === 'loading'}
          className={`h-11 rounded-full px-6 text-[15px] font-medium transition-colors disabled:opacity-60 ${dark ? 'bg-cream text-ink hover:bg-paper' : 'bg-ink text-cream hover:bg-ink-soft'}`}
        >
          {state === 'loading' ? 'Joining…' : 'Join the list'}
        </button>
      </div>
      {state === 'error' && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
      <p className={`mt-2 text-xs ${dark ? 'text-cream/60' : 'text-muted'}`}>
        New releases and occasional reading notes. Unsubscribe any time. See our <Link to="/privacy" className="underline">privacy notice</Link>.
      </p>
    </form>
  );
}

export function Footer() {
  const col = 'space-y-2.5 text-[15px]';
  const link = 'text-cream/75 hover:text-cream';
  return (
    <footer className="mt-24 bg-ink text-cream">
      <div className="container-page grid gap-12 py-16 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
        <div>
          <Logo light />
          <p className="mt-4 max-w-xs font-serif text-lg italic text-cream/80">Every page opens a new world.</p>
          <p className="mt-4 max-w-xs text-sm text-cream/60">A Ghana-first digital bookstore for practical knowledge, fresh voices and memorable stories.</p>
        </div>
        <nav aria-label="Shop">
          <h2 className="mb-4 font-sans text-xs font-semibold uppercase tracking-[0.18em] text-brown-light">Shop</h2>
          <ul className={col}>
            <li><Link className={link} to="/books">All books</Link></li>
            <li><Link className={link} to="/categories">Categories</Link></li>
            <li><Link className={link} to="/library">My library</Link></li>
            <li><Link className={link} to="/account/orders">Orders</Link></li>
          </ul>
        </nav>
        <nav aria-label="Pageora">
          <h2 className="mb-4 font-sans text-xs font-semibold uppercase tracking-[0.18em] text-brown-light">Pageora</h2>
          <ul className={col}>
            <li><Link className={link} to="/about">About</Link></li>
            <li><Link className={link} to="/submit">Submit a book</Link></li>
            <li><Link className={link} to="/help">Help &amp; FAQ</Link></li>
            <li><Link className={link} to="/contact">Contact</Link></li>
          </ul>
        </nav>
        <nav aria-label="Policies">
          <h2 className="mb-4 font-sans text-xs font-semibold uppercase tracking-[0.18em] text-brown-light">Policies</h2>
          <ul className={col}>
            <li><Link className={link} to="/terms">Terms of sale</Link></li>
            <li><Link className={link} to="/privacy">Privacy notice</Link></li>
            <li><Link className={link} to="/refunds">Refund policy</Link></li>
            <li><Link className={link} to="/copyright">Copyright &amp; takedown</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-cream/10">
        <div className="container-page flex flex-col gap-2 py-6 text-xs text-cream/50 sm:flex-row sm:justify-between">
          <p>© {new Date().getFullYear()} Pageora. All rights reserved. Prices in Ghana cedis (GH₵).</p>
          <p>Ebooks are licensed for personal reading. Please don't share purchased files.</p>
        </div>
      </div>
    </footer>
  );
}
