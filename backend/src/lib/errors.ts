export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST', details?: unknown) =>
  new AppError(400, code, message, details);
export const unauthorized = (message = 'Please sign in to continue.') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have permission to do that.') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Not found.') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string, code = 'CONFLICT') => new AppError(409, code, message);

/** Throws if a Supabase query returned an error. Keeps database details out of responses. */
export function check<T>(result: { data: T; error: { message: string; code?: string } | null }, context: string): T {
  if (result.error) {
    const err = new AppError(500, 'DATABASE_ERROR', 'Something went wrong. Please try again.');
    (err as AppError & { cause?: unknown }).cause = `${context}: ${result.error.message}`;
    throw err;
  }
  return result.data;
}

/** Like check(), but also fails if the query returned no row. */
export function must<T>(result: { data: T; error: { message: string; code?: string } | null }, context: string): NonNullable<T> {
  const data = check(result, context);
  if (data == null) {
    const err = new AppError(500, 'DATABASE_ERROR', 'Something went wrong. Please try again.');
    (err as AppError & { cause?: unknown }).cause = `${context}: no row`;
    throw err;
  }
  return data as NonNullable<T>;
}
