import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { BookSummary } from '../lib/types';

/**
 * The cart only remembers which books you picked. Prices shown here are for display:
 * the server recalculates every price from the database when the order is created.
 */
export interface CartItem {
  id: string;
  slug: string;
  title: string;
  price_minor: number;
  cover_url: string | null;
  author: string;
  is_demo: boolean;
}

interface CartState {
  items: CartItem[];
  count: number;
  subtotal: number;
  has: (id: string) => boolean;
  add: (book: BookSummary) => void;
  remove: (id: string) => void;
  clear: () => void;
}

const KEY = 'pageora.cart.v1';
const CartContext = createContext<CartState | null>(null);

function load(): CartItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((i) => i && typeof i.id === 'string').slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {
      /* storage unavailable (private mode): cart still works for this visit */
    }
  }, [items]);

  const value = useMemo<CartState>(
    () => ({
      items,
      count: items.length,
      subtotal: items.reduce((s, i) => s + i.price_minor, 0),
      has: (id) => items.some((i) => i.id === id),
      add: (b) =>
        setItems((prev) =>
          prev.some((i) => i.id === b.id) || prev.length >= 20
            ? prev
            : [
                ...prev,
                {
                  id: b.id,
                  slug: b.slug,
                  title: b.title,
                  price_minor: b.price_minor,
                  cover_url: b.cover_url,
                  author: b.authors.map((a) => a.name).join(', '),
                  is_demo: b.is_demo,
                },
              ],
        ),
      remove: (id) => setItems((prev) => prev.filter((i) => i.id !== id)),
      clear: () => setItems([]),
    }),
    [items],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartState {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
