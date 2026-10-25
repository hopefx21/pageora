import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../lib/supabase.js';
import { AppError, badRequest, check, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { emailConfigured, sendEmail } from '../../lib/email.js';

/** Admin review of author submissions. Mounted behind requireAuth + requireAdmin. */
export const adminSubmissionsRouter = Router();
const uuid = z.string().uuid();

export const SUBMISSION_STATUSES = ['pending_review', 'in_review', 'revisions_requested', 'accepted', 'rejected'] as const;

const LIST_COLUMNS = `id, reference, full_name, email, pen_name, working_title, genre, status, created_at, decided_at,
  converted_book_id, category:categories ( name )`;

adminSubmissionsRouter.get('/submissions', async (req, res) => {
  const { status } = z.object({ status: z.enum([...SUBMISSION_STATUSES, 'open', 'all']).default('open') }).parse(req.query);
  let q = db().from('author_submissions').select(LIST_COLUMNS).order('created_at', { ascending: false }).limit(300);
  if (status === 'open') q = q.in('status', ['pending_review', 'in_review', 'revisions_requested']);
  else if (status !== 'all') q = q.eq('status', status);
  res.json({ submissions: check(await q, 'submissions'), email_configured: emailConfigured() });
});

adminSubmissionsRouter.get('/submissions/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const s = check(
    await db()
      .from('author_submissions')
      .select('*, category:categories ( id, slug, name ), decider:profiles!author_submissions_decided_by_fkey ( display_name, email ), book:books!author_submissions_converted_book_id_fkey ( id, slug, title, status )')
      .eq('id', id)
      .maybeSingle(),
    'submission',
  ) as Record<string, any> | null;
  if (!s) throw notFound('Submission not found.');
  const { manuscript_path, cover_path, ...rest } = s;
  // Storage paths stay on the server; the admin opens files through short-lived links.
  res.json({ submission: { ...rest, has_manuscript: !!manuscript_path, has_cover: !!cover_path }, email_configured: emailConfigured() });
});

/** 2-minute private link to the manuscript or submitted cover. Every access is audited. */
adminSubmissionsRouter.post('/submissions/:id/file-link', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { kind, acknowledge_unscanned } = z
    .object({ kind: z.enum(['manuscript', 'cover']), acknowledge_unscanned: z.boolean().optional() })
    .parse(req.body);
  const s = check(
    await db().from('author_submissions').select('reference, manuscript_path, manuscript_filename, cover_path, scan_status').eq('id', id).maybeSingle(),
    'submission',
  );
  if (!s) throw notFound('Submission not found.');
  // Files from the public are not malware-scanned yet: never open an infected file, and make the
  // admin explicitly acknowledge an unscanned one.
  if (s.scan_status === 'infected') throw conflict('This file was flagged by the malware scanner and cannot be opened.', 'FILE_INFECTED');
  if (s.scan_status !== 'clean' && !acknowledge_unscanned) {
    throw new AppError(409, 'UNSCANNED_FILE', 'This file has not been scanned for malware. Confirm you will open it in a safe viewer.', { scan_status: s.scan_status });
  }
  const path = kind === 'manuscript' ? s.manuscript_path : s.cover_path;
  if (!path) throw notFound(kind === 'manuscript' ? 'No manuscript was uploaded.' : 'No cover was uploaded.');
  const ext = path.split('.').pop();
  const signed = await db()
    .storage.from('submissions')
    .createSignedUrl(path, 120, kind === 'manuscript' ? { download: `${s.reference}-${s.manuscript_filename ?? `manuscript.${ext}`}` } : undefined);
  if (signed.error) throw new AppError(502, 'STORAGE_ERROR', 'Could not open the file. Please try again.');
  await audit(req.user!.id, `submission.${kind}_opened`, 'submission', id, { scan_status: s.scan_status, acknowledged_unscanned: !!acknowledge_unscanned });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ url: signed.data.signedUrl, expires_in: 120 });
});

const decisionSchema = z.object({
  status: z.enum(SUBMISSION_STATUSES),
  admin_notes: z.string().trim().max(5000).optional().transform((v) => (v ? v : null)),
  decision_message: z.string().trim().max(5000).optional().transform((v) => (v ? v : null)),
  // Optional rate Pageora PROPOSES (basis points: 5000 = 50%). Not an agreement.
  proposed_royalty_bps: z.number().int().min(0).max(10000).nullable().optional(),
  notify_author: z.boolean().default(false),
});

const DECISION_SUBJECT: Record<string, string> = {
  accepted: 'Good news about your Pageora submission',
  rejected: 'An update on your Pageora submission',
  revisions_requested: 'Your Pageora submission: a request for changes',
  in_review: 'Your Pageora submission is being reviewed',
  pending_review: 'Your Pageora submission',
};

adminSubmissionsRouter.patch('/submissions/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const d = decisionSchema.parse(req.body);
  const current = check(await db().from('author_submissions').select('id, reference, full_name, email, working_title, status, converted_book_id').eq('id', id).maybeSingle(), 'submission');
  if (!current) throw notFound('Submission not found.');
  if (current.converted_book_id && d.status !== 'accepted') {
    throw conflict('This submission has already become a draft book, so it must stay accepted. Archive the book instead if needed.');
  }
  if (d.notify_author && !d.decision_message) throw badRequest('Write the message to send to the author.');
  if (d.notify_author && !emailConfigured()) {
    throw new AppError(409, 'EMAIL_NOT_CONFIGURED', 'Email sending is not set up, so the author cannot be notified from here. Save without notifying and contact them directly.');
  }

  const isDecision = d.status === 'accepted' || d.status === 'rejected' || d.status === 'revisions_requested';
  const update: Record<string, unknown> = {
    status: d.status,
    admin_notes: d.admin_notes,
    decision_message: d.decision_message,
  };
  if (d.proposed_royalty_bps !== undefined) update.proposed_royalty_bps = d.proposed_royalty_bps;
  if (isDecision) {
    update.decided_at = new Date().toISOString();
    update.decided_by = req.user!.id;
  }
  check(await db().from('author_submissions').update(update).eq('id', id), 'update submission');

  let notified = false;
  if (d.notify_author && d.decision_message) {
    notified = await sendEmail({
      to: current.email,
      subject: `${DECISION_SUBJECT[d.status]} (${current.reference})`,
      text: `Hello ${current.full_name},\n\n${d.decision_message}\n\nSubmission: "${current.working_title}" (${current.reference})`,
    });
    if (notified) check(await db().from('author_submissions').update({ author_notified_at: new Date().toISOString() }).eq('id', id), 'mark notified');
  }
  await audit(req.user!.id, `submission.${d.status}`, 'submission', id, {
    from: current.status,
    to: d.status,
    proposed_royalty_bps: d.proposed_royalty_bps,
    notified,
  });
  res.json({ ok: true, notified });
});

/** Accepted submission -> DRAFT book (never published). Safe to call twice: returns the same book. */
adminSubmissionsRouter.post('/submissions/:id/convert', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { data, error } = await db().rpc('convert_submission_to_draft', { p_submission_id: id, p_actor_id: req.user!.id });
  if (error?.message.includes('SUBMISSION_NOT_ACCEPTED')) throw conflict('Accept the submission before creating a draft book from it.');
  if (error?.message.includes('SUBMISSION_NOT_FOUND')) throw notFound('Submission not found.');
  check({ data, error }, 'convert submission');
  res.status(201).json({ book_id: data as string });
});
