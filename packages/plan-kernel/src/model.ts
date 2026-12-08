/**
 * Holoforge Environment model (schema "holoforge.environment/1").
 *
 * Rules that every other file relies on:
 *  - Units are metres. Plan axes are X and Z; Y is up (so a plan point is [x, z]).
 *  - A room's ring is the CLEAR INNER area, counter-clockwise, listed as vertex ids.
 *  - Vertices live once in `plan.vertices`; rooms only refer to them by id.
 *  - This file has no logic: only shapes and constants, so it is safe to read first.
 */

/** A 2D plan point [x, z] in metres. */
export type Vec2 = readonly [number, number];
export type Id = string;

/** A name in each supported language. Missing languages fall back to the other one in the UI. */
export interface LName { ar?: string; en?: string }

export const SCHEMA_ID = 'holoforge.environment/1' as const;

/** Vertices closer than this (metres) are the same vertex (INV3). */
export const MERGE_TOLERANCE = 0.01;
/** Typed or dragged values are rounded to this step (1 mm). */
export const INPUT_STEP = 0.001;
/** Two rooms overlapping by less than this area (m², = 1 cm²) are treated as touching. */
export const OVERLAP_EPSILON = 0.0001;

/**
 * Placement of a room against another one. `side` is where this room sits relative to `room`
 * (top = smaller z). `align` and `offset` slide it along the shared side. `gap` is the distance between the
 * two rooms' clear areas: 'wall' means exactly one wall thickness (it follows the plan's wall thickness), a number is a fixed gap in metres.
 */
export interface Attach { room: Id; side: 'left' | 'right' | 'top' | 'bottom'; align: 'start' | 'center' | 'end'; offset: number; gap: number | 'wall' }

/**
 * A surface finish: a colour (a tint when there is a texture), an optional texture and how big one tile is.
 * `texture` is the name of a built-in pattern ('wood', 'tiles', ...), 'image' (then `image` holds a small picture as a data URL) or 'none' (plain colour).
 */
export interface SurfaceMaterial { id: Id; name: LName; color: string; texture: string; image?: string; size: number; roughness: number }
export type Surface = 'floor' | 'ceiling' | 'wall';

export interface Room {
  id: Id;
  name: LName;
  /** Vertex ids, counter-clockwise, no repeated closing vertex. */
  ring: Id[];
  /** Clear height in metres (floor to ceiling). */
  height: number;
  /** Placement constraint (used from milestone E2); null = free-standing. */
  attach: Attach | null;
  /** Finishes by surface: material ids from `plan.materials`. Missing = the default look. `wall` is the room's inner wall faces. */
  finish?: Partial<Record<Surface, Id>>;
}

/**
 * A door or window cut into the wall along one edge of a room.
 * `edge` is the room's own edge (two vertex ids, in ring order); `offset` is the distance from the first corner
 * to the near side of the opening, so the opening spans offset .. offset + width along the edge.
 * It cuts through the wall from the room's edge outward. `sill` is the height of the bottom above the floor.
 * Every number is editable. `hinge`, `swing`, `leafThickness` and `locked` apply to doors.
 */
export interface Opening {
  id: Id; type: 'door' | 'window'; room: Id;
  edge: [Id, Id]; offset: number; width: number; height: number; sill: number;
  leafThickness: number; hinge: 'start' | 'end'; swing: 'in' | 'out'; locked: boolean;
}

/**
 * A stair between two levels. `from` is the LOWER level (the stair is stored there and its first step stands on that floor),
 * `to` is the level directly above. `start` is the middle of the first riser, `direction` the angle (radians, plan x toward plan z)
 * the first flight climbs toward. L and U stairs turn at a landing toward `turn` (default left, as seen walking up).
 */
export interface Stair {
  id: Id; type: 'straight' | 'L' | 'U';
  start: Vec2; direction: number; width: number; from: Id; to: Id;
  turn?: 'left' | 'right';
}

/**
 * An imported GLB model, stored once in `plan.models` and placed any number of times as props.
 * `data` is the whole .glb as a data URL; `size` is its bounding box (x, y, z) in metres at scale 1.
 */
export interface ModelAsset { id: Id; name: string; data: string; bytes: number; size: [number, number, number] }

/**
 * An imported GLB model placed in a level. `asset` is a key of `plan.models`. `position` is [x, elevation above the level floor, z]
 * of the middle of the model's footprint; the model is first moved so its lowest point is at y = 0 and its middle is at x = z = 0.
 * `reference` marks a reference shell (a building shown ghosted behind the plan): it is not exported.
 */
export interface Prop {
  id: Id; asset: string; position: [number, number, number]; rotationY: number; scale: number; collides: boolean;
  name?: string; reference?: boolean;
}

export interface Level {
  id: Id;
  name: LName;
  /** Floor-to-floor height in metres. */
  height: number;
  /** Floor slab thickness in metres. */
  slab: number;
  rooms: Room[];
  openings: Opening[];
  stairs: Stair[];
  props: Prop[];
}

export interface Plan {
  schema: typeof SCHEMA_ID;
  units: 'm';
  /** Thickness of the walls drawn between and around rooms. */
  wallThickness: number;
  vertices: Record<Id, Vec2>;
  levels: Level[];
  /** Finishes used by rooms (and the outside of the walls). */
  materials?: Record<Id, SurfaceMaterial>;
  /** Material of the outside faces of the walls. */
  exteriorWall?: Id;
  /** Walking settings; any missing value uses the default in walk.ts. All editable. */
  player?: Partial<import('./walk').PlayerConfig>;
  /** Sky, sun and time of day (environment.ts). Missing = the defaults. */
  environment?: Partial<import('./environment').Environment>;
  /** Where walking starts: a room (and optionally an exact spot and direction). Missing = the first room of the first level. */
  start?: WalkStart;
  /** Light fixtures as rows of numbers, grouped by type (fixtures.ts). */
  fixtures?: import('./fixtures').FixtureTable;
  /** Photometric (IES) profiles used by fixture types, by id. */
  ies?: Record<Id, import('./ies').IesProfile>;
  /** Imported GLB models used by props (models.ts). */
  models?: Record<Id, ModelAsset>;
}

export interface WalkStart { level: Id; room: Id; at?: Vec2; yaw?: number }
