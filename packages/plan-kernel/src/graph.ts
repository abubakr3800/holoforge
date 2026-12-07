/**
 * The shared vertex pool. Rooms refer to vertices by id, and vertices closer than 1 cm are merged,
 * so the corner shared by two neighbouring rooms is stored once (INV3).
 *
 * Finding "is there already a vertex within 1 cm?" must not scan every vertex, or a big building
 * becomes slow. VertexIndex is a spatial hash: the plane is cut into 1 cm cells, each cell lists
 * the vertices inside it, and a lookup only checks the 3x3 cells around the point. That is O(1)
 * on average no matter how many vertices exist.
 */
import { MERGE_TOLERANCE, type Id, type Plan, type Vec2 } from './model';
import { snapMm } from './geometry/units';
import { nextId } from './plan';

interface Entry { id: Id; x: number; z: number }

export class VertexIndex {
  private cells = new Map<string, Entry[]>();
  private seq = 0;

  /** Builds the index from the plan's current vertices (O(V), done once per editing session). */
  constructor(vertices: Readonly<Record<Id, Vec2>> = {}) {
    for (const [id, [x, z]] of Object.entries(vertices)) this.insert(id, x, z);
    this.seq = Number(nextId('v', Object.keys(vertices)).slice(1)) - 1;
  }

  private static key(ix: number, iz: number): string { return `${ix},${iz}`; }
  private static cell(v: number): number { return Math.floor(v / MERGE_TOLERANCE); }

  private insert(id: Id, x: number, z: number): void {
    const k = VertexIndex.key(VertexIndex.cell(x), VertexIndex.cell(z));
    const list = this.cells.get(k);
    if (list) list.push({ id, x, z }); else this.cells.set(k, [{ id, x, z }]);
  }

  /** Id of the nearest vertex within the merge tolerance of (x, z), or undefined. Does not change anything. */
  find(x: number, z: number): Id | undefined {
    const cx = VertexIndex.cell(x), cz = VertexIndex.cell(z);
    let best: Id | undefined, bestD = MERGE_TOLERANCE * MERGE_TOLERANCE;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const e of this.cells.get(VertexIndex.key(cx + dx, cz + dz)) ?? []) {
        const d = (e.x - x) ** 2 + (e.z - z) ** 2;
        if (d <= bestD) { bestD = d; best = e.id; }
      }
    }
    return best;
  }

  /** Registers a brand-new vertex and returns its id. Call only through addVertex. */
  create(x: number, z: number): Id {
    const id = `v${++this.seq}`;
    this.insert(id, x, z);
    return id;
  }
}

/**
 * Returns the id of the vertex at (x, z): an existing one within 1 cm, or a new one.
 * The point is rounded to the millimetre first so typed values stay clean.
 */
export function addVertex(plan: Plan, index: VertexIndex, x: number, z: number): Id {
  const sx = snapMm(x), sz = snapMm(z);
  const existing = index.find(sx, sz);
  if (existing) return existing;
  const id = index.create(sx, sz);
  plan.vertices[id] = [sx, sz];
  return id;
}

/** Order-independent key for the edge between two vertices: the same for (a, b) and (b, a). */
export function edgeKey(a: Id, b: Id): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}
