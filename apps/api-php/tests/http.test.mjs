// Browser-style checks of the native PHP API: cookie session, CSRF, cool-down, isolation between people, hostile input.
// Run with the API up:  HF_URL=http://127.0.0.1:8099/api/v1 HF_EMAIL=.. HF_PASSWORD=.. HF_OTHER_EMAIL=.. HF_OTHER_PASSWORD=.. node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const URL_ = process.env.HF_URL, A = { email: process.env.HF_EMAIL, password: process.env.HF_PASSWORD }, B = { email: process.env.HF_OTHER_EMAIL, password: process.env.HF_OTHER_PASSWORD };
if (!URL_ || !A.email || !B.email) throw new Error('Set HF_URL, HF_EMAIL, HF_PASSWORD, HF_OTHER_EMAIL, HF_OTHER_PASSWORD');

/** A tiny browser: keeps cookies, sends the CSRF token like the web app does. */
class Browser {
  jar = new Map(); csrf = null; lastSetCookie = '';
  async call(method, path, body, extra = {}) {
    const headers = { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.jar.size ? { Cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...(this.csrf && method !== 'GET' && !extra.noCsrf ? { 'X-CSRF-Token': this.csrf } : {}), ...(extra.headers ?? {}) };
    const res = await fetch(URL_ + path, { method, headers, body: body === undefined ? undefined : (extra.raw ?? JSON.stringify(body)), redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) { this.lastSetCookie = c; const [kv] = c.split(';'); const [k, v] = [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]; if (/expires=Thu, 01 Jan 1970|Max-Age=0/i.test(c) || v === 'deleted') this.jar.delete(k); else this.jar.set(k, v); }
    const text = await res.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
    return { status: res.status, json, text, headers: res.headers };
  }
  async login(who) { const r = await this.call('POST', '/auth/login', who); if (r.status === 200) this.csrf = r.json.csrf; return r; }
}
const plan = () => ({ schema: 'holoforge.environment/1', units: 'm', wallThickness: 0.2, vertices: { v1: [0, 0], v2: [4, 0], v3: [4, 3], v4: [0, 3] },
  levels: [{ id: 'L0', height: 3.2, slab: 0.2, rooms: [{ id: 'r1', ring: ['v1', 'v2', 'v3', 'v4'], height: 3 }], openings: [], stairs: [], props: [] }] });

test('cookie sign-in: HttpOnly + SameSite cookie, a CSRF token, no password or hash in the answer', async () => {
  const b = new Browser(); const r = await b.login(A);
  assert.equal(r.status, 200); assert.ok(r.json.csrf?.length >= 32); assert.equal(r.json.token, undefined);
  assert.match(b.lastSetCookie, /HttpOnly/i); assert.match(b.lastSetCookie, /SameSite=Lax/i);
  assert.ok(!/password|hash/i.test(r.text.replace(/password_/g, '')), 'no secrets in the body');
  assert.equal((await b.call('GET', '/me')).status, 200);
});

test('changes need the CSRF token; reads do not', async () => {
  const b = new Browser(); await b.login(A);
  const noCsrf = await b.call('POST', '/workspaces/x/builder-projects', { name: 'x' }, { noCsrf: true });
  assert.equal(noCsrf.status, 403); assert.equal(noCsrf.json.code, 'csrf');
  const wrong = await b.call('POST', '/workspaces/x/builder-projects', { name: 'x' }, { headers: { 'X-CSRF-Token': 'nope' }, noCsrf: true });
  assert.equal(wrong.status, 403);
  assert.equal((await b.call('GET', '/workspaces')).status, 200);
});

test('a project is private: another person gets 404 for read, write, delete, history; and for the list of someone else\'s workspace', async () => {
  const a = new Browser(), o = new Browser(); await a.login(A); await o.login(B);
  const ws = (await a.call('GET', '/workspaces')).json.data[0].id, ows = (await o.call('GET', '/workspaces')).json.data[0].id;
  assert.notEqual(ws, ows);
  const id = (await a.call('POST', `/workspaces/${ws}/builder-projects`, { name: 'Private', plan: plan() })).json.id;
  for (const [m, p, body] of [['GET', `/builder-projects/${id}`], ['PUT', `/builder-projects/${id}`, { base: 1, plan: plan() }], ['PATCH', `/builder-projects/${id}`, { name: 'hijack' }], ['DELETE', `/builder-projects/${id}`], ['GET', `/builder-projects/${id}/revisions`], ['POST', `/builder-projects/${id}/duplicate`, {}]])
    assert.equal((await o.call(m, p, body)).status, 404, `${m} ${p}`);
  assert.equal((await o.call('GET', `/workspaces/${ws}/builder-projects`)).status, 404);
  assert.equal((await a.call('GET', `/builder-projects/${id}`)).json.name, 'Private'); // untouched
});

test('sign-out ends the session on the server (the old cookie is dead)', async () => {
  const b = new Browser(); await b.login(A); const old = new Map(b.jar), csrf = b.csrf;
  assert.equal((await b.call('POST', '/auth/logout', {})).status, 200);
  const ghost = new Browser(); ghost.jar = old; ghost.csrf = csrf;
  assert.equal((await ghost.call('GET', '/me')).status, 401);
});

test('a session id planted before sign-in is replaced at sign-in (no fixation)', async () => {
  const b = new Browser(); b.jar.set('hf_sid', 'attackerchosenid1234567890abcdef');
  await b.login(A);
  assert.notEqual(b.jar.get('hf_sid'), 'attackerchosenid1234567890abcdef');
});

test('hostile input: wrong content type 415, broken JSON 400, huge ids and odd ids 404, no stack traces', async () => {
  const b = new Browser(); await b.login(A);
  const ws = (await b.call('GET', '/workspaces')).json.data[0].id;
  assert.equal((await b.call('POST', `/workspaces/${ws}/builder-projects`, 'name=x', { raw: 'name=x', headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await b.call('POST', `/workspaces/${ws}/builder-projects`, 1, { raw: '{broken', headers: { 'Content-Type': 'application/json' } })).status, 400);
  for (const id of ["'; DROP TABLE hf_projects; --", 'A'.repeat(200), '../../etc/passwd', '01ARZ3NDEKTSV4RRFFQ69G5FAV']) assert.equal((await b.call('GET', `/builder-projects/${encodeURIComponent(id)}`)).status, 404);
  const r = await b.call('GET', '/builder-projects/%00'); assert.ok(r.status === 404 && !/\.php|Stack trace|PDO/i.test(r.text));
  assert.equal((await b.call('GET', '/nothing-here')).status, 404);
});

test('security headers on every answer; no CORS header is ever sent', async () => {
  const r = await fetch(URL_ + '/capabilities', { headers: { Origin: 'https://evil.example' } });
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('x-frame-options'), 'DENY'); assert.equal(r.headers.get('access-control-allow-origin'), null);
});

test('repeated wrong passwords trigger a cool-down (429 with Retry-After), and the real person is not locked out from elsewhere', async () => {
  const b = new Browser(); const who = { email: `nobody-${Date.now()}@example.com`, password: 'wrong-password' };
  const codes = []; for (let i = 0; i < 7; i++) codes.push((await b.call('POST', '/auth/login', who)).status);
  assert.deepEqual(codes.slice(0, 5), [422, 422, 422, 422, 422]); assert.equal(codes[5], 429);
  const r = await b.call('POST', '/auth/login', who); assert.ok(Number(r.headers.get('retry-after')) > 0);
  assert.equal((await new Browser().login(A)).status, 200); // another address/email is unaffected
});

test('unknown email and wrong password look identical', async () => {
  const b = new Browser();
  const x = await b.call('POST', '/auth/login', { email: A.email, password: 'wrong-password-x' }), y = await b.call('POST', '/auth/login', { email: 'ghost@example.com', password: 'wrong-password-x' });
  assert.deepEqual(x.json, y.json); assert.equal(x.status, y.status);
});
