import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Mail } from 'lucide-react';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, errorMessage } from '../lib/api';
import { SUPPORT_EMAIL } from '../lib/site';
import { Alert, Button, PageHeader, SelectField, TextArea, TextField } from '../components/ui';

// Must match the topics the API accepts (backend/src/routes/public.ts).
export const TOPICS = [
  { value: 'order', label: 'An order' },
  { value: 'payment', label: 'A payment problem' },
  { value: 'download', label: 'Downloading a book' },
  { value: 'refund', label: 'A refund request' },
  { value: 'author', label: 'Publishing with Pageora' },
  { value: 'copyright', label: 'A copyright concern' },
  { value: 'other', label: 'Something else' },
] as const;

type Topic = (typeof TOPICS)[number]['value'];

function validate(f: { name: string; email: string; message: string }) {
  const e: Record<string, string> = {};
  if (f.name.trim().length < 2) e.name = 'Please enter your name.';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Please enter a valid email address so we can reply.';
  if (f.message.trim().length < 10) e.message = 'Please tell us a little more (at least 10 characters).';
  if (f.message.length > 5000) e.message = 'Please keep your message under 5,000 characters.';
  return e;
}

export default function Contact() {
  useDocumentMeta('Contact Pageora', 'Contact the Pageora team about orders, payments, downloads, refunds, publishing or copyright.');
  const { me } = useAuth();
  const [params] = useSearchParams();
  const initialTopic = (TOPICS.find((t) => t.value === params.get('topic'))?.value ?? 'order') as Topic;

  const [name, setName] = useState(me?.display_name ?? '');
  const [email, setEmail] = useState(me?.email ?? '');
  const [topic, setTopic] = useState<Topic>(initialTopic);
  const [orderNumber, setOrderNumber] = useState(params.get('order') ?? '');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // spam trap, hidden from people
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const fe = validate({ name, email, message });
    setErrors(fe);
    setError(null);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      await api('/support', { body: { name, email, topic, order_number: orderNumber.trim(), message, website } });
      setSent(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldErrors());
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container-page">
      <PageHeader eyebrow="Contact" title="Talk to the Pageora team">
        Questions about an order, a payment, a download, a refund, publishing or copyright — send us a message and we'll reply by email.
      </PageHeader>

      <div className="grid gap-12 pt-10 lg:grid-cols-[1fr_320px]">
        <section aria-labelledby="form-title" className="max-w-2xl">
          <h2 id="form-title" className="sr-only">Contact form</h2>
          {sent ? (
            <div className="rounded-2xl border border-success/30 bg-success/[0.06] p-8" role="status">
              <CheckCircle2 className="size-9 text-success" aria-hidden />
              <h3 className="mt-4 text-2xl">Message received</h3>
              <p className="mt-2 text-ink-soft">
                Thank you, {name.split(' ')[0]}. Your message has been saved and the Pageora team will reply to <strong>{email}</strong>.
              </p>
              <p className="mt-3 text-sm text-muted">Please don't send the same message twice — it won't speed things up.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/help" className="font-medium underline underline-offset-4">Browse Help &amp; FAQ</Link>
                <button type="button" className="text-muted underline underline-offset-4" onClick={() => { setSent(false); setMessage(''); }}>
                  Send another message
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-5">
              {error && <Alert tone="error">{error}</Alert>}
              <div className="grid gap-5 sm:grid-cols-2">
                <TextField label="Your name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} error={errors.name} maxLength={120} />
                <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} maxLength={200} />
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <SelectField label="What is it about?" value={topic} onChange={(e) => setTopic(e.target.value as Topic)} error={errors.topic}>
                  {TOPICS.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </SelectField>
                <TextField
                  label="Order number"
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  error={errors.order_number}
                  maxLength={40}
                  placeholder="e.g. PGO-261024-A1B2C3"
                  hint="Optional — helps with order, payment and refund questions."
                />
              </div>
              <TextArea label="Message" required rows={7} value={message} onChange={(e) => setMessage(e.target.value)} error={errors.message} maxLength={5000} />
              {topic === 'copyright' && (
                <Alert tone="info">
                  For a copyright report, please include the details listed on our <Link to="/copyright#report" className="underline">Copyright &amp; Takedown page</Link>.
                </Alert>
              )}
              {topic === 'refund' && (
                <Alert tone="info">
                  Please include your order number and the reason. See how requests are assessed in our <Link to="/refunds" className="underline">refund policy</Link>.
                </Alert>
              )}
              <div className="hidden" aria-hidden>
                <label>
                  Leave this empty
                  <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
                </label>
              </div>
              <p className="text-xs text-muted">
                We use these details only to answer your message. See our <Link to="/privacy" className="underline">privacy notice</Link>.
              </p>
              <Button type="submit" size="lg" loading={busy}>Send message</Button>
            </form>
          )}
        </section>

        <aside className="space-y-6 text-[15px]">
          <div className="rounded-2xl border border-ink/12 bg-white/50 p-6">
            <h2 className="text-lg">Other ways to reach us</h2>
            {SUPPORT_EMAIL ? (
              <p className="mt-2 flex items-center gap-2 text-ink-soft">
                <Mail className="size-4 text-brown" aria-hidden />
                <a href={`mailto:${SUPPORT_EMAIL}`} className="underline underline-offset-2">{SUPPORT_EMAIL}</a>
              </p>
            ) : (
              <p className="mt-2 text-ink-soft">
                The contact form is the best way to reach us. We'll publish a support email address here once it's set up.
              </p>
            )}
          </div>
          <div className="rounded-2xl border border-ink/12 p-6">
            <h2 className="text-lg">Quick answers</h2>
            <ul className="mt-3 space-y-2 text-ink-soft">
              <li><Link to="/help#payments" className="underline decoration-ink/20 underline-offset-4 hover:text-ink">Payment pending or failed</Link></li>
              <li><Link to="/help#library" className="underline decoration-ink/20 underline-offset-4 hover:text-ink">Finding and downloading your books</Link></li>
              <li><Link to="/help#account" className="underline decoration-ink/20 underline-offset-4 hover:text-ink">Signing in and passwords</Link></li>
              <li><Link to="/refunds" className="underline decoration-ink/20 underline-offset-4 hover:text-ink">Refund policy</Link></li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
