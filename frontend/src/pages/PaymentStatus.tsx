import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { api, errorMessage } from '../lib/api';
import { Alert, ButtonLink } from '../components/ui';

type Status = 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';

/**
 * Where the payment provider sends the customer back. The query string is NOT trusted:
 * we ask our server, which verifies directly with the provider before unlocking anything.
 */
export default function PaymentStatus() {
  useDocumentMeta('Payment status', null, { noindex: true });
  const { orderNumber } = useParams();
  const [params] = useSearchParams();
  const transactionId = params.get('transaction_id') ?? undefined;
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    const check = async (n: number) => {
      try {
        const res = await api<{ status: Status }>('/payments/verify', { body: { order_number: orderNumber, transaction_id: transactionId } });
        if (cancelled) return;
        setStatus(res.status);
        setError(null);
        // Mobile Money approvals can take a minute: keep checking for ~2 minutes.
        if (res.status === 'pending' && n < 24) timer.current = window.setTimeout(() => void check(n + 1), 5000);
      } catch (e) {
        if (cancelled) return;
        setError(errorMessage(e));
        if (n < 5) timer.current = window.setTimeout(() => void check(n + 1), 5000);
      } finally {
        if (!cancelled) setAttempts(n + 1);
      }
    };
    void check(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer.current);
    };
  }, [orderNumber, transactionId]);

  const card = 'mx-auto mt-16 max-w-lg rounded-2xl border border-ink/12 bg-white/60 p-8 text-center sm:p-10';

  if (status === null) {
    return (
      <div className="container-page">
        <div className={card} role="status">
          <Loader2 className="mx-auto size-10 animate-spin text-brown" aria-hidden />
          <h1 className="mt-5 text-3xl">Confirming your payment…</h1>
          <p className="mt-3 text-muted">We're checking with the payment provider. Please keep this page open.</p>
          {error && <Alert tone="warning" className="mt-6 text-left">{error}</Alert>}
        </div>
      </div>
    );
  }

  if (status === 'paid') {
    return (
      <div className="container-page">
        <div className={card} role="status">
          <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden />
          <h1 className="mt-5 text-3xl">Thank you — payment confirmed</h1>
          <p className="mt-3 text-muted">Order <strong className="text-ink">{orderNumber}</strong> is complete. Your books are ready in your library.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink to="/library">Go to my library</ButtonLink>
            <ButtonLink to="/books" variant="secondary">Keep browsing</ButtonLink>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'pending') {
    const stillPolling = attempts < 25;
    return (
      <div className="container-page">
        <div className={card} role="status">
          <Clock className="mx-auto size-12 text-warning" aria-hidden />
          <h1 className="mt-5 text-3xl">Payment pending</h1>
          <p className="mt-3 text-muted">
            We haven't received confirmation yet. If you're paying with Mobile Money, approve the prompt on your phone.
            {stillPolling ? ' This page updates automatically.' : ' You can check again in your orders — your book unlocks as soon as payment is confirmed.'}
          </p>
          <p className="mt-3 text-sm text-muted">Your book unlocks as soon as the payment is confirmed, even if you close this page: we keep checking with our payment partner. To avoid paying twice, please wait for this one before trying again.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink to="/account/orders" variant="secondary">View my orders</ButtonLink>
            <ButtonLink to={`/checkout/${orderNumber}`} variant="ghost">Back to checkout</ButtonLink>
          </div>
        </div>
      </div>
    );
  }

  const cancelled = status === 'cancelled';
  return (
    <div className="container-page">
      <div className={card} role="alert">
        <XCircle className="mx-auto size-12 text-danger" aria-hidden />
        <h1 className="mt-5 text-3xl">{cancelled ? 'Payment cancelled' : status === 'refunded' ? 'Order refunded' : 'Payment unsuccessful'}</h1>
        <p className="mt-3 text-muted">
          {cancelled
            ? 'You cancelled the payment. Nothing was charged.'
            : status === 'refunded'
              ? 'This order has been refunded.'
              : "The payment didn't go through. No book was unlocked. If money left your account, contact us with your order number and we'll sort it out."}
        </p>
        {status !== 'refunded' && (
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink to={`/checkout/${orderNumber}`}>Try again</ButtonLink>
            <ButtonLink to={`/contact?topic=payment&order=${orderNumber}`} variant="secondary">Contact support</ButtonLink>
          </div>
        )}
        <p className="mt-6 text-xs text-muted">Order {orderNumber} · <Link to="/account/orders" className="underline">My orders</Link></p>
      </div>
    </div>
  );
}
