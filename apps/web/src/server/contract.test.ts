/**
 * The contract of docs/API_BUILDER.md, as tests. By default they run against the in-process dev server (dev-server/server.mjs).
 * To check the real Laravel API, start it and run:
 *   HF_CONTRACT_URL=http://localhost:8000/api/v1 HF_EMAIL=you@example.com HF_PASSWORD=... npm run test:contract -w apps/web
 * Optional: HF_VIEWER_EMAIL / HF_VIEWER_PASSWORD (a viewer in the same workspace) and HF_OUTSIDER_EMAIL / HF_OUTSIDER_PASSWORD
 * (a user outside it) switch on the role tests.
 */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VertexIndex, createEmptyPlan, createRoomFromSize, type Plan } from '@holoforge/plan-kernel';
import { ApiClient, ApiError } from './api';
import { ServerBackend } from './serverBackend';
import { Library, StaleError } from '../projects/library';
import { login } from './session';
// @ts-expect-error the dev server is plain JavaScript
import { createServer } from '../../dev-server/server.mjs';

const real = process.env.HF_CONTRACT_URL;
type Who = { email: string; password: string } | undefined;
const env = (p: string): Who => (process.env[`${p}_EMAIL`] ? { email: process.env[`${p}_EMAIL`]!, password: process.env[`${p}_PASSWORD`] ?? '' } : undefined);

let baseUrl = '', closeServer: (() => void) | null = null;
let owner: ApiClient, viewer: ApiClient | undefined, outsider: ApiClient | undefined, workspaceId = '';

const plan = (w = 4, d = 3, thickness = 0.2): Plan => { const p = createEmptyPlan(); createRoomFromSize(p, new VertexIndex(p.vertices), 'L0', w, d); p.wallThickness = thickness; return p; };
const code = async (p: Promise<unknown>): Promise<[number, string]> => { try { await p; return [200, '']; } catch (e) { if (e instanceof ApiError) return [e.status, e.code]; throw e; } };
const make = async (name = 'P', p: Plan = plan()) => (await owner.post<{ id: string; revision: number }>(`/workspaces/${workspaceId}/builder-projects`, { name, plan: p })).data;

beforeAll(async () => {
  let who: { owner: Who; viewer: Who; outsider: Who };
  if (real) { baseUrl = real; who = { owner: env('HF'), viewer: env('HF_VIEWER'), outsider: env('HF_OUTSIDER') }; if (!who.owner) throw new Error('Set HF_EMAIL and HF_PASSWORD'); }
  else {
    const server = createServer({ checkpointSeconds: 0, keepAuto: 3 });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
    closeServer = () => server.close();
    who = { owner: { email: 'demo@holoforge.local', password: 'demo1234' }, viewer: { email: 'viewer@holoforge.local', password: 'viewer1234' }, outsider: { email: 'outsider@holoforge.local', password: 'outsider1234' } };
  }
  const as = async (w: Who) => { if (!w) return undefined; const { session } = await login(baseUrl, w.email, w.password, undefined, { tokenMode: true }); return new ApiClient(baseUrl, session.token ?? null); };
  owner = (await as(who.owner))!; viewer = await as(who.viewer); outsider = await as(who.outsider);
  workspaceId = (await owner.get<{ data: { id: string }[] }>('/workspaces')).data.data[0].id;
});
afterAll(() => closeServer?.());

describe('sign in', () => {
  it('refuses wrong credentials with bad_credentials (422)', async () => {
    expect(await code(new ApiClient(baseUrl).post('/auth/login', { email: 'nobody@example.com', password: 'wrong' }))).toEqual([422, 'bad_credentials']);
  });
  it('refuses requests without a token (401)', async () => { expect((await code(new ApiClient(baseUrl).get('/workspaces')))[0]).toBe(401); });
  it('login returns a token and the user; the workspaces list shows the role', async () => {
    const who = env('HF') ?? { email: 'demo@holoforge.local', password: 'demo1234' };
    const { session, workspaces } = await login(baseUrl, who.email, who.password, undefined, { tokenMode: true });
    expect(session.token!.length).toBeGreaterThan(10);
    expect(workspaces[0]).toMatchObject({ role: expect.stringMatching(/owner|admin|editor/) });
    expect(session.workspaceId === null || workspaces.length === 1).toBe(true);
  });
  it('sign out ends the token', async () => {
    const who = env('HF') ?? { email: 'demo@holoforge.local', password: 'demo1234' };
    const { session } = await login(baseUrl, who.email, who.password, undefined, { tokenMode: true });
    const c = new ApiClient(baseUrl, session.token ?? null);
    await c.post('/auth/logout');
    expect((await code(c.get('/workspaces')))[0]).toBe(401);
  });
});

