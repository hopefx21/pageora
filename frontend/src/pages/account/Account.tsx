import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { api, errorMessage } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { Alert, Button, PageHeader, TextField } from '../../components/ui';

export default function Account() {
  useDocumentMeta('Account', null, { noindex: true });
  const { me, refreshMe } = useAuth();
  const [name, setName] = useState(me?.display_name ?? '');
  const [nameMsg, setNameMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => setName(me?.display_name ?? ''), [me?.display_name]);

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNameMsg(null);
    try {
      await api('/me', { method: 'PATCH', body: { display_name: name } });
      await refreshMe();
      setNameMsg({ tone: 'success', text: 'Saved.' });
    } catch (err) {
      setNameMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return setPwMsg({ tone: 'error', text: 'Use at least 8 characters.' });
    setPwBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setPwBusy(false);
    setPw('');
    setPwMsg(error ? { tone: 'error', text: error.message } : { tone: 'success', text: 'Password updated.' });
  };

  return (
    <div className="container-page max-w-2xl">
      <PageHeader eyebrow="Account" title="Your details" />
      <section className="mt-8 rounded-2xl border border-ink/12 bg-white/55 p-6">
        <h2 className="text-xl">Profile</h2>
        <p className="mt-1 text-sm text-muted">Signed in as <strong className="text-ink">{me?.email}</strong></p>
        <form onSubmit={saveName} className="mt-5 space-y-4">
          <TextField label="Display name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          {nameMsg && <Alert tone={nameMsg.tone}>{nameMsg.text}</Alert>}
          <Button type="submit" loading={busy} disabled={!name.trim()}>Save</Button>
        </form>
      </section>
      <section className="mt-6 rounded-2xl border border-ink/12 bg-white/55 p-6">
        <h2 className="text-xl">Change password</h2>
        <form onSubmit={changePassword} className="mt-5 space-y-4">
          <TextField label="New password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} hint="At least 8 characters." />
          {pwMsg && <Alert tone={pwMsg.tone}>{pwMsg.text}</Alert>}
          <Button type="submit" variant="secondary" loading={pwBusy} disabled={!pw}>Update password</Button>
        </form>
      </section>
      <section className="mt-6 text-sm text-muted">
        <p>
          Want a copy of your data or your account deleted? <Link to="/contact" className="underline">Contact us</Link> — see our <Link to="/privacy" className="underline">privacy notice</Link> for how we handle requests.
        </p>
      </section>
    </div>
  );
}
