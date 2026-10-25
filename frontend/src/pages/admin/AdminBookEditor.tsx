import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, ExternalLink, Eye, FileText, ImageIcon, Lock, Trash2, Upload, X } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { api, ApiError, errorMessage } from '../../lib/api';
import { cedis, formatDate, parseCedis, slugify } from '../../lib/format';
import { BookCover } from '../../components/BookCover';
import { Alert, Badge, Button, ButtonLink, Checkbox, ErrorState, SelectField, Spinner, TextArea, TextField, cx } from '../../components/ui';
import { AdminHeader, BOOK_STATUS } from './AdminLayout';
import type { AdminAuthor, AdminBook, AdminCategory, Agreement } from './types';

interface Form {
  title: string; slug: string; subtitle: string; description: string; contents: string;
  category_id: string; price: string; format: AdminBook['format']; page_count: string; language: string; isbn: string;
  is_featured: boolean; source: 'house' | 'partner'; access_type: 'paid' | 'free'; copyright_holder: string; rights_cleared: boolean; rights_notes: string;
  author_ids: string[];
}

const empty: Form = {
  title: '', slug: '', subtitle: '', description: '', contents: '', category_id: '', price: '', format: 'PDF',
  page_count: '', language: 'English', isbn: '', is_featured: false, source: 'house', access_type: 'paid', copyright_holder: '',
  rights_cleared: false, rights_notes: '', author_ids: [],
};

function fromBook(b: AdminBook): Form {
  return {
    title: b.title, slug: b.slug, subtitle: b.subtitle ?? '', description: b.description ?? '', contents: b.contents ?? '',
    category_id: b.category_id ?? '', price: b.price_minor ? (b.price_minor / 100).toFixed(2) : '', format: b.format,
    page_count: b.page_count ? String(b.page_count) : '', language: b.language, isbn: b.isbn ?? '', is_featured: b.is_featured,
    source: b.source, access_type: b.access_type ?? 'paid', copyright_holder: b.copyright_holder ?? '', rights_cleared: b.rights_cleared, rights_notes: b.rights_notes ?? '',
    author_ids: b.authors.map((a) => a.id),
  };
}

// ------------------------------------------------------------------ file upload card

