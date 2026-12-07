const TOKEN_KEY = 'jarvis.token';

export function getToken(): string {
  return sessionStorage.getItem(TOKEN_KEY) ?? '';
}

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token.trim());
}

export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly issues: string[] = [],
    readonly hint?: string
  ) {
    super(message);
  }

  /** One readable line: the message plus any field-level detail the API returned. */
  get detail(): string {
    const parts = [this.message];
    if (this.issues.length) parts.push(this.issues.join('; '));
    if (this.hint) parts.push(this.hint);
    return parts.join(' — ');
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${getToken()}`);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const body = data as { error?: string; detail?: string; issues?: string[]; hint?: string } | null;
    // `detail` carries the provider/filesystem explanation; without it a failure is just "HTTP 400".
    const message = [body?.error ?? `HTTP ${res.status}`, body?.detail].filter(Boolean).join(' — ');
    throw new ApiError(message, res.status, body?.issues ?? [], body?.hint);
  }
  return data as T;
}

export const post = <T>(path: string, body: unknown): Promise<T> => api<T>(path, { method: 'POST', body: JSON.stringify(body) });
export const patch = <T>(path: string, body: unknown): Promise<T> => api<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
export const del = <T>(path: string): Promise<T> => api<T>(path, { method: 'DELETE' });

export async function login(token: string): Promise<boolean> {
  const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
  if (!res.ok) return false;
  setToken(token);
  return true;
}
