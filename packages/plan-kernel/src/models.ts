/**
 * Imported GLB models and the props that place them (milestone E5).
 * A model is stored once in `plan.models`; a prop is one placement of it in a level. Same rule as every other edit:
 * check first, write only if everything is valid, so a refused edit changes nothing.
 */
import type { Id, Level, ModelAsset, Plan, Prop, Vec2 } from './model';
import { findLevel, nextId } from './plan';
import type { Issue } from './rooms';
import type { EditResult } from './edit';

/** Largest .glb accepted (raw bytes). The plan is stored whole and capped at 8 MB on the server, so a model has to leave room for the rest. */
export const MAX_MODEL_BYTES = 4 * 1024 * 1024;
export const MODEL_DATA_PREFIX = 'data:model/gltf-binary;base64,';
/** Most characters a model's data URL may have: base64 is 4/3 of the bytes. */
export const MAX_MODEL_CHARS = MODEL_DATA_PREFIX.length + Math.ceil((MAX_MODEL_BYTES * 4) / 3) + 4;
export const MIN_PROP_SCALE = 0.001;
export const MAX_PROP_SCALE = 1000;
const LIMIT = 100_000;

export type PropPatch = Partial<Pick<Prop, 'position' | 'rotationY' | 'scale' | 'reference' | 'collides' | 'name'>>;
export type AddPropResult = { ok: true; warnings: Issue[]; modelId: Id; propId: Id } | { ok: false; issues: Issue[] };

const fail = (message: string, params?: Issue['params'], code: Issue['code'] = 'model.invalid'): { ok: false; issues: Issue[] } => ({ ok: false, issues: [{ code, severity: 'error', message, params }] });
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function checkPlacement(position: readonly number[], rotationY: number, scale: number): string | null {
  if (position.length !== 3 || !position.every((v) => finite(v) && Math.abs(v) <= LIMIT)) return 'The position must be three finite numbers in metres.';
  if (!finite(rotationY)) return 'The rotation must be a number.';
  if (!(finite(scale) && scale >= MIN_PROP_SCALE && scale <= MAX_PROP_SCALE)) return `The scale must be between ${MIN_PROP_SCALE} and ${MAX_PROP_SCALE}.`;
  return null;
}

function checkAsset(a: Pick<ModelAsset, 'name' | 'data' | 'bytes' | 'size'>): string | null {
  if (!a.data.startsWith(MODEL_DATA_PREFIX)) return 'The model must be a .glb data URL.';
  if (a.data.length > MAX_MODEL_CHARS || a.bytes > MAX_MODEL_BYTES) return `The model is larger than ${MAX_MODEL_BYTES / 1024 / 1024} MB.`;
  if (!(a.size.length === 3 && a.size.every((v) => finite(v) && v >= 0 && v <= LIMIT)) || a.size.every((v) => v === 0)) return 'The model has no size.';
  return null;
}

/** Drops models that no prop uses any more (and the `models` map itself when it is empty). */
function collect(plan: Plan): void {
  if (!plan.models) return;
  const used = new Set(plan.levels.flatMap((l) => l.props.map((p) => p.asset)));
  for (const t of plan.fixtures?.types ?? []) if (t.model) used.add(t.model);
  for (const id of Object.keys(plan.models)) if (!used.has(id)) delete plan.models[id];
  if (Object.keys(plan.models).length === 0) delete plan.models;
}

/** Places one more copy of a model that is already in the plan. */
export function addProp(plan: Plan, levelId: Id, modelId: Id, opts: { position?: [number, number, number]; rotationY?: number; scale?: number; reference?: boolean; name?: string } = {}): AddPropResult {
  const level = findLevel(plan, levelId);
  if (!level) return fail(`No level ${levelId}.`, { level: levelId }, 'level.notFound');
  if (!plan.models?.[modelId]) return fail(`No model ${modelId}.`, { model: modelId });
  const position = opts.position ?? [0, 0, 0], rotationY = opts.rotationY ?? 0, scale = opts.scale ?? 1;
  const bad = checkPlacement(position, rotationY, scale);
  if (bad) return fail(bad);
  const id = nextId('p', plan.levels.flatMap((l) => l.props.map((p) => p.id)));
  const prop: Prop = { id, asset: modelId, position: [...position], rotationY, scale, collides: false };
  if (opts.reference) prop.reference = true;
  if (opts.name) prop.name = opts.name;
  level.props.push(prop);
  return { ok: true, warnings: [], modelId, propId: id };
}

