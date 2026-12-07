/** Projects on the server (docs/API_BUILDER.md). Implements the same Backend interface as the browser storage, so every screen works unchanged. */
import type { Plan } from '@holoforge/plan-kernel';
import { ApiError, type ApiClient } from './api';
import { StaleError, type Backend, type ProjectMeta, type ProjectRecord } from '../projects/library';
import { summarize } from '../projects/summary';

interface ListRow { id: string; name: string; revision: number; rooms: number; area: number; levels: number; updated_at: string; created_at: string; thumbnail: string | null }
interface Doc { id: string; name: string; revision: number; updated_at: string; plan: Plan }

const ms = (iso: string): number => Date.parse(iso);

export class ServerBackend implements Backend {
  constructor(private api: ApiClient, private workspaceId: string) {}

  async listMeta(): Promise<ProjectMeta[]> {
    const out: ProjectMeta[] = [];
    let cursor: string | null = null;
    do {
      const res: { data: { data: ListRow[]; next_cursor: string | null } } = await this.api.get(`/workspaces/${this.workspaceId}/builder-projects?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      const data = res.data;
      for (const r of data.data) out.push({ id: r.id, name: r.name, revision: r.revision, rooms: r.rooms, area: r.area, levels: r.levels, createdAt: ms(r.created_at), updatedAt: ms(r.updated_at), thumb: r.thumbnail ?? undefined });
      cursor = data.next_cursor;
    } while (cursor);
    return out;
  }

  async get(id: string): Promise<ProjectRecord | undefined> {
    try {
      const { data } = await this.api.get<Doc>(`/builder-projects/${id}`);
      return { id: data.id, name: data.name, revision: data.revision, createdAt: ms(data.updated_at), updatedAt: ms(data.updated_at), plan: data.plan, ...summarize(data.plan) };
    } catch (e) { if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return undefined; throw e; }
  }

  /** The server keeps the ids, so full-record writes are not used; `create` and `save` do the work. */
  async put(): Promise<void> { throw new Error('ServerBackend writes through create() and save()'); }

  async create(draft: { name: string; plan: Plan; thumb?: string }): Promise<ProjectRecord> {
    const { data } = await this.api.post<{ id: string; revision: number }>(`/workspaces/${this.workspaceId}/builder-projects`, { name: draft.name, plan: draft.plan, thumbnail: draft.thumb });
    const now = Date.now();
    return { id: data.id, name: draft.name, revision: data.revision, createdAt: now, updatedAt: now, thumb: draft.thumb, plan: draft.plan, ...summarize(draft.plan) };
  }

  /** `base` is the revision this save started from. A 409 means someone else saved first: it becomes a StaleError, nothing is overwritten. */
  async save(id: string, content: { name: string; plan: Plan; thumb?: string }, base: number): Promise<ProjectRecord> {
    try {
      const { data } = await this.api.put<{ revision: number; updated_at: string }>(`/builder-projects/${id}`, { base, name: content.name || undefined, plan: content.plan, thumbnail: content.thumb });
      return { id, name: content.name, revision: data.revision, createdAt: ms(data.updated_at), updatedAt: ms(data.updated_at), thumb: content.thumb, plan: content.plan, ...summarize(content.plan) };
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) throw new StaleError({ revision: Number(e.body.revision), name: typeof e.body.name === 'string' ? e.body.name : undefined, updatedAt: typeof e.body.updated_at === 'string' ? ms(e.body.updated_at) : undefined });
      throw e;
    }
  }

  async rename(id: string, name: string): Promise<boolean> {
    try { await this.api.patch(`/builder-projects/${id}`, { name }); return true; } catch (e) { if (e instanceof ApiError && e.status < 500) return false; throw e; }
  }

  async duplicate(id: string, name: string): Promise<ProjectRecord | undefined> {
    try {
      const { data } = await this.api.post<{ id: string; revision: number }>(`/builder-projects/${id}/duplicate`, name ? { name } : {});
      return this.get(data.id);
    } catch (e) { if (e instanceof ApiError && e.status === 404) return undefined; throw e; }
  }

  async remove(id: string): Promise<void> { await this.api.del(`/builder-projects/${id}`); }
}
