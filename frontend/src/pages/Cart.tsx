import { Link } from 'react-router-dom';
import { ShoppingBag, X } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useOwnedBookIds, useStartCheckout, useStoreConfig } from '../hooks/useLibrary';
import { cedis } from '../lib/format';
import { BookCover } from '../components/BookCover';
import { Alert, Button, ButtonLink, DemoBadge, EmptyState, PageHeader } from '../components/ui';

export default function Cart() {
  useDocumentMeta('Your cart', null, { noindex: true });
  const cart = useCart();
  const { owned } = useOwnedBookIds();
  const config = useStoreConfig();
  const { start, busy, error } = useStartCheckout();

  const ownedInCart = cart.items.filter((i) => owned.has(i.id));
  const blockedDemo = config.data && !config.data.demo_purchases_enabled ? cart.items.filter((i) => i.is_demo) : [];
  const paymentsOpen = config.data?.payments_enabled !== false;
  const canCheckout = cart.count > 0 && ownedInCart.length === 0 && blockedDemo.length === 0 && paymentsOpen;

  return (
    <div className="container-page">
      <PageHeader eyebrow="Checkout" title="Your cart" />
      {cart.count === 0 ? (
        <div className="mt-10">
          <EmptyState icon={ShoppingBag} title="Your cart is empty" action={<ButtonLink to="/books">Browse books</ButtonLink>}>
            Find something worth reading — your picks will wait here.
          </EmptyState>
        </div>
      ) : (
        <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_340px]">
          <ul className="divide-y divide-ink/10 border-y border-ink/10">
            {cart.items.map((item) => (
              <li key={item.id} className="flex gap-4 py-5 sm:gap-6">
                <Link to={`/books/${item.slug}`} className="w-20 shrink-0 sm:w-24">
                  <BookCover title={item.title} author={item.author} src={item.cover_url} size="sm" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={`/books/${item.slug}`} className="font-serif text-lg hover:text-brown-deep">{item.title}</Link>
                      <p className="text-sm text-muted">{item.author}</p>
                    </div>
                    <p className="shrink-0 font-medium">{cedis(item.price_minor)}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {item.is_demo && <DemoBadge />}
                    {owned.has(item.id) && <span className="text-sm text-success">Already in your library</span>}
                  </div>
                  <button type="button" onClick={() => cart.remove(item.id)} className="mt-auto inline-flex w-fit items-center gap-1 pt-3 text-sm text-muted hover:text-danger">
                    <X className="size-3.5" aria-hidden /> Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <aside className="h-fit rounded-2xl border border-ink/12 bg-white/55 p-6">
            <h2 className="text-xl">Summary</h2>
            <dl className="mt-4 space-y-2 text-[15px]">
              <div className="flex justify-between"><dt className="text-muted">{cart.count} {cart.count === 1 ? 'book' : 'books'}</dt><dd>{cedis(cart.subtotal)}</dd></div>
              <div className="flex justify-between border-t border-ink/10 pt-3 text-lg font-medium"><dt>Estimated total</dt><dd>{cedis(cart.subtotal)}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-muted">The final price is confirmed from our catalogue on the next step, before you pay.</p>
            {!paymentsOpen && <Alert tone="info" className="mt-4" title="Purchases open soon">Checkout isn't open yet. Your cart will be kept.</Alert>}
            {ownedInCart.length > 0 && <Alert tone="warning" className="mt-4">Remove books you already own to continue.</Alert>}
            {blockedDemo.length > 0 && <Alert tone="warning" className="mt-4">Remove demonstration titles — they can't be bought.</Alert>}
            {error && <Alert tone="error" className="mt-4">{error}</Alert>}
            <Button size="lg" className="mt-5 w-full" disabled={!canCheckout} loading={busy} onClick={() => start(cart.items.map((i) => i.id), '/cart')}>
              Continue to checkout
            </Button>
            <Link to="/books" className="mt-3 block text-center text-sm text-muted hover:text-ink">Keep browsing</Link>
          </aside>
        </div>
      )}
    </div>
  );
}
