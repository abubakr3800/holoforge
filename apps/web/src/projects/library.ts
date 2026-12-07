/**
 * The projects the person has. Local-first: records live in this browser (IndexedDB), behind a small `Backend`
 * interface so a server backend (login, sync, sharing) can be added without touching the screens.
 *
 * A record is the plan plus its name, dates and a summary (rooms, area, levels) and a small thumbnail. The list of projects
 * reads only the light "meta" part, so a long list does not load every plan.
 */
import { createEmptyPlan, type Plan } from '@holoforge/plan-kernel';
import { summarize, type PlanSummary } from './summary';

export interface ProjectMeta extends PlanSummary { id: string; name: string; createdAt: number; updatedAt: number; thumb?: string; /** Counts saves. The server uses it to detect that someone else saved first. */ revision: number }
export interface ProjectRecord extends ProjectMeta { plan: Plan }

/** Thrown when a save names a revision that is no longer the newest on the server: someone else saved in between. */
export class StaleError extends Error {
  constructor(public server: { revision: number; name?: string; updatedAt?: number }) { super('stale'); }
}

/**
 * Where projects are stored. A local backend only needs the four basic methods. A server backend also implements the optional ones,
 * because the server makes the ids and revisions and checks that a save started from the newest revision.
 */
export interface Backend {
  listMeta(): Promise<ProjectMeta[]>;
  get(id: string): Promise<ProjectRecord | undefined>;
  put(record: ProjectRecord): Promise<void>;
  remove(id: string): Promise<void>;
  create?(draft: { name: string; plan: Plan; thumb?: string }): Promise<ProjectRecord>;
  save?(id: string, content: { name: string; plan: Plan; thumb?: string }, base: number): Promise<ProjectRecord>;
  rename?(id: string, name: string): Promise<boolean>;
  duplicate?(id: string, name: string): Promise<ProjectRecord | undefined>;
}

/** In memory: used by the tests, and as a fallback when the browser blocks storage (private mode). */
export class MemoryBackend implements Backend {
  private rows = new Map<string, ProjectRecord>();
  async listMeta(): Promise<ProjectMeta[]> { return [...this.rows.values()].map(({ plan: _plan, ...meta }) => meta); }
  async get(id: string): Promise<ProjectRecord | undefined> { const r = this.rows.get(id); return r ? structuredClone(r) : undefined; }
  async put(record: ProjectRecord): Promise<void> { this.rows.set(record.id, structuredClone(record)); }
  async remove(id: string): Promise<void> { this.rows.delete(id); }
}

const DB = 'holoforge', RECORDS = 'records', META = 'meta';

const done = <T>(req: IDBRequest<T>): Promise<T> => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const finished = (tx: IDBTransaction): Promise<void> => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

export class IndexedDbBackend implements Backend {
  private db: Promise<IDBDatabase>;
  constructor() {
    this.db = new Promise((res, rej) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => { open.result.createObjectStore(RECORDS, { keyPath: 'id' }); open.result.createObjectStore(META, { keyPath: 'id' }); };
      open.onsuccess = () => res(open.result);
      open.onerror = () => rej(open.error);
    });
  }
  async listMeta(): Promise<ProjectMeta[]> { const db = await this.db; return done(db.transaction(META).objectStore(META).getAll()); }
  async get(id: string): Promise<ProjectRecord | undefined> { const db = await this.db; return done(db.transaction(RECORDS).objectStore(RECORDS).get(id)); }
  async put(record: ProjectRecord): Promise<void> {
    const db = await this.db, { plan: _plan, ...meta } = record;
    const tx = db.transaction([RECORDS, META], 'readwrite'); // both stores in one transaction: either both change or neither
    tx.objectStore(RECORDS).put(record); tx.objectStore(META).put(meta);
    await finished(tx);
  }
  async remove(id: string): Promise<void> {
    const db = await this.db;
    const tx = db.transaction([RECORDS, META], 'readwrite');
    tx.objectStore(RECORDS).delete(id); tx.objectStore(META).delete(id);
    await finished(tx);
  }
}

export type SortKey = 'recent' | 'name' | 'created';

/** Filters by name and sorts: the same rules for every list on screen (saved and pending). */
export function arrange(rows: ProjectMeta[], sort: SortKey = 'recent', query = ''): ProjectMeta[] {
  const q = query.trim().toLowerCase();
  const by: Record<SortKey, (a: ProjectMeta, b: ProjectMeta) => number> = {
    recent: (a, b) => b.updatedAt - a.updatedAt,
    created: (a, b) => b.createdAt - a.createdAt,
    name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  };
  return rows.filter((m) => !q || m.name.toLowerCase().includes(q)).sort(by[sort]);
}

export class Library {
  constructor(private backend: Backend, private now: () => number = Date.now, private makeId: () => string = () => crypto.randomUUID()) {}

  async list(sort: SortKey = 'recent', query = ''): Promise<ProjectMeta[]> { return arrange(await this.backend.listMeta(), sort, query); }

  get(id: string): Promise<ProjectRecord | undefined> { return this.backend.get(id); }

  /** A new project. Starts from `plan` (an imported file, a sample) or an empty environment. */
  async create(name: string, plan: Plan = createEmptyPlan(), thumb?: string): Promise<ProjectRecord> {
    const clean = name.trim() || 'Untitled';
    if (this.backend.create) return this.backend.create({ name: clean, plan, thumb });
    const t = this.now();
    const record: ProjectRecord = { id: this.makeId(), name: clean, createdAt: t, updatedAt: t, thumb, revision: 1, ...summarize(plan), plan };
    await this.backend.put(record);
    return record;
  }

  /** Saves new content. Keeps the creation date; refreshes the summary, the thumbnail (when given) and the edit date. */
  async save(id: string, content: { name: string; plan: Plan; thumb?: string }, base?: number): Promise<ProjectRecord | undefined> {
    if (this.backend.save) return this.backend.save(id, { ...content, name: content.name.trim() }, base ?? 0);
    const old = await this.backend.get(id);
    if (!old) return undefined;
    const record: ProjectRecord = { ...old, name: content.name.trim() || old.name, plan: content.plan, thumb: content.thumb ?? old.thumb, updatedAt: this.now(), revision: old.revision + 1, ...summarize(content.plan) };
    await this.backend.put(record);
    return record;
  }

  async rename(id: string, name: string): Promise<boolean> {
    if (this.backend.rename) return this.backend.rename(id, name.trim());
    const old = await this.backend.get(id);
    if (!old || !name.trim()) return false;
    await this.backend.put({ ...old, name: name.trim(), updatedAt: this.now() });
    return true;
  }

  async duplicate(id: string, name: string): Promise<ProjectRecord | undefined> {
    if (this.backend.duplicate) return this.backend.duplicate(id, name.trim());
    const old = await this.backend.get(id);
    if (!old) return undefined;
    const t = this.now();
    const copy: ProjectRecord = { ...old, id: this.makeId(), name: name.trim() || `${old.name} (copy)`, createdAt: t, updatedAt: t, revision: 1 };
    await this.backend.put(copy);
    return copy;
  }

  remove(id: string): Promise<void> { return this.backend.remove(id); }
}

/** IndexedDB in the browser; memory if it is blocked (the projects then last until the tab closes). */
export function createLibrary(): { library: Library; persistent: boolean } {
  try { if (typeof indexedDB !== 'undefined') return { library: new Library(new IndexedDbBackend()), persistent: true }; } catch { /* fall through */ }
  return { library: new Library(new MemoryBackend()), persistent: false };
}
