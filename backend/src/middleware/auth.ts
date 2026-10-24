import type { NextFunction, Request, Response } from 'express';
import { db } from '../lib/supabase.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export interface AuthUser {
  id: string;
  email: string;
  role: 'customer' | 'admin';
  displayName: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      rawBody?: Buffer;
    }
  }
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  const token = h.slice(7).trim();
  return token.length > 20 ? token : null;
}

async function resolveUser(token: string): Promise<AuthUser | null> {
  // Supabase validates the token signature and expiry for us.
  const { data, error } = await db().auth.getUser(token);
  if (error || !data.user) return null;
  const { data: profile } = await db()
    .from('profiles')
    .select('role, display_name, email')
    .eq('id', data.user.id)
    .maybeSingle();
  return {
    id: data.user.id,
    email: data.user.email ?? profile?.email ?? '',
    // Role comes only from the database, never from the token's user metadata.
    role: profile?.role === 'admin' ? 'admin' : 'customer',
    displayName: profile?.display_name ?? null,
  };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (!token) return next(unauthorized());
  const user = await resolveUser(token);
  if (!user) return next(unauthorized('Your session has expired. Please sign in again.'));
  req.user = user;
  next();
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (token) req.user = (await resolveUser(token)) ?? undefined;
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== 'admin') return next(forbidden('Administrator access is required.'));
  next();
}