describe('projects', () => {
  it('creates, lists with a summary, and opens with the whole plan and an ETag', async () => {
    const { id, revision } = await make('Contract A', plan(6, 4));
    expect(revision).toBe(1);
    const list = (await owner.get<{ data: { id: string; name: string; rooms: number; area: number }[] }>(`/workspaces/${workspaceId}/builder-projects?limit=100`)).data.data;
    expect(list.find((p) => p.id === id)).toMatchObject({ name: 'Contract A', rooms: 1, area: 24 });
    const doc = await owner.get<{ plan: Plan; revision: number; name: string }>(`/builder-projects/${id}`);
    expect(doc.data).toMatchObject({ name: 'Contract A', revision: 1 });
    expect(doc.data.plan.vertices.v3).toEqual([6, 4]);
    expect(doc.etag).toBeTruthy();
    expect((await owner.get(`/builder-projects/${id}`, { 'If-None-Match': doc.etag! })).status).toBe(304);
  });
  it('an empty project keeps vertices as an object, not a list', async () => {
    const { id } = (await owner.post<{ id: string }>(`/workspaces/${workspaceId}/builder-projects`, { name: 'Blank' })).data;
    const doc = (await owner.get<{ plan: Plan }>(`/builder-projects/${id}`)).data;
    expect(Array.isArray(doc.plan.vertices)).toBe(false);
  });
  it('save: the right base bumps the revision; the old base gets 409 stale with the current revision and changes nothing', async () => {
    const { id } = await make('Race');
    expect((await owner.put<{ revision: number }>(`/builder-projects/${id}`, { base: 1, plan: plan(4, 3, 0.3) })).data.revision).toBe(2);
    const stale = await owner.put(`/builder-projects/${id}`, { base: 1, plan: plan(4, 3, 0.4) }).catch((e: ApiError) => e);
    expect(stale).toBeInstanceOf(ApiError);
    expect(stale).toMatchObject({ status: 409, code: 'stale', body: { revision: 2 } });
    expect(((await owner.get<{ plan: Plan }>(`/builder-projects/${id}`)).data.plan.wallThickness)).toBe(0.3);
    expect((await owner.put<{ revision: number }>(`/builder-projects/${id}`, { base: 2, plan: plan(4, 3, 0.4) })).data.revision).toBe(3);
  });
  it('saving the same plan again changes nothing; a new name does bump', async () => {
    const { id } = await make('Same');
    expect((await owner.put<{ revision: number }>(`/builder-projects/${id}`, { base: 1, plan: plan() })).data.revision).toBe(1);
    expect((await owner.put<{ revision: number }>(`/builder-projects/${id}`, { base: 1, plan: plan(), name: 'Other' })).data.revision).toBe(2);
  });
  it('refuses bad input with a code: invalid_plan, invalid_base, invalid_name, invalid_thumbnail (nothing is stored)', async () => {
    const { id } = await make('Bad');
    const broken = plan(); broken.levels[0].rooms[0].ring = ['v1', 'nope', 'v3'];
    expect(await code(owner.put(`/builder-projects/${id}`, { base: 1, plan: broken }))).toEqual([422, 'invalid_plan']);
    expect(await code(owner.put(`/builder-projects/${id}`, { plan: plan() }))).toEqual([422, 'invalid_base']);
    expect(await code(owner.put(`/builder-projects/${id}`, { base: 1, plan: plan(), name: '   ' }))).toEqual([422, 'invalid_name']);
    expect(await code(owner.put(`/builder-projects/${id}`, { base: 1, plan: plan(), thumbnail: 'data:image/png;base64,AAAA' }))).toEqual([422, 'invalid_thumbnail']);
    expect(await code(owner.post(`/workspaces/${workspaceId}/builder-projects`, { name: 'x', plan: { schema: 'other' } }))).toEqual([422, 'invalid_plan']);
    expect((await owner.get<{ revision: number }>(`/builder-projects/${id}`)).data.revision).toBe(1);
  });
  it('a thumbnail comes back in the list', async () => {
    const { id } = await make('Thumb');
    const png = `data:image/png;base64,${Buffer.from(`\x89PNG\r\n\x1a\n${'x'.repeat(40)}`, 'latin1').toString('base64')}`;
    await owner.put(`/builder-projects/${id}`, { base: 1, plan: plan(), thumbnail: png });
    const row = (await owner.get<{ data: { id: string; thumbnail: string | null }[] }>(`/workspaces/${workspaceId}/builder-projects?limit=100`)).data.data.find((p) => p.id === id);
    expect(row?.thumbnail).toBe(png);
  });
  it('rename, duplicate (independent copy), delete', async () => {
    const { id } = await make('Orig', plan(5, 5));
    await owner.patch(`/builder-projects/${id}`, { name: 'Renamed' });
    const copy = (await owner.post<{ id: string }>(`/builder-projects/${id}/duplicate`, {})).data;
    expect((await owner.get<{ name: string }>(`/builder-projects/${copy.id}`)).data.name).toBe('Renamed (copy)');
    await owner.put(`/builder-projects/${copy.id}`, { base: 1, plan: plan(5, 5, 0.9) });
    expect((await owner.get<{ plan: Plan }>(`/builder-projects/${id}`)).data.plan.wallThickness).toBe(0.2);
    expect((await owner.del(`/builder-projects/${id}`)).status).toBe(204);
    expect((await code(owner.get(`/builder-projects/${id}`)))[0]).toBe(404);
    expect((await owner.get<{ data: { id: string }[] }>(`/workspaces/${workspaceId}/builder-projects?limit=100`)).data.data.some((p) => p.id === id)).toBe(false);
  });
  it('the list pages newest first with a cursor and no repeats', async () => {
    const names: string[] = [];
    for (let i = 1; i <= 5; i++) { await make(`Page ${i}`); names.unshift(`Page ${i}`); await new Promise((r) => setTimeout(r, 5)); }
    const seen: string[] = []; let cursor: string | null = null;
    do {
      const r: { data: { data: { id: string; name: string }[]; next_cursor: string | null } } = await owner.get(`/workspaces/${workspaceId}/builder-projects?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      seen.push(...r.data.data.map((p) => p.id)); cursor = r.data.next_cursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(seen.length);
    const first5 = (await owner.get<{ data: { name: string }[] }>(`/workspaces/${workspaceId}/builder-projects?limit=5`)).data.data.map((p) => p.name);
    expect(first5).toEqual(names);
  });
});

describe('history', () => {
  it('checkpoints are listed newest first; a manual one is kept; restore makes an old revision the new head', async () => {
    const { id } = await make('Hist');
    await owner.put(`/builder-projects/${id}`, { base: 1, plan: plan(4, 3, 0.5) });
    await owner.post(`/builder-projects/${id}/revisions`, { label: 'Before the meeting' });
    await owner.put(`/builder-projects/${id}`, { base: 2, plan: plan(4, 3, 0.7) });
    const revs = (await owner.get<{ data: { number: number; kind: string; label: string | null }[] }>(`/builder-projects/${id}/revisions`)).data.data;
    expect(revs.length).toBeGreaterThan(0);
    expect(revs.some((r) => r.kind === 'manual' && r.label === 'Before the meeting')).toBe(true);
    expect(revs.map((r) => r.number)).toEqual([...revs.map((r) => r.number)].sort((a, b) => b - a));
    const old = (await owner.get<{ plan: Plan }>(`/builder-projects/${id}/revisions/2`)).data.plan;
    expect(old.wallThickness).toBe(0.5);
    const restored = (await owner.post<{ revision: number }>(`/builder-projects/${id}/revisions/2/restore`)).data;
    expect(restored.revision).toBe(4);
    expect((await owner.get<{ plan: Plan; revision: number }>(`/builder-projects/${id}`)).data).toMatchObject({ revision: 4, plan: { wallThickness: 0.5 } });
    expect((await code(owner.get(`/builder-projects/${id}/revisions/999`)))[0]).toBe(404);
  });
});

describe('roles', () => {
  it('a viewer can read but not write; an outsider sees 404', async () => {
    const { id } = await make('Roles');
    if (viewer) {
      expect((await viewer.get(`/builder-projects/${id}`)).status).toBe(200);
      expect((await code(viewer.put(`/builder-projects/${id}`, { base: 1, plan: plan(5, 5) })))[0]).toBe(403);
      expect((await code(viewer.post(`/workspaces/${workspaceId}/builder-projects`, { name: 'x' })))[0]).toBe(403);
      expect((await code(viewer.del(`/builder-projects/${id}`)))[0]).toBe(403);
    }
    if (outsider) {
      expect((await code(outsider.get(`/builder-projects/${id}`)))[0]).toBe(404);
      expect((await code(outsider.get(`/workspaces/${workspaceId}/builder-projects`)))[0]).toBe(404);
    }
  });
});

describe('ServerBackend through the Library (what the screens use)', () => {
  const lib = () => new Library(new ServerBackend(owner, workspaceId));
  it('create, list, open, save with base, rename, duplicate, remove', async () => {
    const l = lib();
    const rec = await l.create('Via library', plan(6, 4));
    expect(rec).toMatchObject({ revision: 1, rooms: 1, area: 24 });
    expect((await l.list('recent', 'via library')).map((m) => m.id)).toContain(rec.id);
    const saved = await l.save(rec.id, { name: 'Via library', plan: plan(8, 4) }, rec.revision);
    expect(saved).toMatchObject({ revision: 2, area: 32 });
    expect((await l.get(rec.id))!.plan.vertices.v3).toEqual([8, 4]);
    expect(await l.rename(rec.id, 'Renamed')).toBe(true);
    const copy = await l.duplicate(rec.id, 'Copy of it');
    expect(copy).toMatchObject({ name: 'Copy of it', area: 32 });
    await l.remove(rec.id);
    expect(await l.get(rec.id)).toBeUndefined();
  });
  it('a stale save becomes a StaleError with the server revision', async () => {
    const l = lib();
    const rec = await l.create('Stale', plan());
    await l.save(rec.id, { name: 'Stale', plan: plan(5, 5) }, 1);
    const err = await l.save(rec.id, { name: 'Stale', plan: plan(6, 6) }, 1).catch((e) => e);
    expect(err).toBeInstanceOf(StaleError);
    expect((err as StaleError).server.revision).toBe(2);
  });
});
