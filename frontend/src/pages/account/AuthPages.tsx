import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { Alert, Button, TextField } from '../../components/ui';
import { Logo } from '../../components/Logo';

const SITE_URL = ((import.meta.env.VITE_SITE_URL as string | undefined) ?? window.location.origin).replace(/\/$/, '');

/** Only allow redirects back to our own pages (prevents open-redirect tricks). */
function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/library';
  return next;
}

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="container-page flex justify-center py-14 sm:py-20">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-ink/12 bg-white/60 p-7 sm:p-9">
          <Logo className="!text-2xl" />
          <h1 className="mt-6 text-3xl">{title}</h1>
          {subtitle && <p className="mt-2 text-muted">{subtitle}</p>}
          <div className="mt-7">{children}</div>
        </div>
        {footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}
      </div>
    </div>
  );
}

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login')) return 'That email and password do not match. Please try again.';
  if (m.includes('email not confirmed')) return 'Please confirm your email first — check your inbox for the link we sent.';
  if (m.includes('already registered')) return 'An account with this email already exists. Try signing in instead.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many attempts. Please wait a few minutes and try again.';
  if (m.includes('password should')) return 'Please choose a stronger password (at least 8 characters).';
  return message;
}

export function SignIn() {
  useDocumentMeta('Sign in', null, { noindex: true });
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const { session } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session) navigate(next, { replace: true });
  }, [session, next, navigate]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) setError(friendly(err.message));
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to buy books and open your library."
      footer={<>New to Pageora? <Link to={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-ink underline underline-offset-2">Create an account</Link></>}
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <div className="text-right text-sm">
          <Link to="/forgot-password" className="text-muted underline underline-offset-2 hover:text-ink">Forgot password?</Link>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email || !password}>Sign in</Button>
      </form>
    </AuthShell>
  );
}

export function SignUp() {
  useDocumentMeta('Create an account', null, { noindex: true });
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const { session } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (session) navigate(next, { replace: true });
  }, [session, next, navigate]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (name.trim().length < 2) fe.name = 'Please enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) fe.email = 'Please enter a valid email address.';
    if (password.length < 8) fe.password = 'Use at least 8 characters.';
    setFieldErrors(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: name.trim() }, emailRedirectTo: `${SITE_URL}/signin?next=${encodeURIComponent(next)}` },
    });
    setBusy(false);
    if (err) return setError(friendly(err.message));
    // When email confirmation is on, there is no session yet.
    if (!data.session) setSent(true);
  };

  if (sent) {
    return (
      <AuthShell title="Check your email" subtitle={<>We sent a confirmation link to <strong className="text-ink">{email}</strong>.</>}>
        <div className="flex gap-3 text-ink-soft">
          <MailCheck className="size-6 shrink-0 text-brown" aria-hidden />
          <p>Open the link to activate your account, then sign in. If it doesn't arrive in a few minutes, check your spam folder.</p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Your account keeps your purchases safe in one library."
      footer={<>Already have an account? <Link to={`/signin?next=${encodeURIComponent(next)}`} className="font-medium text-ink underline underline-offset-2">Sign in</Link></>}
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Your name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} error={fieldErrors.name} maxLength={80} />
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} />
        <TextField label="Password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fieldErrors.password} hint="At least 8 characters." />
        <p className="text-xs text-muted">
          By creating an account you agree to our <Link to="/terms" className="underline">terms</Link> and confirm you've read our <Link to="/privacy" className="underline">privacy notice</Link>.
        </p>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Create account</Button>
      </form>
    </AuthShell>
  );
}

export function ForgotPassword() {
  useDocumentMeta('Reset your password', null, { noindex: true });
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${SITE_URL}/reset-password` });
    setBusy(false);
    // Neutral message whether or not the account exists (doesn't reveal who has an account).
    if (err && /rate limit|too many/i.test(err.message)) return setError(friendly(err.message));
    setDone(true);
  };

  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your email and we'll send you a secure reset link." footer={<Link to="/signin" className="underline underline-offset-2">Back to sign in</Link>}>
      {done ? (
        <Alert tone="success" title="Check your inbox">If an account exists for {email}, a reset link is on its way. The link expires after a short time.</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email}>Send reset link</Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPassword() {
  useDocumentMeta('Choose a new password', null, { noindex: true });
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(friendly(err.message));
    setDone(true);
    setTimeout(() => navigate('/library'), 1500);
  };

  if (!loading && !session) {
    return (
      <AuthShell title="Link expired" subtitle="This reset link is invalid or has expired.">
        <Link to="/forgot-password" className="font-medium underline underline-offset-2">Request a new link</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password">
      {done ? (
        <Alert tone="success" title="Password updated">Taking you to your library…</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="New password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 8 characters." />
          <TextField label="Confirm new password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <Button type="submit" size="lg" className="w-full" loading={busy}>Update password</Button>
        </form>
      )}
    </AuthShell>
  );
}