function FileSlot({ bookId, kind, label, hint, accept, current, locked, onDone }: {
  bookId: string; kind: 'cover' | 'ebook' | 'preview'; label: string; hint: string; accept: string;
  current: string | null; locked?: string; onDone: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const upload = async (file: File) => {
    setBusy(true); setErr(null);
    const body = new FormData();
    body.append('file', file);
    try { await api(`/admin/books/${bookId}/files/${kind}`, { body }); onDone(); }
    catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  };
  const remove = async () => {
    if (!window.confirm(`Remove the ${label.toLowerCase()}?`)) return;
    setBusy(true); setErr(null);
    try { await api(`/admin/books/${bookId}/files/${kind}`, { method: 'DELETE' }); onDone(); }
    catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const Icon = kind === 'cover' ? ImageIcon : kind === 'ebook' ? Lock : FileText;
  return (
    <div className="rounded-xl border border-ink/12 bg-white/50 p-4">
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-brown" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{label}</p>
          <p className="text-[13px] text-muted">{hint}</p>
          <p className={cx('mt-1 truncate text-sm', current ? 'text-success' : 'text-muted')}>{current ? `✓ ${current}` : 'Not uploaded'}</p>
        </div>
      </div>
      {err && <Alert tone="error" className="mt-3">{err}</Alert>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" loading={busy} onClick={() => ref.current?.click()}>
          <Upload className="size-4" aria-hidden /> {current ? 'Replace' : 'Upload'}
        </Button>
        {current && !locked && <Button size="sm" variant="ghost" onClick={remove} disabled={busy}>Remove</Button>}
      </div>
      {current && locked && <p className="mt-2 text-xs text-muted">{locked}</p>}
      <input ref={ref} type="file" accept={accept} className="sr-only" aria-label={`Upload ${label}`} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
    </div>
  );
}

// ------------------------------------------------------------------ page

export default function AdminBookEditor() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const book = useApi<{ book: AdminBook }>(isNew ? null : `/admin/books/${id}`);
  const authors = useApi<{ authors: AdminAuthor[] }>('/admin/authors');
  const cats = useApi<{ categories: AdminCategory[] }>('/admin/categories');
  const agreements = useApi<{ agreements: Agreement[] }>(isNew ? null : '/admin/agreements');
  useDocumentMeta(isNew ? 'Admin · New book' : `Admin · ${book.data?.book.title ?? 'Book'}`, null, { noindex: true });

  const [f, setF] = useState<Form>(empty);
  const [slugTouched, setSlugTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);

  useEffect(() => {
    if (book.data) { setF(fromBook(book.data.book)); setSlugTouched(true); }
  }, [book.data]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => {
    const next = { ...s, [k]: v };
    if (k === 'title' && !slugTouched) next.slug = slugify(String(v));
    return next;
  });

  if (!isNew && book.loading) return <Spinner />;
  if (!isNew && book.error) return <ErrorState message={book.error.message} onRetry={book.reload} />;
  const b = book.data?.book;
  const status = b?.status ?? 'draft';

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    const fe: Record<string, string> = {};
    if (!f.title.trim()) fe.title = 'Enter a title.';
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.slug)) fe.slug = 'Use lowercase letters, numbers and single hyphens.';
    const price = f.access_type === 'free' ? 0 : f.price.trim() ? parseCedis(f.price) : 0;
    if (price === null) fe.price = 'Enter a price like 29 or 29.50.';
    if (f.page_count && !/^\d+$/.test(f.page_count)) fe.page_count = 'Whole number of pages.';
    setErrors(fe);
    if (Object.keys(fe).length) return;
    const payload = {
      title: f.title.trim(), slug: f.slug, subtitle: f.subtitle, description: f.description, contents: f.contents,
      category_id: f.category_id || null, price_minor: price ?? 0, format: f.format,
      page_count: f.page_count ? Number(f.page_count) : null, language: f.language.trim() || 'English', isbn: f.isbn,
      is_featured: f.is_featured, source: f.source, access_type: f.access_type, copyright_holder: f.copyright_holder, rights_cleared: f.rights_cleared,
      rights_notes: f.rights_notes, author_ids: f.author_ids,
    };
    setSaving(true); setMsg(null);
    try {
      if (isNew) {
        const { id: newId } = await api<{ id: string }>('/admin/books', { body: payload });
        navigate(`/admin/books/${newId}`, { replace: true });
      } else {
        await api(`/admin/books/${id}`, { method: 'PATCH', body: payload });
        setMsg({ tone: 'success', text: 'Saved.' });
        book.reload();
      }
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors());
      setMsg({ tone: 'error', text: errorMessage(err) });
    } finally { setSaving(false); }
  };

  const setStatus = async (next: AdminBook['status']) => {
    const confirmText: Record<string, string> = {
      published: 'Publish this book? It will appear in the store and can be bought.',
      unpublished: 'Unpublish this book? It disappears from the store. Existing orders and customers\' access are kept.',
      archived: 'Archive this book? It stays hidden. Existing orders and customers\' access are kept.',
      draft: 'Move this book back to draft?',
    };
    if (!window.confirm(confirmText[next])) return;
    setStatusBusy(true); setMsg(null);
    try {
      const res = await api<{ assets?: { ok: boolean; warning?: string } }>(`/admin/books/${id}/status`, { body: { status: next } });
      if (res.assets && !res.assets.ok) setMsg({ tone: 'warning', text: res.assets.warning ?? 'The cover and preview could not be made private yet.' });
      else setMsg({ tone: 'success', text: next === 'published' ? 'Published. It is now visible in the store.' : `Status changed to ${BOOK_STATUS[next].label.toLowerCase()}. The cover and preview are now private.` });
      book.reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    } finally { setStatusBusy(false); }
  };

  const syncAssets = async () => {
    setSyncBusy(true); setMsg(null);
    try {
      const r = await api<{ location: string }>(`/admin/books/${id}/assets/sync`, { method: 'POST' });
      setMsg({ tone: 'success', text: r.location === 'private' ? 'The cover and preview are now private.' : 'The cover and preview are now public.' });
      book.reload();
    } catch (err) { setMsg({ tone: 'error', text: errorMessage(err) }); }
    finally { setSyncBusy(false); }
  };

  const remove = async () => {
    if (!window.confirm('Delete this draft permanently? This cannot be undone.')) return;
    try { await api(`/admin/books/${id}`, { method: 'DELETE' }); navigate('/admin/books'); }
    catch (err) { setMsg({ tone: 'error', text: errorMessage(err) }); }
  };

  const checklist = b ? [
    { ok: !!b.cover_url, label: 'Cover image uploaded' },
    { ok: b.has_file, label: 'Private ebook file uploaded' },
    b.access_type === 'free' ? { ok: b.price_minor === 0, label: 'Free (no price)' } : { ok: b.price_minor > 0, label: 'Price above GH₵0' },
    { ok: !!b.description, label: 'Description' },
    { ok: !!b.category_id, label: 'Category' },
    { ok: b.authors.length > 0, label: 'At least one author' },
    { ok: !!b.copyright_holder, label: 'Copyright owner recorded' },
    { ok: b.rights_cleared, label: 'Rights confirmed' },
  ] : [];
  const ready = checklist.every((c) => c.ok);
  const bookAgreements = (agreements.data?.agreements ?? []).filter((a) => a.book_id === id);
  const unsaved = b ? JSON.stringify(fromBook(b)) !== JSON.stringify(f) : false;

  return (
    <>
      <AdminHeader
        title={isNew ? 'Create book' : b!.title}
        actions={!isNew && (
          <>
            <ButtonLink to={`/admin/books/${id}/preview`} variant="secondary"><Eye className="size-4" aria-hidden /> Preview page</ButtonLink>
            {status === 'published' && <a className="inline-flex h-11 items-center gap-2 rounded-full px-4 text-[15px] hover:bg-ink/5" href={`/books/${b!.slug}`} target="_blank" rel="noreferrer"><ExternalLink className="size-4" aria-hidden /> Public page</a>}
          </>
        )}
      >
        {isNew ? 'Fill in the details and save. The book stays a hidden draft until you publish it.' : (
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={BOOK_STATUS[status].tone}>{BOOK_STATUS[status].label}</Badge>
            {b!.is_demo && <Badge tone="warning">Demonstration content</Badge>}
            {b!.published_at && <span className="text-sm">First published {formatDate(b!.published_at)}</span>}
          </span>
        )}
      </AdminHeader>

      {msg && <Alert tone={msg.tone} className="mb-6">{msg.text}</Alert>}

      <div className="grid gap-8 xl:grid-cols-[1fr_300px]">
        <form onSubmit={save} noValidate className="space-y-8">
          <section className="space-y-5 rounded-2xl border border-ink/12 bg-white/50 p-5 sm:p-6">
            <h2 className="text-xl">1. Book details</h2>
            <TextField label="Title" required value={f.title} onChange={(e) => set('title', e.target.value)} error={errors.title} maxLength={200} />
            <TextField label="Web address (slug)" required value={f.slug} onChange={(e) => { setSlugTouched(true); set('slug', e.target.value.toLowerCase()); }} error={errors.slug} hint={`pageora…/books/${f.slug || 'your-book'}`} maxLength={120} />
            <TextField label="Subtitle" value={f.subtitle} onChange={(e) => set('subtitle', e.target.value)} maxLength={250} />
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Author(s) <span className="text-brown-deep">*</span></legend>
              {authors.loading ? <p className="text-sm text-muted">Loading authors…</p> : (
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-md border border-ink/15 bg-white/70 p-3">
                  {authors.data?.authors.length ? authors.data.authors.map((a) => (
                    <Checkbox
                      key={a.id}
                      checked={f.author_ids.includes(a.id)}
                      onChange={(e) => set('author_ids', e.target.checked ? [...f.author_ids, a.id] : f.author_ids.filter((x) => x !== a.id))}
                      label={<>{a.display_name} {a.is_house && <span className="text-xs text-muted">(house)</span>}{a.is_demo && <span className="text-xs text-warning"> (demo)</span>}</>}
                    />
                  )) : <p className="text-sm text-muted">No authors yet.</p>}
                </div>
              )}
              <p className="mt-1.5 text-[13px] text-muted">Missing an author? <Link to="/admin/authors" className="underline">Add them on the Authors page</Link>, then come back.</p>
            </fieldset>
            <TextArea label="Description" rows={7} value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={10000} hint="Shown on the book page. Blank lines start new paragraphs." />
            <TextArea label="Contents" rows={5} value={f.contents} onChange={(e) => set('contents', e.target.value)} maxLength={5000} hint="Optional. One chapter per line." />
            <div className="grid gap-5 sm:grid-cols-2">
              <SelectField label="Category" value={f.category_id} onChange={(e) => set('category_id', e.target.value)}>
                <option value="">Choose…</option>
                {cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </SelectField>
              <TextField label="Language" value={f.language} onChange={(e) => set('language', e.target.value)} maxLength={40} />
            </div>
            <SelectField label="Access" value={f.access_type} onChange={(e) => { const v = e.target.value as Form['access_type']; set('access_type', v); if (v === 'free') set('price', ''); }} hint="Free books are added to a reader's library without payment. Paid books need a verified purchase.">
              <option value="paid">Paid ebook</option>
              <option value="free">Free to read</option>
            </SelectField>
            <div className="grid gap-5 sm:grid-cols-3">
              <TextField label="Price (GH₵)" disabled={f.access_type === 'free'} inputMode="decimal" value={f.price} onChange={(e) => set('price', e.target.value)} error={errors.price} placeholder="29.00" hint={f.access_type === 'free' ? 'Free books have no price.' : f.price && parseCedis(f.price) ? `Customers pay ${cedis(parseCedis(f.price)!)}` : 'Stored exactly; the server uses this price at checkout.'} />
              <SelectField label="Format" value={f.format} onChange={(e) => set('format', e.target.value as Form['format'])}>
                <option>PDF</option><option>EPUB</option><option>PDF &amp; EPUB</option>
              </SelectField>
              <TextField label="Pages (approx.)" inputMode="numeric" value={f.page_count} onChange={(e) => set('page_count', e.target.value)} error={errors.page_count} />
            </div>
            <TextField label="ISBN" value={f.isbn} onChange={(e) => set('isbn', e.target.value)} hint="Optional" maxLength={20} />
            <Checkbox checked={f.is_featured} onChange={(e) => set('is_featured', e.target.checked)} label="Feature on the homepage" />
          </section>

          <section className="space-y-5 rounded-2xl border border-ink/12 bg-white/50 p-5 sm:p-6">
            <h2 className="text-xl">2. Rights</h2>
            <SelectField label="Whose book is this?" value={f.source} onChange={(e) => set('source', e.target.value as Form['source'])}>
              <option value="house">Pageora's own book</option>
              <option value="partner">External (partner) author</option>
            </SelectField>
            <TextField label="Copyright owner" value={f.copyright_holder} onChange={(e) => set('copyright_holder', e.target.value)} maxLength={200} hint="The person or company that owns the copyright, e.g. the author's legal name." />
            <TextArea label="Rights notes" rows={3} value={f.rights_notes} onChange={(e) => set('rights_notes', e.target.value)} maxLength={2000} hint="Internal only. E.g. where the signed agreement is, image licences." />
            <Checkbox
              checked={f.rights_cleared}
              onChange={(e) => set('rights_cleared', e.target.checked)}
              label={<>I confirm Pageora has the right to sell this ebook{f.source === 'partner' ? ' under a signed agreement with the author' : ''}, including its cover and any third-party material.</>}
            />
          </section>

          <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 border-t border-ink/10 bg-cream/95 px-1 py-4 backdrop-blur">
            <Button type="submit" loading={saving}>{isNew ? 'Save as draft' : 'Save changes'}</Button>
            {unsaved && <span className="text-sm text-warning">Unsaved changes</span>}
            {!isNew && status === 'draft' && (
              <Button variant="ghost" className="ml-auto text-danger" onClick={remove}><Trash2 className="size-4" aria-hidden /> Delete draft</Button>
            )}
          </div>
        </form>

        {!isNew && b && (
          <aside className="space-y-6">
            <section className="rounded-2xl border border-ink/12 bg-white/50 p-5">
              <h2 className="text-xl">3. Files</h2>
              <p className="mt-1 text-[13px] text-muted">
                Cover and preview are {b.assets_location === 'public' ? <strong className="text-ink">public</strong> : <strong className="text-ink">private</strong>}
                {' '}— they become public only while the book is published. The ebook is always private.
              </p>
              {b.assets_need_sync && (
                <Alert tone="warning" className="mt-3">
                  {b.assets_location === 'public' ? 'This book is not published, but its cover and preview are still public.' : 'This book is published, but its cover and preview are private.'}
                  <Button size="sm" variant="secondary" className="mt-2" onClick={syncAssets} loading={syncBusy}>
                    {b.assets_location === 'public' ? 'Make files private' : 'Make files public'}
                  </Button>
                </Alert>
              )}
              <div className="mx-auto mt-4 w-32"><BookCover title={b.title} src={b.cover_url} size="sm" /></div>
              <div className="mt-4 space-y-3">
                <FileSlot bookId={b.id} kind="ebook" label="Ebook file" hint="PDF or EPUB, up to 50 MB. Private: only buyers get a 5-minute link." accept=".pdf,.epub,application/pdf,application/epub+zip" current={b.has_file ? b.file_name : null} locked={status === 'published' ? 'Unpublish before removing. Uploading a replacement is allowed.' : undefined} onDone={book.reload} />
                <FileSlot bookId={b.id} kind="cover" label="Cover image" hint="JPG, PNG or WebP, up to 5 MB. Portrait 2:3 works best. Public only while published." accept=".jpg,.jpeg,.png,.webp,image/*" current={b.cover_url ? 'Cover uploaded' : null} locked={status === 'published' ? 'Unpublish before removing. Uploading a replacement is allowed.' : undefined} onDone={book.reload} />
                <FileSlot bookId={b.id} kind="preview" label="Free preview (optional)" hint="A sample PDF, up to 15 MB. Public only while published — include only approved sample pages." accept=".pdf,application/pdf" current={b.preview_url ? 'Preview uploaded' : null} onDone={book.reload} />
              </div>
            </section>

            {f.source === 'partner' && (
              <section className="rounded-2xl border border-ink/12 bg-white/50 p-5">
                <h2 className="text-xl">4. Royalty terms</h2>
                {bookAgreements.length === 0 ? (
                  <p className="mt-2 text-sm text-ink-soft">No agreement recorded. Royalties are only calculated from a <strong>signed</strong> agreement.</p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {bookAgreements.map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-2">
                        <span>{a.author?.display_name}: {(a.revenue_share_bps / 100).toFixed(2).replace(/\.00$/, '')}% {a.status === 'signed' ? '(agreed)' : '(proposed)'}</span>
                        <Badge tone={a.status === 'signed' ? 'success' : 'warning'}>{a.status}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <ButtonLink to={`/admin/agreements?book=${b.id}${b.authors[0] ? `&author=${b.authors[0].id}` : ''}`} variant="secondary" size="sm" className="mt-4">Record agreement</ButtonLink>
              </section>
            )}

            <section className="rounded-2xl border border-ink/12 bg-white/50 p-5">
              <h2 className="text-xl">{f.source === 'partner' ? '5' : '4'}. Publish</h2>
              <ul className="mt-3 space-y-1.5 text-sm">
                {checklist.map((c) => (
                  <li key={c.label} className={cx('flex items-center gap-2', c.ok ? 'text-success' : 'text-ink-soft')}>
                    {c.ok ? <Check className="size-4" aria-hidden /> : <X className="size-4 text-danger" aria-hidden />}
                    <span>{c.label}</span><span className="sr-only">{c.ok ? '(done)' : '(missing)'}</span>
                  </li>
                ))}
              </ul>
              {unsaved && <p className="mt-3 text-xs text-warning">Save your changes before publishing.</p>}
              <div className="mt-4 flex flex-col gap-2">
                {status !== 'published' ? (
                  <Button onClick={() => setStatus('published')} loading={statusBusy} disabled={!ready || unsaved}>Publish</Button>
                ) : (
                  <Button variant="secondary" onClick={() => setStatus('unpublished')} loading={statusBusy}>Unpublish</Button>
                )}
                {status !== 'draft' && status !== 'published' && <Button variant="ghost" onClick={() => setStatus('draft')} disabled={statusBusy}>Move to draft</Button>}
                {status !== 'archived' && status !== 'draft' && <Button variant="ghost" onClick={() => setStatus('archived')} disabled={statusBusy}>Archive</Button>}
              </div>
              <p className="mt-3 text-xs text-muted">Unpublishing or archiving never deletes orders, and customers keep books they bought.</p>
            </section>
          </aside>
        )}
      </div>
    </>
  );
}
