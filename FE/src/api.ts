const TOKEN_KEY = 'hrms_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

async function call<T>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch('/api' + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}), ...headers },
    // Fastify rejects an empty body with a JSON content-type, so mutating calls always send at least {}.
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? res.statusText);
  return data as T;
}

export const api = {
  get: <T = any>(u: string) => call<T>('GET', u),
  post: <T = any>(u: string, b?: unknown, h?: Record<string, string>) => call<T>('POST', u, b, h),
  put: <T = any>(u: string, b?: unknown) => call<T>('PUT', u, b),
  patch: <T = any>(u: string, b?: unknown) => call<T>('PATCH', u, b),
  /** Authenticated download (CSV/PDF/bank file) via blob. */
  async download(url: string, filename: string) {
    const res = await fetch('/api' + url, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD', (await res.json().catch(() => null))?.error?.message ?? 'Download failed');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob()); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
  },
};

export const kes = (cents: number | null | undefined) => ((cents ?? 0) / 100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const uuid = () => crypto.randomUUID();
