import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../lib/supabase.js';
import { AppError, check } from '../lib/errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { submissionDailyLimiter, submissionHourlyLimiter } from '../middleware/rateLimits.js';
import { randomCode } from '../lib/crypto.js';
import { detectFileType, MIME, type DetectedType } from '../lib/files.js';
import { inspectFile } from '../lib/inspect.js';
import { sendEmail } from '../lib/email.js';
import { log } from '../lib/logger.js';

/**
 * Public author submission. Creates a PENDING_REVIEW submission only:
 * it never creates a book, never publishes anything and never changes anyone's role.
 * Manuscripts go to the private "submissions" bucket and are never publicly downloadable.
 */
export const submissionsRouter = Router();

const MANUSCRIPT_TYPES: DetectedType[] = ['pdf', 'docx', 'epub'];
const COVER_TYPES: DetectedType[] = ['jpg', 'png', 'webp'];
const MAX_MANUSCRIPT = 25 * 1024 * 1024;
const MAX_COVER = 5 * 1024 * 1024;
const MIN_MANUSCRIPT = 1024; // a real manuscript is never smaller than 1 KB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MANUSCRIPT, files: 2, fields: 30, fieldSize: 20_000 },
});

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
const yes = (message: string) => z.enum(['true', 'on', '1'], { message }).transform(() => true);

const fields = z.object({
  full_name: z.string().trim().min(2, 'Please enter your full name.').max(120),
  email: z.string().trim().email('Please enter a valid email address.').max(200),
  phone: optional(40),
  pen_name: optional(120),
  working_title: z.string().trim().min(1, 'Please enter the book title.').max(200),
  category: z.string().trim().max(80).optional(),
  genre: optional(80),
  synopsis: z.string().trim().min(100, 'Please write a synopsis of at least 100 characters.').max(5000),
  intended_audience: z.string().trim().min(10, 'Please describe who the book is for.').max(1000),
  author_bio: z.string().trim().min(30, 'Please write a short biography (at least 30 characters).').max(3000),
  word_count: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? Number(v.replace(/[, ]/g, '')) : null))
    .refine((v) => v === null || (Number.isInteger(v) && v > 0 && v <= 2_000_000), 'Please enter the word count as a whole number.'),
  third_party_content: optional(2000),
  confirms_rights: yes('You must confirm that you own the work or have the right to submit it.'),
  privacy_consent: yes('Please agree to how we handle your submission.'),
  website: z.string().max(0).optional(), // spam trap
});

function fileOf(req: { files?: unknown }, name: string): Express.Multer.File | undefined {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  return files?.[name]?.[0];
}

submissionsRouter.post(
  '/',
  submissionHourlyLimiter,
  submissionDailyLimiter,
  upload.fields([
    { name: 'manuscript', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  optionalAuth,
  async (req, res) => {
    const f = fields.parse(req.body);

    const manuscript = fileOf(req, 'manuscript');
    const cover = fileOf(req, 'cover');
    if (!manuscript) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Please attach your manuscript.', { field: 'manuscript' });
    }
    const mType = detectFileType(manuscript.buffer);
    if (!mType || !MANUSCRIPT_TYPES.includes(mType)) {
      throw new AppError(400, 'BAD_FILE_TYPE', 'The manuscript must be a PDF, Word (.docx) or EPUB file.', { field: 'manuscript' });
    }
    if (manuscript.size < MIN_MANUSCRIPT) {
      throw new AppError(400, 'FILE_TOO_SMALL', 'The manuscript file looks empty. Please attach the complete book.', { field: 'manuscript' });
    }
    const mCheck = inspectFile(manuscript.buffer, mType);
    if (!mCheck.ok) throw new AppError(400, 'UNSAFE_FILE', mCheck.reason, { field: 'manuscript' });
    let cType: DetectedType | null = null;
    if (cover) {
      cType = detectFileType(cover.buffer);
      if (!cType || !COVER_TYPES.includes(cType)) {
        throw new AppError(400, 'BAD_FILE_TYPE', 'The cover must be a JPG, PNG or WebP image.', { field: 'cover' });
      }
      if (cover.size > MAX_COVER) throw new AppError(400, 'FILE_TOO_LARGE', 'The cover image must be 5 MB or smaller.', { field: 'cover' });
      const cCheck = inspectFile(cover.buffer, cType);
      if (!cCheck.ok) throw new AppError(400, 'UNSAFE_FILE', cCheck.reason, { field: 'cover' });
    }

    let categoryId: string | null = null;
    if (f.category) {
      const cat = check(await db().from('categories').select('id').eq('slug', f.category).maybeSingle(), 'category');
      if (!cat) throw new AppError(400, 'VALIDATION_ERROR', 'Please choose a category from the list.', { field: 'category' });
      categoryId = cat.id;
    }

    const id = randomUUID();
    const reference = `SUB-${randomCode(8)}`;
    const manuscriptPath = `${id}/manuscript.${mType}`;
    const coverPath = cover && cType ? `${id}/cover.${cType}` : null;
    const uploaded: string[] = [];
    const cleanup = async () => {
      if (uploaded.length) await db().storage.from('submissions').remove(uploaded);
    };

    try {
      const up1 = await db().storage.from('submissions').upload(manuscriptPath, manuscript.buffer, { contentType: MIME[mType], upsert: false });
      if (up1.error) throw new AppError(502, 'STORAGE_ERROR', 'We could not store your manuscript. Please try again.');
      uploaded.push(manuscriptPath);
      if (cover && coverPath && cType) {
        const up2 = await db().storage.from('submissions').upload(coverPath, cover.buffer, { contentType: MIME[cType], upsert: false });
        if (up2.error) throw new AppError(502, 'STORAGE_ERROR', 'We could not store your cover image. Please try again.');
        uploaded.push(coverPath);
      }

      const { error } = await db().from('author_submissions').insert({
        id,
        reference,
        user_id: req.user?.id ?? null,
        full_name: f.full_name,
        email: f.email,
        phone: f.phone,
        pen_name: f.pen_name,
        working_title: f.working_title,
        category_id: categoryId,
        genre: f.genre,
        synopsis: f.synopsis,
        intended_audience: f.intended_audience,
        author_bio: f.author_bio,
        word_count: f.word_count,
        third_party_content: f.third_party_content,
        confirms_rights: true,
        privacy_consent_at: new Date().toISOString(),
        manuscript_path: manuscriptPath,
        // Keep only a safe display name for the original file.
        manuscript_filename: (manuscript.originalname || `manuscript.${mType}`).replace(/[^\w.\- ]+/g, '_').slice(0, 120),
        manuscript_size_bytes: manuscript.size,
        cover_path: coverPath,
        // status defaults to 'pending_review' in the database
      });
      if (error) {
        log.error('submission.insert_failed', { message: error.message });
        throw new AppError(500, 'DATABASE_ERROR', 'We could not save your submission. Please try again.');
      }
    } catch (e) {
      await cleanup();
      throw e;
    }

    void sendEmail({
      to: f.email,
      subject: `We received your submission (${reference})`,
      text: `Hello ${f.full_name},\n\nThank you for submitting "${f.working_title}" to Pageora. Your reference is ${reference}.\n\nEvery submission is reviewed personally. Submitting does not transfer any rights to Pageora and does not guarantee publication. We only publish after a written agreement is signed. We will contact you at this address.`,
    });
    res.status(201).json({ reference, status: 'pending_review' });
  },
);
