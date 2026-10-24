import { Suspense, useEffect } from 'react';
import { Navigate, Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { Footer } from './Footer';
import { Spinner } from './ui';
import { useAuth } from '../context/AuthContext';
import { supabaseConfigured } from '../lib/supabase';

function ConfigBanner() {
  if (supabaseConfigured) return null;
  return (
    <div className="bg-warning px-4 py-2 text-center text-sm text-white">
      Sign-in is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in frontend/.env.local.
    </div>
  );
}

export function SiteLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <ConfigBanner />
      <Header />
      <main id="main" className="flex-1" tabIndex={-1}>
        <Suspense fallback={<Spinner />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
      <ScrollRestoration />
    </div>
  );
}

/** Pages for signed-in customers. Sends visitors to sign in and back afterwards. */
export function RequireAuth() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner label="Checking your session" />;
  if (!session) return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <Outlet />;
}

/**
 * Hides admin screens from non-admins. This is only for user experience:
 * the API enforces admin access on every request regardless of what the browser shows.
 */
export function RequireAdmin() {
  const { session, me, loading } = useAuth();
  const location = useLocation();
  if (loading || (session && !me)) return <Spinner label="Checking access" />;
  if (!session) return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (me?.role !== 'admin') return <Navigate to="/" replace />;
  return <Outlet />;
}

/** Moves keyboard focus to the main content after navigation (helps screen reader users). */
export function useFocusMainOnNavigate() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [pathname]);
}
