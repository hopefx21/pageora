import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useStoreConfig } from '../hooks/useLibrary';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import type { Order } from '../lib/types';
import { cedis } from '../lib/format';
import { BookCover } from '../components/BookCover';
import { Alert, Button, ButtonLink, ErrorState, PageHeader, Spinner } from '../components/ui';
import NotFound from './NotFound';

/**
 * Shows the server-created order (server prices) and hands the customer to the payment provider.
 */
export default function Checkout() {
  useDocumentMeta('Checkout', null, { noindex: true });
  const { orderNumber } = useParams();
  const { me } = useAuth();
  const cart = useCart();
  const config = useStoreConfig();
  const { data, error, loading, reload } = useApi<{ order: Order }>(`/me/orders/${orderNumber}`);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  if (loading) return <Spinner label="Preparing your order" />;
  if (error?.status === 404) return <NotFound title="Order not found" message="This order doesn't exist or belongs to another account." />;
  if (error || !data) return <div className="container-page"><ErrorState message={error?.message ?? ''} onRetry={reload} /></div>;
  const order = data.order;

  const pay = async () => {
    setPaying(true);
    setPayError(null);
    try {
      const { checkout_url } = await api<{ checkout_url: string }>('/payments/initialize', { body: { order_number: order.order_number } });
      // Books are now in a pending order; remove them from the cart.
      order.items.forEach((i) => cart.remove(i.book_id));
      window.location.assign(checkout_url);
    } catch (e) {
      setPayError(errorMessage(e));
      setPaying(false);
    }
  };

  const testMode = config.data?.test_payments === true;
  const testMessage =
    config.data?.payment_provider === 'paystack'
      ? 'Paystack test mode: use Paystack test cards or test Mobile Money. No real money will move.'
      : 'Payments are simulated. No money will move.';

  return (
    <div className="container-page max-w-3xl">
      <PageHeader eyebrow={`Order ${order.order_number}`} title="Review and pay" />

      {order.status === 'paid' ? (
        <div className="mt-8 space-y-4">
          <Alert tone="success" title="This order is already paid">Your books are in your library.</Alert>
          <ButtonLink to="/library">Go to my library</ButtonLink>
        </div>
      ) : order.status === 'refunded' ? (
        <Alert tone="info" className="mt-8" title="This order was refunded">Please start a new order if you'd like to buy again.</Alert>
      ) : (
        <div className="mt-8 grid gap-8 sm:grid-cols-[1fr_280px]">
          <section>
            <h2 className="sr-only">Items</h2>
            <ul className="divide-y divide-ink/10 border-y border-ink/10">
              {order.items.map((i) => (
                <li key={i.book_id} className="flex items-center gap-4 py-4">
                  <div className="w-14 shrink-0">
                    <BookCover title={i.title} src={i.cover_url} size="sm" />
                  </div>
                  <p className="flex-1 font-serif text-lg">{i.title}</p>
                  <p className="font-medium">{cedis(i.price_minor)}</p>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-muted">
              Receipt and access go to <strong className="text-ink">{me?.email}</strong>. By paying you agree to our{' '}
              <Link to="/terms" className="underline">terms of sale</Link> and <Link to="/refunds" className="underline">refund policy</Link>.
            </p>
          </section>
          <aside className="h-fit rounded-2xl border border-ink/12 bg-white/55 p-6">
            <div className="flex justify-between text-lg font-medium">
              <span>Total</span>
              <span>{cedis(order.total_minor)}</span>
            </div>
            {(order.status === 'failed' || order.status === 'cancelled') && (
              <Alert tone="warning" className="mt-4">The last payment attempt was {order.status === 'failed' ? 'unsuccessful' : 'cancelled'}. You can try again. If money left your account for that attempt, <Link to={`/contact?topic=payment&order=${order.order_number}`} className="underline">contact us</Link> before paying again.</Alert>
            )}
            {testMode && <Alert tone="warning" className="mt-4" title="Test mode">{testMessage}</Alert>}
            {payError && <Alert tone="error" className="mt-4">{payError}</Alert>}
            <Button size="lg" className="mt-5 w-full" onClick={pay} loading={paying}>
              <Lock className="size-4" aria-hidden /> Pay {cedis(order.total_minor)}
            </Button>
            <p className="mt-3 flex gap-2 text-xs text-muted">
              <ShieldCheck className="size-4 shrink-0 text-brown" aria-hidden />
              You'll pay on our payment partner's secure page with Mobile Money (MTN, Telecel, AirtelTigo) or card. Pageora never sees or stores your card details or PIN.
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
