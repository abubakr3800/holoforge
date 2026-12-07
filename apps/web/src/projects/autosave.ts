/**
 * Saves a project shortly after it changes, and on demand. States: saved, unsaved (waiting for the pause), saving, error.
 * While a save is running, new changes mark it dirty again and one more save follows, so the last change is never lost
 * and two saves never overlap.
 */
import type { Plan } from '@holoforge/plan-kernel';
import { StaleError, type Library } from './library';

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'error' | 'conflict';
/** What the server says is newest, when our save was based on an older revision. */
export interface ConflictInfo { revision: number; name?: string; updatedAt?: number }
export interface Snapshot { name: string; plan: Plan }

export class Autosave {
  state: SaveState = 'saved';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private dirty = false;

  constructor(private library: Library, private id: string, private snapshot: () => Snapshot, private onState: (s: SaveState) => void, private makeThumb: (plan: Plan) => string | undefined = () => undefined, private delayMs = 800, private revision = 0, private onConflict: (c: ConflictInfo) => void = () => undefined) {}

  /** The revision our next save is based on (the server needs it to detect that someone else saved first). */
  get base(): number { return this.revision; }

  /** After choosing to keep our version over theirs: base the next save on their revision and save again. */
  keepMine(serverRevision: number): Promise<void> { this.revision = serverRevision; this.dirty = true; this.set('unsaved'); return this.flush(); }

  /** After taking their version: our unsaved changes are dropped. */
  adopt(serverRevision: number): void { this.revision = serverRevision; this.dirty = false; clearTimeout(this.timer); this.set('saved'); }

  private set(s: SaveState): void { if (s !== this.state) { this.state = s; this.onState(s); } }

  /** Call after every change. Saving happens once the person pauses for `delayMs`. */
  touch(): void {
    this.dirty = true; this.set('unsaved');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  /** Saves now (Ctrl+S, leaving the editor). Resolves when everything changed so far is stored. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.running) { await this.running; if (!this.dirty) return; }
    if (!this.dirty) return;
    this.running = (async () => {
      while (this.dirty) {
        this.dirty = false; this.set('saving');
        const { name, plan } = this.snapshot();
        try { const saved = await this.library.save(this.id, { name, plan, thumb: this.makeThumb(plan) }, this.revision); if (saved) this.revision = saved.revision; }
        catch (e) {
          this.dirty = true;
          if (e instanceof StaleError) { this.set('conflict'); this.onConflict(e.server); } else this.set('error');
          return;
        }
      }
      this.set('saved');
    })();
    try { await this.running; } finally { this.running = null; }
  }

  dispose(): void { clearTimeout(this.timer); }
}
