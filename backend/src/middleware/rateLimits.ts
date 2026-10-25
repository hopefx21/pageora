import rateLimit from 'express-rate-limit';
import type { Request } from 'express';
import { clientIpKey } from '../lib/clientIp.js';

const message = { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment and try again.' } };
// Every limiter counts the visitor address chosen by CLIENT_IP_SOURCE (see lib/clientIp.ts).
const common = { standardHeaders: 'draft-8' as const, legacyHeaders: false, message, keyGenerator: clientIpKey };

/** Use the signed-in user id when present, otherwise the visitor address. */
export const userOrIp = (req: Request) => req.user?.id ?? clientIpKey(req);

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
