import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileSignature, Plus } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { api, errorMessage } from '../../lib/api';
import { cedis, formatDate } from '../../lib/format';
import { Alert, Badge, Button, EmptyState, ErrorState, SelectField, Spinner, TextArea, TextField } from '../../components/ui';
import { AdminHeader, tableClass, tdClass, thClass } from './AdminLayout';
import type { AdminAuthor, AdminBook, Agreement } from './types';

const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, '')}%`;

interface Royalty {
  id: string; amount_minor: number; gross_minor: number; share_bps: number; status: string; payout_reference: string | null; created_at: string;
  author: { display_name: string } | null; order_item: { title_snapshot: string; order: { order_number: string } | null } | null;
}

function AgreementForm({ authors, books, initialBook, initialAuthor, onDone, onCancel }: {
  authors: AdminAuthor[]; books: AdminBook[]; initialBook?: string; initialAuthor?: string; onDone: () => void; onCancel: () => void;
}) {
  const [f, setF] = useState({
    author_id: initialAuthor ?? '', book_id: initialBook ?? '', rights_scope: 'Ebook (PDF/EPUB) sale via the Pageora website',
    territory: 'Worldwide', exclusivity: 'non_exclusive', start_date: '', end_date: '', rate: '', calculation_basis: 'gross_sale',
    status: 'draft', signed_at: '', notes: '',
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const rate = Number(f.rate);
    if (!f.author_id) return setErr('Choose the author.');
    if (!Number.isFinite(rate) || rate < 0 || rate > 100 || f.rate.trim() === '') return setErr('Enter the royalty rate as a percentage between 0 and 100.');
    if (f.status === 'signed' && !f.signed_at) return setErr('Enter the date the agreement was signed.');
    setBusy(true); setErr(null);
    try {
      await api('/admin/agreements', {
        body: {
          author_id: f.author_id, book_id: f.book_id || null, rights_scope: f.rights_scope, territory: f.territory, exclusivity: f.exclusivity,
          start_date: f.start_date || null, end_date: f.end_date || null, revenue_share_bps: Math.round(rate * 100),
          calculation_basis: f.calculation_basis, status: f.status, signed_at: f.signed_at || null, notes: f.notes,
        },
      });
      onDone();
    } catch (x) { setErr(errorMessage(x)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-ink/12 bg-white/60 p-5">
      <h2 className="text-xl">Record an agreement</h2>
      {err && <Alert tone="error">{err}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Author" required value={f.author_id} onChange={(e) => set('author_id', e.target.value)}>
          <option value="">Choose…</option>{authors.map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}
        </SelectField>
        <SelectField label="Book" value={f.book_id} onChange={(e) => set('book_id', e.target.value)}>
          <option value="">Choose…</option>{books.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
        </SelectField>
      </div>
      <TextField label="Rights granted" value={f.rights_scope} onChange={(e) => set('rights_scope', e.target.value)} maxLength={500} />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Territory" value={f.territory} onChange={(e) => set('territory', e.target.value)} />
        <SelectField label="Exclusivity" value={f.exclusivity} onChange={(e) => set('exclusivity', e.target.value)}><option value="non_exclusive">Non-exclusive</option><option value="exclusive">Exclusive</option></SelectField>
        <SelectField label="Royalty basis" value={f.calculation_basis} onChange={(e) => set('calculation_basis', e.target.value)}><option value="gross_sale">% of sale price</option><option value="net_receipts">% of net receipts</option></SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Royalty rate (%)" required inputMode="decimal" value={f.rate} onChange={(e) => set('rate', e.target.value)} placeholder="50" />
        <TextField label="Start date" type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} />
        <TextField label="End date" type="date" value={f.end_date} onChange={(e) => set('end_date', e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Status" value={f.status} onChange={(e) => set('status', e.target.value)} hint="Only “Signed” counts as agreed. Royalties are calculated only from signed agreements.">
          <option value="draft">Draft (proposed)</option><option value="sent">Sent to author (proposed)</option><option value="signed">Signed (agreed)</option>
        </SelectField>
        {f.status === 'signed' && <TextField label="Date signed" type="date" required value={f.signed_at} onChange={(e) => set('signed_at', e.target.value)} />}
      </div>
      <TextArea label="Notes" rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} hint="E.g. where the signed copy is kept." />
      <div className="flex gap-2"><Button type="submit" loading={busy}>Save agreement</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
    </form>
  );
}

export default function AdminAgreements() {
  useDocumentMeta('Admin · Agreements', null, { noindex: true });
  const [params] = useSearchParams();
  const ags = useApi<{ agreements: Agreement[] }>('/admin/agreements');
  const roys = useApi<{ royalties: Royalty[] }>('/admin/royalties');
  const authors = useApi<{ authors: AdminAuthor[] }>('/admin/authors');
  const books = useApi<{ books: AdminBook[] }>('/admin/books');
  const [creating, setCreating] = useState(!!params.get('book'));
  const [msg, setMsg] = useState<string | null>(null);

  const markSigned = async (a: Agreement) => {
    const date = window.prompt('Date the agreement was signed (YYYY-MM-DD):', new Date().toISOString().slice(0, 10));
    if (!date) return;
    try { await api(`/admin/agreements/${a.id}`, { method: 'PATCH', body: { status: 'signed', signed_at: date } }); ags.reload(); }
    catch (e) { setMsg(errorMessage(e)); }
  };

  return (
    <>
      <AdminHeader title="Agreements & royalties" actions={!creating && <Button onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> Record agreement</Button>}>
        A rate is <strong>proposed</strong> until the agreement is marked <strong>signed</strong>. Only signed agreements are used to calculate royalties when a book sells.
      </AdminHeader>
      {msg && <Alert tone="error" className="mb-4">{msg}</Alert>}
      {creating && authors.data && books.data && (
        <div className="mb-8">
          <AgreementForm authors={authors.data.authors} books={books.data.books} initialBook={params.get('book') ?? undefined} initialAuthor={params.get('author') ?? undefined}
            onDone={() => { setCreating(false); ags.reload(); }} onCancel={() => setCreating(false)} />
        </div>
      )}

      {ags.loading ? <Spinner /> : ags.error ? <ErrorState message={ags.error.message} onRetry={ags.reload} /> : !ags.data!.agreements.length ? (
        <EmptyState icon={FileSignature} title="No agreements yet">Record one when you agree terms with a partner author.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Author / book</th><th className={thClass}>Rate</th><th className={thClass}>Status</th><th className={thClass}>Term</th><th className={thClass}></th></tr></thead>
            <tbody>
              {ags.data!.agreements.map((a) => (
                <tr key={a.id}>
                  <td className={tdClass}><p className="font-medium">{a.author?.display_name}</p><p className="text-sm text-muted">{a.book?.title ?? 'No book linked'}</p>{a.notes?.startsWith('DEMONSTRATION') && <Badge tone="warning" className="mt-1">Demo</Badge>}</td>
                  <td className={tdClass}>{pct(a.revenue_share_bps)} <span className="block text-xs text-muted">{a.calculation_basis === 'gross_sale' ? 'of sale price' : 'of net receipts'}</span></td>
                  <td className={tdClass}><Badge tone={a.status === 'signed' ? 'success' : a.status === 'terminated' ? 'neutral' : 'warning'}>{a.status === 'signed' ? 'Signed (agreed)' : a.status === 'terminated' ? 'Terminated' : `${a.status === 'sent' ? 'Sent' : 'Draft'} (proposed)`}</Badge>{a.signed_at && <span className="block text-xs text-muted">Signed {formatDate(a.signed_at)}</span>}</td>
                  <td className={tdClass + ' text-sm'}>{a.start_date ? formatDate(a.start_date) : 'No start'} – {a.end_date ? formatDate(a.end_date) : 'open'}</td>
                  <td className={tdClass}>{a.status !== 'signed' && a.status !== 'terminated' && <Button size="sm" variant="secondary" onClick={() => markSigned(a)}>Mark signed</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="mt-12 text-2xl">Royalties earned</h2>
      <p className="mt-1 text-sm text-muted">Created automatically, once per book sold, when a payment is verified — never twice for the same sale.</p>
      {roys.loading ? <Spinner /> : roys.error ? <ErrorState message={roys.error.message} onRetry={roys.reload} /> : !roys.data!.royalties.length ? (
        <p className="mt-4 text-muted">No royalties yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Author</th><th className={thClass}>Sale</th><th className={thClass}>Amount</th><th className={thClass}>Status</th></tr></thead>
            <tbody>
              {roys.data!.royalties.map((r) => (
                <tr key={r.id}>
                  <td className={tdClass}>{r.author?.display_name}</td>
                  <td className={tdClass}>{r.order_item?.title_snapshot}<span className="block text-xs text-muted">{r.order_item?.order?.order_number} · {formatDate(r.created_at)}</span></td>
                  <td className={tdClass}>{cedis(r.amount_minor)}<span className="block text-xs text-muted">{pct(r.share_bps)} of {cedis(r.gross_minor)}</span></td>
                  <td className={tdClass}><Badge tone={r.status === 'paid' ? 'success' : r.status === 'void' ? 'neutral' : 'warning'}>{r.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
