import { Suspense, type ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { BookCopy, FileSignature, Inbox, LayoutDashboard, MessageSquare, Receipt, Users } from 'lucide-react';
import { Badge, Spinner, cx } from '../../components/ui';
import type { OrderStatus } from '../../lib/types';

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/books', label: 'Books', icon: BookCopy },
  { to: '/admin/submissions', label: 'Submissions', icon: Inbox },
  { to: '/admin/authors', label: 'Authors', icon: Users },
  { to: '/admin/agreements', label: 'Agreements & royalties', icon: FileSignature },
  { to: '/admin/orders', label: 'Orders', icon: Receipt },
  { to: '/admin/messages', label: 'Messages', icon: MessageSquare },
];

/**
 * Admin shell. Showing or hiding these screens is only convenience:
 * every admin API call is checked on the server (signed in AND role = admin in the database).
 */
export default function AdminLayout() {
  return (
    <div className="container-page pb-10 pt-6">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <p className="font-serif text-2xl">Pageora admin</p>
        <Badge tone="ink">Administrator</Badge>
      </div>
      <div className="grid gap-8 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Admin" className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
          <ul className="flex gap-1 lg:sticky lg:top-24 lg:flex-col">
            {NAV.map((n) => (
              <li key={n.to} className="shrink-0">
                <NavLink
                  to={n.to}
                  end={n.end}
                  className={({ isActive }) =>
                    cx(
                      'flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-[15px] transition-colors',
                      isActive ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-ink/5 hover:text-ink',
                    )
                  }
                >
                  <n.icon className="size-4" aria-hidden /> {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0">
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

export function AdminHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 border-b border-ink/10 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-3xl sm:text-4xl">{title}</h1>
        {children && <div className="mt-2 max-w-2xl text-muted">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export const BOOK_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = {
  draft: { label: 'Draft', tone: 'warning' },
  published: { label: 'Published', tone: 'success' },
  unpublished: { label: 'Unpublished', tone: 'neutral' },
  archived: { label: 'Archived', tone: 'neutral' },
};

export const SUBMISSION_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' | 'brown' }> = {
  pending_review: { label: 'Pending review', tone: 'warning' },
  in_review: { label: 'In review', tone: 'brown' },
  revisions_requested: { label: 'Revisions requested', tone: 'neutral' },
  accepted: { label: 'Accepted', tone: 'success' },
  rejected: { label: 'Not accepted', tone: 'danger' },
};

export const ORDER_TONE: Record<OrderStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  paid: 'success', pending: 'warning', failed: 'danger', cancelled: 'neutral', refunded: 'neutral',
};

export const tableClass = 'w-full min-w-[640px] text-left text-[15px]';
export const thClass = 'border-b border-ink/15 px-3 py-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted';
export const tdClass = 'border-b border-ink/10 px-3 py-3 align-top';
