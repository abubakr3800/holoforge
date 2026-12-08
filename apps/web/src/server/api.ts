/** The thin HTTP layer for the Laravel API. Every request carries the token; every failure becomes an ApiError with the server's code. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public body: Record<string, unknown> = {}) { super(message); }
}

export interface ApiResult<T> { status: number; data: T; etag: string | null }

export class ApiClient {
  /**
   * `token`: a bearer token (programs, the dev stand-in). `csrf`: the session's CSRF token (browser sessions): the server's cookie
   * proves who we are, and this header proves the request came from our own page. Cookies travel only to the same site.
   */
  constructor(public baseUrl: string, public token: string | null = null, private fetcher: typeof fetch = (...a) => fetch(...a), public csrf: string | null = null) {}

  async request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<ApiResult<T>> {
    let res: Response;
    try {
      res = await this.fetcher(`${this.baseUrl.replace(/\/$/, '')}${path}`, {
        method,
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...(this.csrf && method !== 'GET' ? { 'X-CSRF-Token': this.csrf } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch { throw new ApiError(0, 'network', 'The server cannot be reached.'); }
    const text = res.status === 204 || res.status === 304 ? '' : await res.text();
    let data: unknown = null;
    if (text) { try { data = JSON.parse(text); } catch { data = null; } }
    if (!res.ok && res.status !== 304) {
      const b = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
      throw new ApiError(res.status, typeof b.code === 'string' ? b.code : res.status === 401 ? 'unauthenticated' : 'error', typeof b.message === 'string' ? b.message : `HTTP ${res.status}`, b);
    }
    return { status: res.status, data: data as T, etag: res.headers.get('ETag') };
  }

  /** Sends a file as the raw body and returns the answer as text (the DXF of /convert/dwg). */
  async uploadText(path: string, file: Blob): Promise<string> {
    let res: Response;
    try {
      res = await this.fetcher(`${this.baseUrl.replace(/\/$/, '')}${path}`, {
        method: 'POST', credentials: 'same-origin', body: file,
        headers: { 'Content-Type': 'application/octet-stream', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...(this.csrf ? { 'X-CSRF-Token': this.csrf } : {}) },
      });
    } catch { throw new ApiError(0, 'network', 'The server cannot be reached.'); }
    const text = await res.text();
    if (!res.ok) {
      let b: Record<string, unknown> = {}; try { b = JSON.parse(text); } catch { /* not json */ }
      throw new ApiError(res.status, typeof b.code === 'string' ? b.code : 'error', typeof b.message === 'string' ? b.message : `HTTP ${res.status}`, b);
    }
    return text;
  }

  get<T>(path: string, headers?: Record<string, string>) { return this.request<T>('GET', path, undefined, headers); }
  post<T>(path: string, body?: unknown) { return this.request<T>('POST', path, body ?? {}); }
  put<T>(path: string, body: unknown) { return this.request<T>('PUT', path, body); }
  patch<T>(path: string, body: unknown) { return this.request<T>('PATCH', path, body); }
  del<T>(path: string) { return this.request<T>('DELETE', path); }
}
