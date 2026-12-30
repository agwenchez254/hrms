export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (m: string, d?: unknown) => new HttpError(400, 'BAD_REQUEST', m, d);
export const unauthorized = (m = 'Authentication required') => new HttpError(401, 'UNAUTHORIZED', m);
export const forbidden = (m = 'Forbidden', code = 'FORBIDDEN') => new HttpError(403, code, m);
export const notFound = (what = 'Resource') => new HttpError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, m: string) => new HttpError(409, code, m);
