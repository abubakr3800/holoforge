/**
 * Door (D) and window (W) tools. Move along a wall to see where the opening will go (it is centred on the cursor),
 * click to place it. The width, height and sill in the card are used for the next one; every value can be
 * changed later in the inspector.
 */
import { DEFAULTS, addOpening, type OpeningResult, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { t } from '../i18n';
import { formatWithUnit } from '../units';
import { runEdit } from '../ui/actions';
import { h } from '../ui/dom';
import { lengthField } from '../ui/fields';
import { toast } from '../ui/toast';
import { nearestEdge, type EdgeHit } from './edgeHit';
import type { Snapped } from './snap';
import { emptyOverlay, type Overlay, type Tool } from './types';

const STEP = 0.05;

export function createOpeningTool(store: Store, redraw: () => void, scale: () => number, type: 'door' | 'window'): Tool {
  const size: { width: number; height: number; sill: number } = { width: DEFAULTS[type].width, height: DEFAULTS[type].height, sill: DEFAULTS[type].sill };
  let hit: EdgeHit | null = null;

  const field = (key: keyof typeof size, label: string, min: number, max: number) =>
    lengthField({ label, valueM: size[key], unit: store.state.unit, min, max, onCommit: (m) => { size[key] = m; redraw(); } });
  const card = h('div', { class: 'tool-card' },
    h('h2', { class: 'small-head' }, t(type === 'door' ? 'builder.toolcard.doorTitle' : 'builder.toolcard.windowTitle')),
    h('div', { class: 'tool-card__row' }, field('width', t('builder.toolcard.width'), 0.2, 20), field('height', t('builder.inspector4.height'), 0.2, 10)),
    field('sill', t('builder.toolcard.sill'), 0, 10),
    h('p', { class: 'hint' }, t('builder.toolcard.openingHint')));

  /** Offset of the opening's near side from the wall's first corner, centred on the cursor, kept on the wall. */
  const offsetAt = (e: EdgeHit): number => {
    const raw = e.u - size.width / 2;
    const snapped = store.state.snap ? Math.round(raw / STEP) * STEP : raw;
    return Math.round(Math.min(Math.max(0, snapped), Math.max(0, e.length - size.width)) * 1000) / 1000;
  };

  return {
    id: type,
    card: () => card,
    anchor: () => undefined,
    snapPoints: () => [],
    move(p: Snapped) { hit = nearestEdge(store.state.plan, store.state.levelId, p.x, p.z, Math.max(0.35, 18 / scale())); },
    click(p: Snapped) {
      this.move(p);
      if (!hit) return;
      const target = hit;
      const result: { r: OpeningResult | null } = { r: null };
      runEdit(store, (draft) => { const r = addOpening(draft, target.room, target.edge, { type, ...size, offset: offsetAt(target) }); result.r = r; return r.ok ? { ok: true, warnings: [] } : r; });
      if (result.r?.ok) { toast(t('builder.toast.openingAdded')); store.set({ selection: [result.r.opening.id] }); }
    },
    key: () => false,
    overlay(): Overlay {
      const o = emptyOverlay();
      if (!hit) return o;
      const dx = hit.b[0] - hit.a[0], dz = hit.b[1] - hit.a[1];
      const dir: Vec2 = [dx / hit.length, dz / hit.length], out: Vec2 = [dir[1], -dir[0]];
      const off = offsetAt(hit), w = size.width, d = store.state.plan.wallThickness;
      const P = (u: number, depth: number): Vec2 => [hit!.a[0] + dir[0] * u + out[0] * depth, hit!.a[1] + dir[1] * u + out[1] * depth];
      o.polys.push({ pts: [P(off, 0), P(off + w, 0), P(off + w, d), P(off, d)], closed: true, tone: 'ghost' });
      o.labels.push({ at: P(off + w / 2, d + 0.25), text: `${formatWithUnit(w, store.state.unit)} · ${formatWithUnit(off, store.state.unit)} →` });
      return o;
    },
    dispose() { card.remove(); },
  };
}
