/**
 * The browser's way of signing in (cookie session + CSRF token), exercised through the real client code against a real server.
 * Runs only when HF_CONTRACT_URL points at the native PHP API (same variables as contract.test.ts); otherwise it is skipped.
 * Node has no cookie jar, so a small fetch wrapper plays the browser's part.
 */
import { describe, expect, it } from 'vitest';
import { VertexIndex, createEmptyPlan, createRoomFromSize } from '@holoforge/plan-kernel';
import { ApiClient, ApiError } from './api';
import { ServerBackend } from './serverBackend';
import { Library } from '../projects/library';
import { clientFor, login, logout } from './session';

const url = process.env.HF_CONTRACT_URL, email = process.env.HF_EMAIL ?? '', password = process.env.HF_PASSWORD ?? '';

/** A fetch that remembers Set-Cookie and sends Cookie back, like a browser tab does for the same site. */
function browserFetch(): typeof fetch {
  const jar = new Map<string, string>();
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const res = await fetch(input, { ...init, headers });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    return res;
  };
}

describe.skipIf(!url)('cookie session through the real client', () => {
  it('signs in without a token in storage, saves through the Library, and signs out for real', async () => {
    const f = browserFetch();
    const { session, workspaces } = await login(url!, email, password, f);
    expect(session.token).toBeUndefined();
    expect(session.csrf!.length).toBeGreaterThan(20);
    expect(workspaces).toHaveLength(1);

    const lib = new Library(new ServerBackend(clientFor(session, f), session.workspaceId!));
    const plan = createEmptyPlan(); createRoomFromSize(plan, new VertexIndex(plan.vertices), 'L0', 5, 4);
    const rec = await lib.create('Cookie flow', plan);
    expect(rec).toMatchObject({ revision: 1, rooms: 1, area: 20 });
    expect((await lib.save(rec.id, { name: 'Cookie flow', plan }, 1))?.revision).toBe(1); // same plan: nothing new
    await lib.remove(rec.id);

    // without the CSRF header the cookie alone is not enough
    const bare = new ApiClient(url!, null, f);
    const refused = await bare.post('/auth/logout').then(() => null, (e: ApiError) => e);
    expect(refused).toMatchObject({ status: 403, code: 'csrf' });

    await logout(session, f);
    expect(await clientFor(session, f).get('/workspaces').then(() => 200, (e: ApiError) => e.status)).toBe(401);
  });
});
