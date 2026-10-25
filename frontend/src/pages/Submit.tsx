import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileText, ImageIcon, Upload } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, errorMessage } from '../lib/api';
import type { Category } from '../lib/types';
import { Alert, Button, Checkbox, SelectField, TextArea, TextField, cx } from '../components/ui';

const MANUSCRIPT_EXT = ['.pdf', '.docx', '.epub'];
const COVER_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
const MB = 1024 * 1024;

function FileField({
  label, hint, accept, file, onChange, error, required, icon: Icon,
}: {
  label: string; hint: string; accept: string; file: File | null; onChange: (f: File | null) => void;
  error?: string; required?: boolean; icon: typeof FileText;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const id = `file-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}{required && <span className="text-brown-deep" aria-hidden> *</span>}
      </label>
      <div className={cx('flex flex-col gap-3 rounded-lg border border-dashed p-4 sm:flex-row sm:items-center', error ? 'border-danger' : 'border-ink/25')}>
        <Icon className="size-6 shrink-0 text-brown" aria-hidden />
        <div className="min-w-0 flex-1 text-sm">
          {file ? (
            <p className="truncate font-medium">{file.name} <span className="font-normal text-muted">· {(file.size / MB).toFixed(1)} MB</span></p>
          ) : (
            <p className="text-muted">No file chosen</p>
          )}
          <p id={`${id}-hint`} className="text-[13px] text-muted">{hint}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={() => ref.current?.click()}>
            <Upload className="size-4" aria-hidden /> {file ? 'Replace' : 'Choose file'}
          </Button>
          {file && !required && (
            <Button type="button" size="sm" variant="ghost" onClick={() => { onChange(null); if (ref.current) ref.current.value = ''; }}>Remove</Button>
          )}
        </div>
        <input
          ref={ref} id={id} type="file" accept={accept} className="sr-only" required={required}
          aria-invalid={!!error || undefined} aria-describedby={`${id}-hint`}
          onChange={(e) => onChange(e.target.files?.[0] ?? null)}
        />
      </div>
      {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
    </div>
  );
}

interface FormState {
  full_name: string; email: string; phone: string; pen_name: string;
  working_title: string; category: string; genre: string; word_count: string;
  synopsis: string; intended_audience: string; author_bio: string; third_party_content: string;
  confirms_rights: boolean; privacy_consent: boolean; website: string;
}

function validate(f: FormState, manuscript: File | null, cover: File | null) {
  const e: Record<string, string> = {};
  if (f.full_name.trim().length < 2) e.full_name = 'Please enter your full name.';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Please enter a valid email address.';
  if (!f.working_title.trim()) e.working_title = 'Please enter the book title.';
  if (f.synopsis.trim().length < 100) e.synopsis = `Please write at least 100 characters (${f.synopsis.trim().length} so far).`;
  if (f.intended_audience.trim().length < 10) e.intended_audience = 'Please describe who the book is for.';
  if (f.author_bio.trim().length < 30) e.author_bio = 'Please write a short biography (at least 30 characters).';
  if (f.word_count && !/^\d[\d, ]*$/.test(f.word_count.trim())) e.word_count = 'Please enter a whole number.';
  if (!manuscript) e.manuscript = 'Please attach your manuscript.';
  else if (!MANUSCRIPT_EXT.some((x) => manuscript.name.toLowerCase().endsWith(x))) e.manuscript = 'The manuscript must be a PDF, Word (.docx) or EPUB file.';
  else if (manuscript.size > 25 * MB) e.manuscript = 'The manuscript must be 25 MB or smaller.';
  if (cover && !COVER_EXT.some((x) => cover.name.toLowerCase().endsWith(x))) e.cover = 'The cover must be a JPG, PNG or WebP image.';
  else if (cover && cover.size > 5 * MB) e.cover = 'The cover image must be 5 MB or smaller.';
  if (!f.confirms_rights) e.confirms_rights = 'You must confirm you own the work or have the right to submit it.';
  if (!f.privacy_consent) e.privacy_consent = 'Please agree to how we handle your submission.';
  return e;
}

const GUIDE = [
  {
    id: 'who',
    title: 'Who can submit',
    body: (
      <p>
        Independent authors who own the rights to their book, or who have written permission from whoever does. You can write under your
        own name or a pen name. We start with books for readers in Ghana, but writers don't have to live in Ghana.
      </p>
    ),
  },
  {
    id: 'what',
    title: 'What we consider',
    body: (
      <>
        <p>Complete, carefully written books in these areas:</p>
        <ul>
          <li>Money and personal finance</li>
          <li>Business and entrepreneurship</li>
          <li>Fiction — novels, novellas and short-story collections</li>
          <li>Personal growth</li>
          <li>Culture and history</li>
        </ul>
        <p>We don't consider work that copies others' writing, contains material you don't have permission to use, or promotes hatred or violence.</p>
      </>
    ),
  },
  {
    id: 'files',
    title: 'What to send',
    body: (
      <ul>
        <li><strong>Manuscript (required):</strong> the complete book as a PDF, Word (.docx) or EPUB file, up to 25 MB.</li>
        <li>Please send a plain file: <strong>no macros, scripts, embedded files or passwords</strong>. Files with these are refused automatically, for your safety and ours.</li>
        <li><strong>Cover (optional):</strong> a JPG, PNG or WebP image up to 5 MB, if you already have one. If we publish your book, the final cover is agreed together.</li>
        <li><strong>A synopsis</strong> of what the book is about, <strong>who it's for</strong>, and a <strong>short biography</strong> of you as the author.</li>
        <li>Tell us about any material you didn't create yourself — quotations, images, or text written with AI tools.</li>
      </ul>
    ),
  },
  {
    id: 'review',
    title: 'How review works',
    body: (
      <>
        <ol className="mb-4 list-decimal space-y-1.5 pl-5">
          <li>You receive a reference number as soon as your submission is saved. It starts as <em>pending review</em>.</li>
          <li>A member of the Pageora team reads it personally.</li>
          <li>We reply by email with one of three outcomes: <em>accepted</em>, <em>revisions requested</em> or <em>not accepted</em>.</li>
          <li>If accepted, we propose terms and send a written agreement. Your book is prepared for sale only after that agreement is signed.</li>
        </ol>
        <p><strong>Submitting does not guarantee acceptance or publication</strong>, and accepted books are not published immediately — editing, files and the agreement come first.</p>
      </>
    ),
  },
  {
    id: 'royalties',
    title: 'Royalties and agreements',
    body: (
      <p>
        If we'd like to publish your book, we'll <em>propose</em> a royalty rate and the other terms — rights, territory, price and how
        royalties are reported and paid. Nothing is agreed until both sides sign a written agreement. Submitting a manuscript does not mean you
        accept any rate, and it never transfers your rights to Pageora.
      </p>
    ),
  },
  {
    id: 'contact',
    title: 'Hearing from us',
    body: (
      <p>
        We contact you at the email address you give below. If you have a question about your submission, use our{' '}
        <Link to="/contact?topic=author">contact form</Link> and include your reference number.
      </p>
    ),
  },
];

export default function Submit() {
  useDocumentMeta('Submit a Book', 'How independent authors can submit a book to Pageora for publication: guidelines, review process and royalties.');
  const { me } = useAuth();
  const cats = useApi<{ categories: Category[] }>('/categories');
  const [f, setF] = useState<FormState>({
    full_name: me?.display_name ?? '', email: me?.email ?? '', phone: '', pen_name: '',
    working_title: '', category: '', genre: '', word_count: '',
    synopsis: '', intended_audience: '', author_bio: '', third_party_content: '',
    confirms_rights: false, privacy_consent: false, website: '',
  });
  const [manuscript, setManuscript] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const formTop = useRef<HTMLDivElement>(null);

  // Fill in name and email from the signed-in account once it has loaded (never overwrite typing).
  useEffect(() => {
    if (!me) return;
    setF((s) => ({ ...s, full_name: s.full_name || me.display_name || '', email: s.email || me.email || '' }));
  }, [me]);

  // Show the confirmation from the top once it has rendered.
  useEffect(() => {
    if (reference) window.scrollTo({ top: 0 });
  }, [reference]);

  const set = <K extends keyof FormState>(k: K) => (v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const fe = validate(f, manuscript, cover);
    setErrors(fe);
    setError(null);
    if (Object.keys(fe).length) {
      setError('Please fix the highlighted fields.');
      formTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const body = new FormData();
    for (const [k, v] of Object.entries(f)) {
      if (typeof v === 'boolean') { if (v) body.append(k, 'true'); }
      else if (v.trim()) body.append(k, v.trim());
    }
    body.append('manuscript', manuscript!);
    if (cover) body.append('cover', cover);
    setBusy(true);
    try {
      const res = await api<{ reference: string }>('/submissions', { body });
      setReference(res.reference);
    } catch (err) {
      if (err instanceof ApiError) {
        const fieldErrs = err.fieldErrors();
        const field = (err.details as { field?: string } | undefined)?.field;
        if (field) fieldErrs[field] = err.message;
        setErrors(fieldErrs);
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (reference) {
    return (
      <div className="container-page">
        <div className="mx-auto mt-14 max-w-xl rounded-2xl border border-success/30 bg-success/[0.05] p-8 sm:p-10" role="status">
          <CheckCircle2 className="size-10 text-success" aria-hidden />
          <h1 className="mt-4 text-3xl sm:text-4xl">Submission received</h1>
          <p className="mt-3 text-ink-soft">Thank you for sending <strong>“{f.working_title}”</strong> to Pageora.</p>
          <div className="mt-6 rounded-xl border border-ink/12 bg-white/70 p-5">
            <p className="eyebrow">Your reference</p>
            <p className="mt-1 font-serif text-3xl tracking-wide">{reference}</p>
            <p className="mt-1 text-sm text-muted">Keep this — include it if you contact us about your submission.</p>
          </div>
          <h2 className="mt-8 text-xl">What happens next</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-ink-soft">
            <li>Your submission is now <strong>pending review</strong>. Your manuscript is stored privately.</li>
            <li>We'll reply to <strong>{f.email}</strong> once it has been reviewed.</li>
            <li>Submitting doesn't guarantee publication, and your rights stay with you.</li>
          </ul>
          <div className="mt-8 flex flex-wrap gap-4 text-sm">
            <Link to="/books" className="font-medium underline underline-offset-4">Browse the store</Link>
            <Link to="/contact?topic=author" className="text-muted underline underline-offset-4">Contact us about a submission</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page">
      <header className="border-b border-ink/10 pb-10 pt-10 sm:pt-14">
        <p className="eyebrow mb-3">For authors</p>
        <h1 className="max-w-3xl text-4xl sm:text-5xl">Submit your book to Pageora</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted">
          We publish a small number of independent authors under clear, written agreements. Read how it works, then send us your manuscript.
        </p>
      </header>

      <div className="grid gap-12 pt-10 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <div className="space-y-10 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto lg:pr-4">
          {GUIDE.map((g) => (
            <section key={g.id} className="prose-pageora text-[16px]">
              <h2 className="!mt-0 !text-2xl">{g.title}</h2>
              {g.body}
            </section>
          ))}
        </div>

        <section aria-labelledby="submit-form-title">
          <div ref={formTop} className="scroll-mt-24 rounded-2xl border border-ink/12 bg-white/55 p-5 sm:p-8">
            <h2 id="submit-form-title" className="text-2xl">Your submission</h2>
            <p className="mt-1 text-sm text-muted">Fields marked * are required.</p>
            <form onSubmit={submit} noValidate className="mt-6 space-y-6">
              {error && <Alert tone="error">{error}</Alert>}

              <fieldset className="space-y-5">
                <legend className="eyebrow mb-1">About you</legend>
                <div className="grid gap-5 sm:grid-cols-2">
                  <TextField label="Full name" required autoComplete="name" value={f.full_name} onChange={(e) => set('full_name')(e.target.value)} error={errors.full_name} maxLength={120} />
                  <TextField label="Email" type="email" required autoComplete="email" value={f.email} onChange={(e) => set('email')(e.target.value)} error={errors.email} maxLength={200} />
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <TextField label="Phone" type="tel" autoComplete="tel" value={f.phone} onChange={(e) => set('phone')(e.target.value)} hint="Optional" maxLength={40} />
                  <TextField label="Pen name" value={f.pen_name} onChange={(e) => set('pen_name')(e.target.value)} hint="Optional — if you publish under another name" maxLength={120} />
                </div>
                <TextArea label="Author biography" required rows={4} value={f.author_bio} onChange={(e) => set('author_bio')(e.target.value)} error={errors.author_bio} maxLength={3000} hint="A few sentences about you as a writer, as you'd like readers to see it." />
              </fieldset>

              <fieldset className="space-y-5 border-t border-ink/10 pt-6">
                <legend className="eyebrow mb-1">About the book</legend>
                <TextField label="Book title" required value={f.working_title} onChange={(e) => set('working_title')(e.target.value)} error={errors.working_title} maxLength={200} hint="A working title is fine." />
                <div className="grid gap-5 sm:grid-cols-2">
                  <SelectField label="Category" value={f.category} onChange={(e) => set('category')(e.target.value)} error={errors.category}>
                    <option value="">Choose a category (optional)</option>
                    {cats.data?.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                  </SelectField>
                  <TextField label="Genre" value={f.genre} onChange={(e) => set('genre')(e.target.value)} hint="Optional, e.g. literary fiction, self-help" maxLength={80} />
                </div>
                <TextField label="Approximate word count" inputMode="numeric" value={f.word_count} onChange={(e) => set('word_count')(e.target.value)} error={errors.word_count} hint="Optional" maxLength={12} />
                <TextArea label="Short synopsis" required rows={6} value={f.synopsis} onChange={(e) => set('synopsis')(e.target.value)} error={errors.synopsis} maxLength={5000} hint="What the book is about and what makes it worth reading (100–5,000 characters)." />
                <TextArea label="Intended audience" required rows={3} value={f.intended_audience} onChange={(e) => set('intended_audience')(e.target.value)} error={errors.intended_audience} maxLength={1000} hint="Who is this book for?" />
                <TextArea label="Material you didn't create yourself" rows={3} value={f.third_party_content} onChange={(e) => set('third_party_content')(e.target.value)} maxLength={2000} hint="Optional — quotations, images, co-authors, or text written with AI tools, and any permissions you have." />
              </fieldset>

              <fieldset className="space-y-5 border-t border-ink/10 pt-6">
                <legend className="eyebrow mb-1">Files</legend>
                <FileField label="Manuscript" required icon={FileText} accept=".pdf,.docx,.epub,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip" file={manuscript} onChange={setManuscript} error={errors.manuscript} hint="PDF, Word (.docx) or EPUB, up to 25 MB, without macros, scripts or passwords. Stored privately — never public." />
                <FileField label="Cover image" icon={ImageIcon} accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" file={cover} onChange={setCover} error={errors.cover} hint="Optional. JPG, PNG or WebP, up to 5 MB." />
              </fieldset>

              <fieldset className="space-y-4 border-t border-ink/10 pt-6">
                <legend className="sr-only">Confirmations</legend>
                <Checkbox
                  checked={f.confirms_rights} onChange={(e) => set('confirms_rights')(e.target.checked)} error={errors.confirms_rights}
                  label={<>I confirm that I wrote this work or own the rights to it, or have written permission from the rights holder to submit it, and that I've told Pageora about any material I didn't create myself. <span className="text-brown-deep">*</span></>}
                />
                <Checkbox
                  checked={f.privacy_consent} onChange={(e) => set('privacy_consent')(e.target.checked)} error={errors.privacy_consent}
                  label={<>I agree that Pageora may store my details and files privately to review this submission and contact me about it, as described in the <Link to="/privacy#collect" className="underline">privacy notice</Link>. <span className="text-brown-deep">*</span></>}
                />
              </fieldset>

              <div className="hidden" aria-hidden>
                <label>Leave this empty<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set('website')(e.target.value)} /></label>
              </div>

              <div className="border-t border-ink/10 pt-6">
                <Button type="submit" size="lg" loading={busy} className="w-full sm:w-auto">
                  {busy ? 'Uploading…' : 'Submit for review'}
                </Button>
                <p className="mt-3 text-xs text-muted">Submitting does not transfer your rights or guarantee publication.</p>
              </div>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
