import { FX_COLS, LATEST_VERSION, MigrationError, SCHEMA_ID, type MaterialDef, type ProjectV2 } from './types';

/** Stable order: a fixture row's type index is its position here. Mirrors SceneMigrator::V1_TYPES (PHP). */
export const V1_TYPES: Record<string, string> = {
  grazer: 'Grazer', washer: 'Washer', uplight: 'Uplight', downlight: 'Downlight', updown: 'Up/Down', flood: 'Flood',
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function detectVersion(doc: unknown): number {
  if (!isObj(doc)) throw new MigrationError('unrecognized_document', 'Not a Holoforge/Aura project file');
  if (typeof doc.schema === 'string') {
    const m = /^holoforge\.project\/(\d+)$/.exec(doc.schema);
    if (!m) throw new MigrationError('unknown_schema', `Unknown schema id '${doc.schema}'`);
    return Number(m[1]);
  }
  if (Array.isArray(doc.fx)) return 1;
  throw new MigrationError('unrecognized_document', 'Not a Holoforge/Aura project file');
}

export function migrateToLatest(doc: unknown): ProjectV2 {
  const v = detectVersion(doc);
  if (v > LATEST_VERSION) throw new MigrationError('schema_too_new', `Schema v${v} is newer than this client (v${LATEST_VERSION})`);
  return (v === 1 ? v1ToV2(doc as Obj) : doc) as ProjectV2;
}

function num(f: Obj, key: string, n: number): number {
  const v = f[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new MigrationError('bad_fixture_field', `Fixture #${n} field '${key}' must be a number`);
  return v;
}

function rgb(c: unknown, n: number): number {
  if (typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 0xffffff) return c;
  if (typeof c === 'string') {
    let m = /^#([0-9a-fA-F]{6})$/.exec(c);
    if (m) return parseInt(m[1], 16);
    m = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(c);
    if (m) return parseInt(m[1] + m[1] + m[2] + m[2] + m[3] + m[3], 16);
  }
  throw new MigrationError('bad_fixture_field', `Fixture #${n} has an invalid colour`);
}

/** v1 = original Aura lab export {sky, ex, led, mat:{key:{c,r,m,e,ei}}, fx:[{k,x,y,z,tx,ty,tz,i,a,p,col,on}]}. */
function v1ToV2(d: Obj): ProjectV2 {
  const keys = Object.keys(V1_TYPES);
  const rows = (d.fx as unknown[]).map((raw, n) => {
    const f = isObj(raw) ? raw : {};
    const idx = typeof f.k === 'string' ? keys.indexOf(f.k) : -1;
    if (idx < 0) throw new MigrationError('unknown_fixture_type', `Fixture #${n} has unknown type '${String(f.k)}'`);
    return [
      idx, num(f, 'x', n), num(f, 'y', n), num(f, 'z', n), num(f, 'tx', n), num(f, 'ty', n), num(f, 'tz', n),
      rgb(f.col, n), num(f, 'i', n), num(f, 'a', n), num(f, 'p', n), f.on ? 1 : 0, 0,
    ];
  });

  const materials: MaterialDef[] = Object.entries(isObj(d.mat) ? d.mat : {}).map(([key, raw]) => {
    const m = isObj(raw) ? raw : {};
    return {
      id: `m_${key}`, source: 'builtin', key,
      baseColor: (m.c as string) ?? '#ffffff', roughness: (m.r as number) ?? 0.5, metalness: (m.m as number) ?? 0,
      emissive: (m.e as string) ?? '#000000', emissiveIntensity: (m.ei as number) ?? 0,
    };
  });

  return {
    schema: SCHEMA_ID,
    module: 'lighting',
    units: 'm',
    upAxis: 'Y',
    intensityUnit: 'legacy-r128',
    environment: { id: 'env_aura_mall', sky: (d.sky as string) ?? 'dusk', exposure: (d.ex as number) ?? 1 },
    fixtureTypes: keys.map((id) => ({ id, name: V1_TYPES[id] })),
    fixtures: { cols: [...FX_COLS], rows },
    groups: [],
    materials,
    assignments: {},
    led: isObj(d.led) ? { ...d.led } : {},
  };
}
