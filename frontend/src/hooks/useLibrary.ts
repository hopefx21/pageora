import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from './useApi';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import type { LibraryItem, Order } from '../lib/types';

/** IDs of books the signed-in customer owns (empty for visitors). */
export function useOwnedBookIds() {
  const { session } = useAuth();
  const lib = useApi<{ items: LibraryItem[] }>(session ? '/me/library' : null);
  return { owned: new Set(lib.data?.items.map((i) => i.book.id) ?? []), loading: lib.loading, reload: lib.reload };
}

export function useStoreConfig() {
  return useApi<{ payment_provider: string; payments_enabled: boolean; test_payments: boolean; demo_purchases_enabled: boolean }>('/config');
}

/** Creates a pending order on the server (which sets the prices) and opens the checkout page. */
export function useStartCheckout() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(
    async (bookIds: string[], returnTo: string) => {
      setError(null);
      if (!session) {
        navigate(`/signin?next=${encodeURIComponent(returnTo)}`);
        return null;
      }
      setBusy(true);
      try {
        const { order } = await api<{ order: Order }>('/orders', { body: { book_ids: bookIds } });
        navigate(`/checkout/${order.order_number}`);
        return order;
      } catch (e) {
        setError(errorMessage(e));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [navigate, session],
  );
  return { start, busy, error };
}

/** Adds a free book to the signed-in reader's library (no payment). */
export function useClaimFree(onDone: () => void) {
  const navigate = useNavigate();
  const { session } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const claim = useCallback(
    async (bookId: string, returnTo: string) => {
      setError(null);
      if (!session) {
        navigate(`/signin?next=${encodeURIComponent(returnTo)}`);
        return;
      }
      setBusy(true);
      try {
        await api(`/me/library/${bookId}/claim`, { method: 'POST' });
        onDone();
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [navigate, session, onDone],
  );
  return { claim, busy, error };
}

/** Requests a fresh short-lived download link and starts the download. */
export function useDownload() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const download = useCallback(async (bookId: string) => {
    setBusyId(bookId);
    setError(null);
    try {
      const { url } = await api<{ url: string }>(`/downloads/${bookId}`, { method: 'POST' });
      window.location.assign(url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }, []);
  return { download, busyId, error };
}