/** Adds a .glb to the plan (or reuses the identical one already there) and places it in a level. */
export function addModelProp(plan: Plan, levelId: Id, asset: Pick<ModelAsset, 'name' | 'data' | 'bytes' | 'size'>, opts: Parameters<typeof addProp>[3] = {}): AddPropResult {
  if (!findLevel(plan, levelId)) return fail(`No level ${levelId}.`, { level: levelId }, 'level.notFound');
  const bad = checkAsset(asset);
  if (bad) return fail(bad);
  const placement = checkPlacement(opts.position ?? [0, 0, 0], opts.rotationY ?? 0, opts.scale ?? 1);
  if (placement) return fail(placement);
  const existing = Object.values(plan.models ?? {}).find((m) => m.data === asset.data);
  let modelId = existing?.id;
  if (!modelId) {
    modelId = nextId('g', Object.keys(plan.models ?? {}));
    (plan.models ??= {})[modelId] = { id: modelId, name: asset.name, data: asset.data, bytes: asset.bytes, size: [...asset.size] };
  }
  return addProp(plan, levelId, modelId, { name: asset.name, ...opts });
}

function find(plan: Plan, propId: Id): { level: Level; prop: Prop } | null {
  for (const level of plan.levels) { const prop = level.props.find((p) => p.id === propId); if (prop) return { level, prop }; }
  return null;
}

export function updateProp(plan: Plan, propId: Id, patch: PropPatch): EditResult {
  const found = find(plan, propId);
  if (!found) return fail(`No prop ${propId}.`, { prop: propId }, 'prop.notFound');
  const next = { ...found.prop, ...patch };
  const bad = checkPlacement(next.position, next.rotationY, next.scale);
  if (bad) return fail(bad);
  Object.assign(found.prop, patch);
  if (!found.prop.reference) delete found.prop.reference;
  if (!found.prop.name) delete found.prop.name;
  return { ok: true, warnings: [] };
}

export function removeProp(plan: Plan, propId: Id): EditResult {
  const found = find(plan, propId);
  if (!found) return fail(`No prop ${propId}.`, { prop: propId }, 'prop.notFound');
  found.level.props = found.level.props.filter((p) => p.id !== propId);
  collect(plan);
  return { ok: true, warnings: [] };
}

/**
 * The ground outline of a prop as a rectangle (counter-clockwise) in plan metres: the model's bounding box at the prop's
 * scale, turned by `rotationY` the same way three.js turns an object. Null when the prop's model is missing.
 */
export function propFootprint(plan: Plan, prop: Prop): Vec2[] | null {
  const model = plan.models?.[prop.asset];
  if (!model) return null;
  const hx = (model.size[0] * prop.scale) / 2, hz = (model.size[2] * prop.scale) / 2;
  const c = Math.cos(prop.rotationY), s = Math.sin(prop.rotationY);
  return ([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]] as const).map(([x, z]): Vec2 => [prop.position[0] + x * c + z * s, prop.position[2] - x * s + z * c]);
}

/** Gives a fixture type its own 3D body (stored once in `plan.models`), or removes it with `null`. Returns an error text or null. */
export function setFixtureModel(plan: Plan, type: number, asset: Omit<ModelAsset, 'id'> | null): string | null {
  const t = plan.fixtures?.types[type];
  if (!t) return 'No such fixture type.';
  if (!asset) delete t.model;
  else {
    const bad = checkAsset(asset);
    if (bad) return bad;
    let id = Object.values(plan.models ?? {}).find((m) => m.data === asset.data)?.id;
    if (!id) {
      id = nextId('g', Object.keys(plan.models ?? {}));
      (plan.models ??= {})[id] = { id, name: asset.name, data: asset.data, bytes: asset.bytes, size: [...asset.size] };
    }
    t.model = id;
  }
  collect(plan);
  return null;
}

/** Points a fixture type at a model already in the plan (shared with props and other types), or removes its body with null. */
export function useFixtureModel(plan: Plan, type: number, modelId: Id | null): string | null {
  const t = plan.fixtures?.types[type];
  if (!t) return 'No such fixture type.';
  if (modelId === null) delete t.model;
  else if (!plan.models?.[modelId]) return 'That model is not in the project.';
  else t.model = modelId;
  collect(plan);
  return null;
}

export function renameModel(plan: Plan, id: Id, name: string): void {
  const m = plan.models?.[id];
  if (m && name.trim()) m.name = name.trim();
}

/** Removes a model, every copy of it, and its use as a fixture body. */
export function removeModel(plan: Plan, id: Id): void {
  for (const level of plan.levels) level.props = level.props.filter((p) => p.asset !== id);
  for (const t of plan.fixtures?.types ?? []) if (t.model === id) delete t.model;
  collect(plan);
}
