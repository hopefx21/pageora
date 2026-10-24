import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { api } from '../lib/api';
import type { Me } from '../lib/types';

interface AuthState {
  session: Session | null;
  me: Me | null;
  /** True until we know whether someone is signed in. */
  loading: boolean;
  isAdmin: boolean;
  refreshMe: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Set when the user arrived from a password-reset email. */
  recoveryMode: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [recoveryMode, setRecoveryMode] = useState(false);

  const loadMe = useCallback(async (s: Session | null) => {
    if (!s) {
      setMe(null);
      return;
    }
    try {
      const { user } = await api<{ user: Me }>('/me');
      setMe(user);
    } catch {
      // API unreachable or token rejected: treat as signed-in customer without a role, never as admin.
      setMe({ id: s.user.id, email: s.user.email ?? '', role: 'customer', display_name: null });
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadMe(data.session);
      if (active) setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Defer so we don't call Supabase inside its own callback.
        setTimeout(() => void loadMe(s), 0);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadMe]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      me,
      loading,
      isAdmin: me?.role === 'admin',
      recoveryMode,
      refreshMe: () => loadMe(session),
      signOut: async () => {
        await supabase.auth.signOut();
        setMe(null);
        setRecoveryMode(false);
      },
    }),
    [session, me, loading, recoveryMode, loadMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
