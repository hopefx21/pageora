import { useState, type FormEvent } from 'react';
import { Plus, Users } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { api, ApiError, errorMessage } from '../../lib/api';
import { slugify } from '../../lib/format';
import { Alert, Badge, Button, Checkbox, EmptyState, ErrorState, SelectField, Spinner, TextArea, TextField } from '../../components/ui';
import { AdminHeader } from './AdminLayout';
import type { AdminAuthor } from './types';

type Draft = Pick<AdminAuthor, 'display_name' | 'slug' | 'bio' | 'email' | 'phone' | 'website' | 'is_house' | 'status'>;
const blank: Draft = { display_name: '', slug: '', bio: '', email: '', phone: '', website: '', is_house: false, status: 'active' };

function AuthorForm({ initial, id, onDone, onCancel }: { initial: Draft; id?: string; onDone: () => void; onCancel: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((s) => ({ ...s, [k]: v, ...(k === 'display_name' && !id ? { slug: slugify(String(v)) } : {}) }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null); setErrors({});
    try {
      await api(id ? `/admin/authors/${id}` : '/admin/authors', { method: id ? 'PATCH' : 'POST', body: d });
      onDone();
    } catch (x) {
      if (x instanceof ApiError) setErrors(x.fieldErrors());
      setErr(errorMessage(x));
    } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-ink/12 bg-white/60 p-5">
      {err && <Alert tone="error">{err}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Display name" required value={d.display_name} onChange={(e) => set('display_name', e.target.value)} error={errors.display_name} maxLength={120} />
        <TextField label="Web address (slug)" required value={d.slug} onChange={(e) => set('slug', e.target.value.toLowerCase())} error={errors.slug} maxLength={120} />
      </div>
      <TextArea label="Public biography" rows={4} value={d.bio ?? ''} onChange={(e) => set('bio', e.target.value)} maxLength={3000} hint="Shown on book pages." />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Email (private)" type="email" value={d.email ?? ''} onChange={(e) => set('email', e.target.value)} error={errors.email} />
        <TextField label="Phone (private)" value={d.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
        <TextField label="Website" type="url" value={d.website ?? ''} onChange={(e) => set('website', e.target.value)} error={errors.website} placeholder="https://" />
      </div>
      <div className="flex flex-wrap items-center gap-6">
        <Checkbox checked={d.is_house} onChange={(e) => set('is_house', e.target.checked)} label="Pageora house author" />
        <div className="w-44"><SelectField label="Status" value={d.status} onChange={(e) => set('status', e.target.value as Draft['status'])}><option value="active">Active</option><option value="inactive">Inactive</option></SelectField></div>
      </div>
      <div className="flex gap-2"><Button type="submit" loading={busy}>{id ? 'Save author' : 'Add author'}</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
    </form>
  );
}

export default function AdminAuthors() {
  useDocumentMeta('Admin · Authors', null, { noindex: true });
  const { data, error, loading, reload } = useApi<{ authors: AdminAuthor[] }>('/admin/authors');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const done = () => { setEditing(null); reload(); };

  return (
    <>
      <AdminHeader title="Authors" actions={editing !== 'new' && <Button onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden /> Add author</Button>}>
        Author profiles appear on book pages. Email and phone stay private.
      </AdminHeader>
      {editing === 'new' && <div className="mb-6"><AuthorForm initial={blank} onDone={done} onCancel={() => setEditing(null)} /></div>}
      {loading ? <Spinner /> : error ? <ErrorState message={error.message} onRetry={reload} /> : !data!.authors.length ? (
        <EmptyState icon={Users} title="No authors yet">Add yourself (or “Pageora Editorial”) as the first author.</EmptyState>
      ) : (
        <ul className="divide-y divide-ink/10 border-y border-ink/10">
          {data!.authors.map((a) => (
            <li key={a.id} className="py-4">
              {editing === a.id ? (
                <AuthorForm id={a.id} initial={{ display_name: a.display_name, slug: a.slug, bio: a.bio ?? '', email: a.email ?? '', phone: a.phone ?? '', website: a.website ?? '', is_house: a.is_house, status: a.status }} onDone={done} onCancel={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-serif text-lg">{a.display_name}</p>
                    <p className="text-sm text-muted">{a.email ?? 'No email'} · {a.book_count} {a.book_count === 1 ? 'book' : 'books'}</p>
                  </div>
                  {a.is_house && <Badge>House</Badge>}
                  {a.is_demo && <Badge tone="warning">Demo</Badge>}
                  {a.status === 'inactive' && <Badge tone="neutral">Inactive</Badge>}
                  <Button size="sm" variant="secondary" onClick={() => setEditing(a.id)}>Edit</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
