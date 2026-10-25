import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BookPlus, Download, ImageIcon } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { Alert, Badge, Button, ButtonLink, Checkbox, ErrorState, SelectField, Spinner, TextArea, TextField } from '../../components/ui';
import { AdminHeader, SUBMISSION_STATUS } from './AdminLayout';

interface Submission {
  id: string; reference: string; status: string; created_at: string;
  full_name: string; email: string; phone: string | null; pen_name: string | null; author_bio: string | null;
  working_title: string; genre: string | null; category: { name: string } | null; word_count: number | null;
  synopsis: string; intended_audience: string | null; third_party_content: string | null; sample_url: string | null;
  confirms_rights: boolean; privacy_consent_at: string | null;
  has_manuscript: boolean; has_cover: boolean; manuscript_filename: string | null; manuscript_size_bytes: number | null;
  scan_status: 'not_scanned' | 'pending' | 'clean' | 'infected' | 'error'; scan_detail: string | null;
  admin_notes: string | null; decision_message: string | null; decided_at: string | null; author_notified_at: string | null;
  decider: { display_name: string | null; email: string | null } | null;
  proposed_royalty_bps: number | null;
  converted_book_id: string | null; book: { id: string; title: string; status: string } | null;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-ink/10 py-3 sm:grid-cols-[180px_1fr]">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="whitespace-pre-line text-[15px]">{children || <span className="text-muted">—</span>}</dd>
    </div>
  );
}

