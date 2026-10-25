import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import type { Request } from 'express';

const message = { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment and try again.' } };
const common = { standardHeaders: 'draft-8' as const, legacyHeaders: false, message };

/** Use the signed-in user id when present, otherwise the client IP. */
const userOrIp = (req: Request) => req.user?.id ?? ipKeyGenerator(req.ip ?? '');

export const apiLimiter = rateLimit({ ...common, windowMs: 15 * 60_000, limit: 600 });
export const formLimiter = rateLimit({ ...common, windowMs: 10 * 60_000, limit: 8 });
export const checkoutLimiter = rateLimit({ ...common, windowMs: 60_000, limit: 15, keyGenerator: userOrIp });
export const verifyLimiter = rateLimit({ ...common, windowMs: 60_000, limit: 30, keyGenerator: userOrIp });
export const downloadLimiter = rateLimit({ ...common, windowMs: 10 * 60_000, limit: 30, keyGenerator: userOrIp });
export const webhookLimiter = rateLimit({ ...common, windowMs: 60_000, limit: 300 });
// Manuscript submissions carry up to 25 MB each: keep them rare per address.
// (Counts are per server process and reset on restart; see docs for a shared store before scaling out.)
const envLimit = (name: string, fallback: number) => () => Number(process.env[name]) || fallback;
export const submissionHourlyLimiter = rateLimit({ ...common, windowMs: 60 * 60_000, limit: envLimit('SUBMISSIONS_PER_HOUR', 3) });
export const submissionDailyLimiter = rateLimit({ ...common, windowMs: 24 * 60 * 60_000, limit: envLimit('SUBMISSIONS_PER_DAY', 10) });
