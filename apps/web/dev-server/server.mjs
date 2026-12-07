// A stand-in for the Laravel API, for developing and testing the web app without PHP and MySQL.
// It speaks the same contract (docs/API_BUILDER.md): same paths, same JSON, same status codes, same revision rules.
// DEVELOPMENT ONLY: passwords are plain text, nothing is rate limited, tokens are random strings kept in memory.
//   node apps/web/dev-server/server.mjs            (port 8787; set HF_DEV_DATA=/path/data.json to keep projects between runs)
import { createServer as httpServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROLE = { viewer: 1, editor: 2, admin: 3, owner: 4 };
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ulid = () => Array.from(randomBytes(26), (b) => ALPHABET[b % 32]).join('');
const iso = () => new Date().toISOString();

/** Same checks as apps/api/app/Services/Builder/PlanGuard.php. */
export function guardPlan(plan) {
  const bad = (m) => Object.assign(new Error(m), { code: 'invalid_plan', status: 422 });
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw bad('The plan must be a JSON object.');
  if (plan.schema !== 'holoforge.environment/1') throw bad('Unknown schema; expected holoforge.environment/1.');
  if (plan.units !== 'm') throw bad('Units must be metres.');
  if (typeof plan.wallThickness !== 'number' || plan.wallThickness < 0.01 || plan.wallThickness > 2) throw bad('wallThickness must be between 0.01 and 2 metres.');
  if (!plan.vertices || typeof plan.vertices !== 'object' || Array.isArray(plan.vertices)) throw bad('vertices must be an object.');
  for (const [id, v] of Object.entries(plan.vertices)) if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === 'number' && Math.abs(n) <= 1e6)) throw bad(`Vertex ${id} must be [x, z] in metres.`);
  if (!Array.isArray(plan.levels) || plan.levels.length < 1 || plan.levels.length > 64) throw bad('A plan needs between 1 and 64 levels.');
  let rooms = 0, area = 0;
  const levelIds = new Set();
  for (const level of plan.levels) {
    if (!level || typeof level.id !== 'string' || typeof level.height !== 'number' || typeof level.slab !== 'number' || !Array.isArray(level.rooms)) throw bad('Every level needs id, height, slab and rooms.');
    if (levelIds.has(level.id)) throw bad(`Duplicate level id ${level.id}.`);
    levelIds.add(level.id);
    const roomIds = new Set();
    for (const room of level.rooms) {
      if (!room || typeof room.id !== 'string' || !Array.isArray(room.ring) || room.ring.length < 3 || typeof room.height !== 'number') throw bad('Every room needs id, height and a ring of at least 3 vertices.');
      if (roomIds.has(room.id)) throw bad(`Duplicate room id ${room.id}.`);
      roomIds.add(room.id);
      const pts = room.ring.map((v) => { if (typeof v !== 'string' || !plan.vertices[v]) throw bad(`Room ${room.id} refers to a vertex that does not exist.`); return plan.vertices[v]; });
      area += Math.abs(pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
      rooms++;
    }
    for (const o of level.openings ?? []) if (!o || !roomIds.has(o.room)) throw bad('An opening refers to a room that does not exist.');
  }
  return { rooms, area: Math.round(area * 100) / 100, levels: plan.levels.length };
}

const blankPlan = () => ({ schema: 'holoforge.environment/1', units: 'm', wallThickness: 0.2, vertices: {}, levels: [{ id: 'L0', name: { ar: 'الأرضي', en: 'Ground' }, height: 3.2, slab: 0.2, rooms: [], openings: [], stairs: [], props: [] }] });
const canonical = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const isPng = (dataUrl) => /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl) && Buffer.from(dataUrl.split(',')[1], 'base64').subarray(0, 4).toString('latin1') === '\x89PNG' && dataUrl.length < 90000;