export default function AdminSubmissionDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi<{ submission: Submission; email_configured: boolean }>(`/admin/submissions/${id}`);
  useDocumentMeta('Admin · Submission', null, { noindex: true });
  const [status, setStatus] = useState('pending_review');
  const [rate, setRate] = useState('');
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);

  useEffect(() => {
    const s = data?.submission;
    if (!s) return;
    setStatus(s.status);
    setRate(s.proposed_royalty_bps != null ? String(s.proposed_royalty_bps / 100) : '');
    setMessage(s.decision_message ?? '');
    setNotes(s.admin_notes ?? '');
  }, [data]);

  if (loading) return <Spinner />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  const s = data!.submission;
  const st = SUBMISSION_STATUS[s.status];

  const openFile = async (kind: 'manuscript' | 'cover') => {
    // Files from the public have not been malware-scanned: ask for explicit confirmation.
    let acknowledge = false;
    if (s.scan_status !== 'clean') {
      acknowledge = window.confirm(
        'This file has NOT been scanned for malware.\n\nOpen it only in a safe viewer (for example, upload it to a protected cloud viewer or open it on a separate, up-to-date device), and never enable macros or editing.\n\nContinue?',
      );
      if (!acknowledge) return;
    }
    setFileBusy(kind); setMsg(null);
    try {
      const { url } = await api<{ url: string }>(`/admin/submissions/${s.id}/file-link`, { body: { kind, acknowledge_unscanned: acknowledge } });
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) { setMsg({ tone: 'error', text: errorMessage(e) }); }
    finally { setFileBusy(null); }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    let bps: number | null | undefined;
    if (rate.trim() === '') bps = null;
    else {
      const n = Number(rate);
      if (!Number.isFinite(n) || n < 0 || n > 100) return setMsg({ tone: 'error', text: 'Enter a proposed rate between 0 and 100%.' });
      bps = Math.round(n * 100);
    }
    setBusy(true); setMsg(null);
    try {
      const res = await api<{ notified: boolean }>(`/admin/submissions/${s.id}`, {
        method: 'PATCH',
        body: { status, proposed_royalty_bps: bps, decision_message: message, admin_notes: notes, notify_author: notify },
      });
      setMsg({ tone: 'success', text: res.notified ? 'Saved and the author was emailed.' : 'Saved. The author was not emailed — contact them directly if they need to know.' });
      setNotify(false);
      reload();
    } catch (err) { setMsg({ tone: 'error', text: errorMessage(err) }); }
    finally { setBusy(false); }
  };

  const convert = async () => {
    if (!window.confirm('Create a draft book from this submission? It will NOT be published — you will add the agreement, files and price first.')) return;
    setBusy(true);
    try {
      const { book_id } = await api<{ book_id: string }>(`/admin/submissions/${s.id}/convert`, { method: 'POST' });
      navigate(`/admin/books/${book_id}`);
    } catch (err) { setMsg({ tone: 'error', text: errorMessage(err) }); setBusy(false); }
  };

  return (
    <>
      <AdminHeader title={s.working_title}>
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={st?.tone ?? 'neutral'}>{st?.label ?? s.status}</Badge>
          <span className="text-sm">{s.reference} · received {formatDateTime(s.created_at)}</span>
        </span>
      </AdminHeader>
      {msg && <Alert tone={msg.tone} className="mb-6">{msg.text}</Alert>}

      <div className="grid gap-8 xl:grid-cols-[1fr_340px]">
        <div className="space-y-8">
          <section>
            <h2 className="text-xl">Files</h2>
            <p className="mt-1 text-sm text-muted">Stored privately. Each button creates a link that works for 2 minutes; every opening is logged.</p>
            {s.scan_status === 'clean' ? (
              <p className="mt-2 text-sm text-success">Malware scan: clean.</p>
            ) : s.scan_status === 'infected' ? (
              <Alert tone="error" className="mt-3">The malware scanner flagged this file. It cannot be opened.</Alert>
            ) : (
              <Alert tone="warning" className="mt-3" title="Not scanned for malware">
                Pageora checked the file's type and refused macros, scripts and embedded programs, but it has not been virus-scanned. Open it only in a safe viewer.
              </Alert>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => openFile('manuscript')} loading={fileBusy === 'manuscript'} disabled={!s.has_manuscript || s.scan_status === 'infected'}>
                <Download className="size-4" aria-hidden /> {s.has_manuscript ? `Open manuscript${s.manuscript_size_bytes ? ` (${(s.manuscript_size_bytes / 1048576).toFixed(1)} MB)` : ''}` : 'No manuscript'}
              </Button>
              <Button variant="ghost" onClick={() => openFile('cover')} loading={fileBusy === 'cover'} disabled={!s.has_cover}>
                <ImageIcon className="size-4" aria-hidden /> {s.has_cover ? 'View submitted cover' : 'No cover submitted'}
              </Button>
            </div>
          </section>
          <section>
            <h2 className="text-xl">The book</h2>
            <dl className="mt-2">
              <Row label="Category / genre">{[s.category?.name, s.genre].filter(Boolean).join(' · ')}</Row>
              <Row label="Word count">{s.word_count?.toLocaleString()}</Row>
              <Row label="Synopsis">{s.synopsis}</Row>
              <Row label="Intended audience">{s.intended_audience}</Row>
              <Row label="Third-party / AI material">{s.third_party_content}</Row>
            </dl>
          </section>
          <section>
            <h2 className="text-xl">The author</h2>
            <dl className="mt-2">
              <Row label="Name">{s.full_name}{s.pen_name ? ` (writes as ${s.pen_name})` : ''}</Row>
              <Row label="Email"><a href={`mailto:${s.email}`} className="underline">{s.email}</a></Row>
              <Row label="Phone">{s.phone}</Row>
              <Row label="Biography">{s.author_bio}</Row>
              <Row label="Confirmations">
                {s.confirms_rights ? 'Confirmed ownership / right to submit' : 'Rights NOT confirmed'}
                {s.privacy_consent_at ? `\nAgreed to privacy terms ${formatDateTime(s.privacy_consent_at)}` : ''}
              </Row>
            </dl>
          </section>
        </div>

        <aside className="space-y-6">
          <form onSubmit={save} className="space-y-4 rounded-2xl border border-ink/12 bg-white/55 p-5">
            <h2 className="text-xl">Decision</h2>
            <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value)} disabled={!!s.converted_book_id}>
              {Object.entries(SUBMISSION_STATUS).map(([v, x]) => <option key={v} value={v}>{x.label}</option>)}
            </SelectField>
            <TextField
              label="Proposed royalty rate (%)" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="e.g. 50"
              hint="A proposal only. Nothing is agreed until a signed agreement is recorded under Agreements & royalties."
            />
            <TextArea label="Message to the author" rows={5} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={5000} hint="Explain the decision or the changes you'd like." />
            <TextArea label="Internal notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} hint="Never shown to the author." />
            {data!.email_configured ? (
              <Checkbox checked={notify} onChange={(e) => setNotify(e.target.checked)} label={`Email this message to ${s.email}`} />
            ) : (
              <Alert tone="warning">Email isn't set up, so Pageora can't notify the author from here. After saving, contact them at <strong>{s.email}</strong> yourself.</Alert>
            )}
            <Button type="submit" loading={busy} className="w-full">Save decision</Button>
            {s.decided_at && (
              <p className="text-xs text-muted">
                Last decision {formatDateTime(s.decided_at)}{s.decider ? ` by ${s.decider.display_name ?? s.decider.email}` : ''}.
                {s.author_notified_at ? ` Author emailed ${formatDateTime(s.author_notified_at)}.` : ' Author not emailed by Pageora.'}
              </p>
            )}
          </form>

          <section className="rounded-2xl border border-ink/12 p-5">
            <h2 className="text-xl">Catalogue</h2>
            {s.converted_book_id && s.book ? (
              <>
                <p className="mt-2 text-sm text-ink-soft">A draft book was created from this submission.</p>
                <ButtonLink to={`/admin/books/${s.book.id}`} variant="secondary" className="mt-3">Open “{s.book.title}”</ButtonLink>
              </>
            ) : s.status === 'accepted' ? (
              <>
                <p className="mt-2 text-sm text-ink-soft">Creates a <strong>draft</strong> book and the author's profile (re-using an existing author with the same email). It is not published.</p>
                <Button className="mt-3" onClick={convert} loading={busy}><BookPlus className="size-4" aria-hidden /> Create draft book</Button>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">Save the decision as “Accepted” to create a draft book from it.</p>
            )}
          </section>
          <p className="text-sm"><Link to="/admin/submissions" className="underline">← All submissions</Link></p>
        </aside>
      </div>
    </>
  );
}
