/** Holoforge project document v2 (see schema/project.v2.schema.json). */
export const SCHEMA_ID = 'holoforge.project/2' as const;
export const LATEST_VERSION = 2;

/** Column order of fixtures.rows for the lighting module. A row is one fixture: nothing else is created per fixture. */
export const FX_COLS = ['t', 'x', 'y', 'z', 'tx', 'ty', 'tz', 'rgb', 'i', 'a', 'p', 'on', 'g'] as const;

export interface FixtureTypeDef { id: string; name?: string; photometry?: Record<string, unknown> }
export interface MaterialDef {
  id: string; source: 'builtin' | 'upload' | 'ambientcg'; key?: string; externalId?: string;
  baseColor?: string; roughness?: number; metalness?: number; emissive?: string; emissiveIntensity?: number;
  opacity?: number; normalScale?: number; uvTileMeters?: number; maps?: Record<string, string>;
}
export interface ProjectV2 {
  schema: typeof SCHEMA_ID;
  module: string;
  units: 'm';
  upAxis?: 'Y';
  intensityUnit?: 'legacy-r128' | 'candela';
  environment: { id: string; sky?: string; exposure?: number };
  fixtureTypes: FixtureTypeDef[];
  fixtures: { cols: string[]; rows: number[][] };
  groups?: { id: number; name: string }[];
  materials: MaterialDef[];
  assignments?: Record<string, string>;
  led?: Record<string, unknown>;
  data?: Record<string, unknown>;
}

export class MigrationError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = 'MigrationError'; }
}