export function createServer({ dataFile = process.env.HF_DEV_DATA, checkpointSeconds = 600, keepAuto = 50 } = {}) {
  const users = [
    { id: 'USER000000000000000000DEMO', name: 'Demo Owner', email: 'demo@holoforge.local', password: 'demo1234' },
    { id: 'USER00000000000000000VIEWER', name: 'Demo Viewer', email: 'viewer@holoforge.local', password: 'viewer1234' },
    { id: 'USER0000000000000000OUTSIDER', name: 'Outsider', email: 'outsider@holoforge.local', password: 'outsider1234' },
  ];
  const workspaces = [{ id: 'WORKSPACE0000000000000000A1', name: 'Short Circuit', slug: 'sc', members: { [users[0].id]: 'owner', [users[1].id]: 'viewer' } }];
  const tokens = new Map();
  let seq = 0;
  /** @type {Map<string, any>} */
  let projects = new Map();
  if (dataFile && existsSync(dataFile)) { try { projects = new Map(JSON.parse(readFileSync(dataFile, 'utf8'))); seq = Math.max(0, ...[...projects.values()].map((p) => p.seq)); } catch { /* start empty */ } }
  const persist = () => { if (dataFile) writeFileSync(dataFile, JSON.stringify([...projects])); };

  const send = (res, status, body, headers = {}) => {
    const json = body === undefined || body === null ? '' : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ...headers });
    res.end(status === 204 || status === 304 ? undefined : json);
  };
  const fail = (res, status, code, message, extra = {}) => send(res, status, { code, message, ...extra });

  const handler = async (req, res) => {
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Authorization,Content-Type,If-None-Match,Accept', 'Access-Control-Max-Age': '600' }); return res.end(); }
    const url = new URL(req.url, 'http://x');
    const path = url.pathname.replace(/^\/api\/v1/, '');
    let body = null;
    if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
      const chunks = []; for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw) { try { body = JSON.parse(raw); } catch { return fail(res, 400, 'bad_request', 'The body must be JSON.'); } }
    }

    if (req.method === 'POST' && path === '/auth/login') {
      const u = users.find((x) => x.email === body?.email);
      if (!u || u.password !== body?.password) return fail(res, 422, 'bad_credentials', 'These credentials do not match our records.');
      const token = `${ulid()}|${randomBytes(20).toString('hex')}`;
      tokens.set(token, u.id);
      return send(res, 200, { token, user: { id: u.id, name: u.name, email: u.email, locale: 'en', digits: 'latn' } });
    }

    const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    const user = auth && users.find((x) => x.id === tokens.get(auth[1]));
    if (!user) return fail(res, 401, 'unauthenticated', 'Unauthenticated.');

    if (req.method === 'POST' && path === '/auth/logout') { tokens.delete(auth[1]); return send(res, 200, { ok: true }); }
    if (req.method === 'GET' && path === '/me') return send(res, 200, { id: user.id, name: user.name, email: user.email });
    if (req.method === 'GET' && path === '/workspaces') return send(res, 200, { data: workspaces.filter((w) => w.members[user.id]).map((w) => ({ id: w.id, name: w.name, slug: w.slug, role: w.members[user.id] })) });

    const roleIn = (wsId) => workspaces.find((w) => w.id === wsId)?.members[user.id];
    const need = (wsId, min) => { const r = roleIn(wsId); if (!r) { fail(res, 404, 'not_found', 'Not found.'); return false; } if (ROLE[r] < ROLE[min]) { fail(res, 403, 'forbidden', 'Insufficient role.'); return false; } return true; };
    const strName = (d, required) => { if (!d || !('name' in d)) { if (required) throw Object.assign(new Error('A name is required.'), { code: 'invalid_name', status: 422 }); return null; } const n = typeof d.name === 'string' ? d.name.trim() : ''; if (!n || n.length > 190) throw Object.assign(new Error('The name must be 1 to 190 characters.'), { code: 'invalid_name', status: 422 }); return n; };
    const makeRow = (workspaceId, name, plan, thumb) => {
      const info = guardPlan(plan);
      const json = canonical(plan);
      if (json.length > 8 * 1024 * 1024) throw Object.assign(new Error('The plan is larger than 8 MB.'), { code: 'plan_too_large', status: 413 });
      if (thumb && !isPng(thumb)) throw Object.assign(new Error('The thumbnail is not a PNG of at most 64 KB.'), { code: 'invalid_thumbnail', status: 422 });
      const now = iso();
      return { seq: ++seq, id: ulid(), workspaceId, name, revision: 1, ...info, plan: json, sha: sha(json), thumb: thumb ?? null, createdAt: now, updatedAt: now, deletedAt: null, revisions: [] };
    };
    const find = (id, min) => { const p = projects.get(id); if (!p || p.deletedAt || !roleIn(p.workspaceId)) { fail(res, 404, 'not_found', 'Project not found'); return null; } return need(p.workspaceId, min) ? p : null; };
    const checkpoint = (p, kind, label) => {
      const last = p.revisions.at(-1);
      p.revisions = p.revisions.filter((r) => r.number !== p.revision);
      p.revisions.push({ number: p.revision, kind, label, plan: p.plan, createdAt: iso() });
      const autos = p.revisions.filter((r) => r.kind === 'auto');
      for (const r of autos.slice(0, Math.max(0, autos.length - keepAuto))) p.revisions.splice(p.revisions.indexOf(r), 1);
      return last;
    };

    try {
      let m;
      if ((m = /^\/workspaces\/([^/]+)\/builder-projects$/.exec(path))) {
        if (req.method === 'GET') {
          if (!need(m[1], 'viewer')) return;
          const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 24) || 24, 1), 100);
          const cur = url.searchParams.get('cursor');
          const [cu, ci] = cur ? Buffer.from(cur, 'base64').toString().split('|') : [null, null];
          let rows = [...projects.values()].filter((p) => p.workspaceId === m[1] && !p.deletedAt).sort((a, b) => (a.updatedAt === b.updatedAt ? b.seq - a.seq : a.updatedAt < b.updatedAt ? 1 : -1));
          if (cu) rows = rows.filter((p) => p.updatedAt < cu || (p.updatedAt === cu && p.seq < Number(ci)));
          const page = rows.slice(0, limit);
          return send(res, 200, { data: page.map((p) => ({ id: p.id, name: p.name, revision: p.revision, rooms: p.rooms, area: p.area, levels: p.levels, updated_at: p.updatedAt, created_at: p.createdAt, thumbnail: p.thumb })), next_cursor: rows.length > limit ? Buffer.from(`${page.at(-1).updatedAt}|${page.at(-1).seq}`).toString('base64') : null });
        }
        if (req.method === 'POST') {
          if (!need(m[1], 'editor')) return;
          const row = makeRow(m[1], strName(body, true), body?.plan ?? blankPlan(), body?.thumbnail);
          projects.set(row.id, row); persist();
          return send(res, 201, { id: row.id, revision: 1 });
        }
      }
      if ((m = /^\/builder-projects\/([^/]+)$/.exec(path))) {
        if (req.method === 'GET') {
          const p = find(m[1], 'viewer'); if (!p) return;
          const etag = `"b${p.revision}"`;
          if (req.headers['if-none-match'] === etag) return send(res, 304, null, { ETag: etag });
          return send(res, 200, { id: p.id, name: p.name, revision: p.revision, role: roleIn(p.workspaceId), updated_at: p.updatedAt, plan: JSON.parse(p.plan) }, { ETag: etag, 'Cache-Control': 'private, no-cache' });
        }
        if (req.method === 'PUT') {
          const p = find(m[1], 'editor'); if (!p) return;
          if (!Number.isInteger(body?.base) || body.base < 1) return fail(res, 422, 'invalid_base', '`base` (the revision you started from) is required.');
          if (body.plan === undefined) return fail(res, 422, 'invalid_plan', '`plan` is required.');
          const name = strName(body, false);
          const next = makeRow(p.workspaceId, name ?? p.name, body.plan, body.thumbnail);
          if (p.revision !== body.base) return fail(res, 409, 'stale', 'The project was saved by someone else since you opened it.', { revision: p.revision, name: p.name, updated_at: p.updatedAt });
          if (p.sha === next.sha && (name === null || name === p.name) && !body.thumbnail) return send(res, 200, { revision: p.revision, updated_at: p.updatedAt });
          Object.assign(p, { name: name ?? p.name, revision: p.revision + 1, rooms: next.rooms, area: next.area, levels: next.levels, plan: next.plan, sha: next.sha, thumb: body.thumbnail ?? p.thumb, updatedAt: iso() });
          const last = p.revisions.at(-1);
          if (!last || (Date.now() - Date.parse(last.createdAt)) / 1000 >= checkpointSeconds) checkpoint(p, 'auto', null);
          persist();
          return send(res, 200, { revision: p.revision, updated_at: p.updatedAt });
        }
        if (req.method === 'PATCH') { const p = find(m[1], 'editor'); if (!p) return; p.name = strName(body, true); p.updatedAt = iso(); persist(); return send(res, 200, { ok: true }); }
        if (req.method === 'DELETE') { const p = find(m[1], 'admin'); if (!p) return; p.deletedAt = iso(); persist(); return send(res, 204, null); }
      }
      if ((m = /^\/builder-projects\/([^/]+)\/duplicate$/.exec(path)) && req.method === 'POST') {
        const p = find(m[1], 'editor'); if (!p) return;
        const row = makeRow(p.workspaceId, strName(body, false) ?? `${p.name} (copy)`, JSON.parse(p.plan), p.thumb);
        projects.set(row.id, row); persist();
        return send(res, 201, { id: row.id, revision: 1 });
      }
      if ((m = /^\/builder-projects\/([^/]+)\/revisions$/.exec(path))) {
        if (req.method === 'GET') { const p = find(m[1], 'viewer'); if (!p) return; return send(res, 200, { data: [...p.revisions].reverse().map((r) => ({ number: r.number, kind: r.kind, label: r.label, size: r.plan.length, created_at: r.createdAt })) }); }
        if (req.method === 'POST') { const p = find(m[1], 'editor'); if (!p) return; checkpoint(p, 'manual', typeof body?.label === 'string' ? body.label.trim().slice(0, 190) : null); persist(); return send(res, 201, { number: p.revision }); }
      }
      if ((m = /^\/builder-projects\/([^/]+)\/revisions\/(\d+)$/.exec(path)) && req.method === 'GET') {
        const p = find(m[1], 'viewer'); if (!p) return;
        const r = p.revisions.find((x) => x.number === Number(m[2])); if (!r) return fail(res, 404, 'not_found', 'Revision not found.');
        return send(res, 200, { number: r.number, plan: JSON.parse(r.plan) });
      }
      if ((m = /^\/builder-projects\/([^/]+)\/revisions\/(\d+)\/restore$/.exec(path)) && req.method === 'POST') {
        const p = find(m[1], 'editor'); if (!p) return;
        const r = p.revisions.find((x) => x.number === Number(m[2])); if (!r) return fail(res, 404, 'not_found', 'Revision not found.');
        const next = makeRow(p.workspaceId, p.name, JSON.parse(r.plan));
        Object.assign(p, { revision: p.revision + 1, rooms: next.rooms, area: next.area, levels: next.levels, plan: next.plan, sha: next.sha, updatedAt: iso() });
        p.revisions.push({ number: p.revision, kind: 'restore', label: `Restored from #${m[2]}`, plan: p.plan, createdAt: iso() });
        persist();
        return send(res, 200, { revision: p.revision });
      }
      return fail(res, 404, 'not_found', 'Not found.');
    } catch (e) {
      if (e && e.status) return fail(res, e.status, e.code, e.message);
      return fail(res, 500, 'server_error', String(e?.message ?? e));
    }
  };
  return httpServer((req, res) => { handler(req, res).catch((e) => fail(res, 500, 'server_error', String(e?.message ?? e))); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8787);
  createServer().listen(port, '127.0.0.1', () => console.log(`Holoforge dev API on http://127.0.0.1:${port}/api/v1  (demo@holoforge.local / demo1234, viewer@holoforge.local / viewer1234)`));
}
