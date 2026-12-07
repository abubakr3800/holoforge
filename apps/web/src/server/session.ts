/**
 * Who is signed in. The server is the site this page came from (same address, /api/v1), so there is no server address to type.
 *
 * Two kinds of server answer to a sign-in:
 *  - a session cookie + a CSRF token (the native PHP API): the cookie is HttpOnly, so no script can read it; we keep only the CSRF
 *    token, which is useless without the cookie;
 *  - a bearer token (the dev stand-in, programs): kept like before.
 * Signing out ends the session or deletes the token on the server too.
 */
import { ApiClient, ApiError } from './api';

export interface User { id: string; name: string; email: string }
export interface Workspace { id: string; name: string; slug: string; role: 'viewer' | 'editor' | 'admin' | 'owner' }
export interface Session { baseUrl: string; token?: string; csrf?: string; user: User; workspaceId: string | null; workspaceName?: string }

const KEY = 'hf.session';

/**
 * Where the API lives: next to the page, at `api/v1`. Opened as https://site/holoforge/ it is /holoforge/api/v1; on localhost:5173 it is
 * /api/v1 (Vite forwards it to your PHP). VITE_API_URL overrides it for special setups. Outside a browser (tests) it is /api/v1.
 */
export const defaultApiUrl = (): string => {
  const override = import.meta.env?.VITE_API_URL as string | undefined;
  if (override) return override;
  try { return new URL('api/v1', document.baseURI).pathname; } catch { return '/api/v1'; }
};

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    // The address is always recomputed: a stored one would break when the site moves.
    return s && (s.token || s.csrf) && s.user ? { ...s, baseUrl: defaultApiUrl() } : null;
  } catch { return null; }
}
export function saveSession(s: Session | null): void {
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}

/** Signs in. Throws ApiError with code `bad_credentials` (wrong email or password), `too_many_attempts` (429), `network`, or a server error. `tokenMode` asks for a bearer token instead of a cookie session (tests, programs). */
export async function login(baseUrl: string, email: string, password: string, fetcher?: typeof fetch, opts: { tokenMode?: boolean } = {}): Promise<{ session: Session; workspaces: Workspace[] }> {
  const anon = new ApiClient(baseUrl, null, fetcher);
  const { data } = await anon.post<{ token?: string; csrf?: string; user: User }>('/auth/login', { email, password, device: 'builder', ...(opts.tokenMode ? { mode: 'token' } : {}) });
  const authed = new ApiClient(baseUrl, data.token ?? null, fetcher, data.csrf ?? null);
  const { data: ws } = await authed.get<{ data: Workspace[] }>('/workspaces');
  return { session: { baseUrl, token: data.token, csrf: data.csrf, user: data.user, workspaceId: ws.data.length === 1 ? ws.data[0].id : null, workspaceName: ws.data.length === 1 ? ws.data[0].name : undefined }, workspaces: ws.data };
}

export async function logout(s: Session, fetcher?: typeof fetch): Promise<void> {
  try { await clientFor(s, fetcher).post('/auth/logout'); } catch (e) { if (!(e instanceof ApiError)) throw e; /* an expired session is already signed out */ }
}

export const clientFor = (s: Session, fetcher?: typeof fetch): ApiClient => new ApiClient(s.baseUrl, s.token ?? null, fetcher, s.csrf ?? null);
