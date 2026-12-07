/**
 * Surface finishes (colour + texture) for floors, ceilings, the inner faces of a room's walls and the outside of the walls.
 * Materials are stored once in `plan.materials` and referenced by id, so one wood floor can be used by many rooms.
 */
import type { Id, Plan, Room, Surface, SurfaceMaterial } from './model';
import { findRoomLevel, nextId } from './plan';
import type { Issue } from './rooms';
import type { EditResult } from './edit';

export const PRESETS = ['wood', 'tiles', 'concrete', 'brick', 'plaster', 'carpet', 'marble'] as const;
/** The most characters allowed in an embedded image (about 1 MB). The web layer shrinks pictures before this. */
export const MAX_IMAGE_CHARS = 1_400_000;

export type MaterialPatch = Partial<Pick<SurfaceMaterial, 'color' | 'texture' | 'image' | 'size' | 'roughness'>>;

const DEFAULT_SIZE: Record<string, number> = { wood: 1.2, tiles: 0.6, concrete: 2, brick: 1, plaster: 2, carpet: 1, marble: 1.5, image: 1, none: 1 };
const fail = (code: Issue['code'], message: string, params?: Issue['params']): EditResult => ({ ok: false, issues: [{ code, severity: 'error', message, params }] });

function check(m: SurfaceMaterial): EditResult | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(m.color)) return fail('material.badValue', 'The colour must look like #aabbcc.', { field: 'color' });
  if (!(m.size >= 0.05 && m.size <= 20)) return fail('material.badValue', 'One tile must be between 5 cm and 20 m.', { field: 'size' });
  if (!(m.roughness >= 0 && m.roughness <= 1)) return fail('material.badValue', 'Roughness is between 0 and 1.', { field: 'roughness' });
  if (m.texture === 'image' && !(m.image && m.image.startsWith('data:image/') && m.image.length <= MAX_IMAGE_CHARS)) return fail('material.badImage', 'The picture is missing or too large.');
  if (m.texture !== 'image' && m.texture !== 'none' && !(PRESETS as readonly string[]).includes(m.texture)) return fail('material.badValue', 'Unknown texture.', { field: 'texture' });
  return null;
}

/** Ids of every material that something still uses. */
function used(plan: Plan): Set<Id> {
  const u = new Set<Id>();
  if (plan.exteriorWall) u.add(plan.exteriorWall);
  for (const l of plan.levels) for (const r of l.rooms) for (const id of Object.values(r.finish ?? {})) if (id) u.add(id);
  return u;
}

function collect(plan: Plan): void {
  if (!plan.materials) return;
  const u = used(plan);
  for (const id of Object.keys(plan.materials)) if (!u.has(id)) delete plan.materials[id];
  if (Object.keys(plan.materials).length === 0) delete plan.materials;
}

/** Applies a change to a material held by `current` (or creates one when it has none) and returns its id; refuses invalid results. */
function upsert(plan: Plan, current: Id | undefined, patch: MaterialPatch): { id: Id } | EditResult {
  const base = current ? plan.materials?.[current] : undefined;
  const texture = patch.texture ?? base?.texture ?? 'none';
  const next: SurfaceMaterial = {
    id: base?.id ?? nextId('m', Object.keys(plan.materials ?? {})), name: base?.name ?? { en: texture === 'none' ? 'Colour' : texture, ar: texture },
    color: patch.color ?? base?.color ?? '#ffffff', texture, image: texture === 'image' ? (patch.image ?? base?.image) : undefined,
    size: patch.size ?? (patch.texture && patch.texture !== base?.texture ? DEFAULT_SIZE[texture] : base?.size) ?? DEFAULT_SIZE[texture] ?? 1, roughness: patch.roughness ?? base?.roughness ?? 0.9,
  };
  if (next.image === undefined) delete next.image;
  const bad = check(next);
  if (bad) return bad;
  (plan.materials ??= {})[next.id] = next;
  return { id: next.id };
}

/**
 * Changes one surface of one or more rooms. If the first room already has a material on that surface, that material is edited
 * and shared with all the given rooms; otherwise a new one is created. `null` removes the finish (back to the default look).
 */
export function setFinish(plan: Plan, roomIds: readonly Id[], surface: Surface, patch: MaterialPatch | null): EditResult {
  const rooms: Room[] = [];
  for (const id of roomIds) {
    const r = findRoomLevel(plan, id)?.rooms.find((x) => x.id === id);
    if (!r) return fail('room.notFound', `No room ${id}.`, { room: id });
    rooms.push(r);
  }
  if (patch === null) { for (const r of rooms) { if (r.finish) { delete r.finish[surface]; if (Object.keys(r.finish).length === 0) delete r.finish; } } collect(plan); return { ok: true, warnings: [] }; }
  const made = upsert(plan, rooms[0]?.finish?.[surface], patch);
  if ('ok' in made) return made;
  for (const r of rooms) (r.finish ??= {})[surface] = made.id;
  collect(plan);
  return { ok: true, warnings: [] };
}

/** Same as setFinish for the outside of the walls. */
export function setExteriorFinish(plan: Plan, patch: MaterialPatch | null): EditResult {
  if (patch === null) { delete plan.exteriorWall; collect(plan); return { ok: true, warnings: [] }; }
  const made = upsert(plan, plan.exteriorWall, patch);
  if ('ok' in made) return made;
  plan.exteriorWall = made.id;
  collect(plan);
  return { ok: true, warnings: [] };
}
