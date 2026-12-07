# Learn 01 — Plan kernel core

Package: `packages/plan-kernel`. Pure TypeScript: no three.js, no browser. A test (`test/purity.test.ts`) fails if anyone imports them.
Read the files in this order. Each function below says **what**, **why it is fast/safe**, and **how**.

## model.ts — the shapes (no logic)
- Units are metres; a plan point is `[x, z]`; Y is up. A room's `ring` is a list of **vertex ids**, counter-clockwise, describing the clear inner area, so a 6 x 4 room is really 6 x 4.
- Constants: `MERGE_TOLERANCE` 1 cm, `INPUT_STEP` 1 mm, `OVERLAP_EPSILON` 1 cm². Rooms that only touch are not "overlapping".

## geometry/polygon.ts
| Function | What | How / why |
|---|---|---|
| `cross(a,b,c)` | Which side of line a→b point c is on | `(b-a) x (c-a)`. > 0 left, < 0 right, 0 on the line. Every other test is built from it. |
| `signedArea(ring)` | Area, sign = direction | Shoelace: `½ Σ (xᵢ·zᵢ₊₁ − xᵢ₊₁·zᵢ)`. We subtract the first point first, so a room 1 000 km from the origin keeps full precision. O(n). |
| `ensureCCW(ring)` | Make counter-clockwise | Reverse if the area is negative. Returns a copy, never edits the input. |
| `segmentsIntersect` | Do two segments meet | Four `cross` signs; opposite signs on both = proper crossing, plus on-segment checks for touching. |
| `isSimple(ring)` | No self-crossing, no touching | Compares every edge pair, O(n²) (n ≈ 4–12 corners, so microseconds). Neighbouring edges may only share their common corner; a fold-back (A→B→A) is rejected with a dot-product test. |
| `pointInPolygon(p,ring)` | Inside? | Ray casting: shoot a ray in +x, count edge crossings, odd = inside. Boundary counts as inside. |
| `bbox`, `bboxesOverlap` | Bounding boxes | Cheap reject: two rooms whose boxes do not meet cannot overlap, so the costly clipper call is skipped. |
| `centroid(ring)` | Area-weighted centre | Standard centroid formula; falls back to the corner average for a flat ring. |

## geometry/clip.ts
`intersectionArea(a,b)` runs Clipper2 on **integer millimetres** (metres x 1000, rounded), so there is no floating-point drift, then sums the signed areas of the pieces (outer +, holes −). Used only to measure room overlap.

## graph.ts — the shared vertex pool
- `VertexIndex`: a **spatial hash**. The plane is cut into 1 cm cells; each cell lists its vertices. `find(x,z)` checks only the 3 x 3 cells around the point, so cost does not grow with the number of vertices (test: 20 000 vertices insert in well under 1.5 s).
- `addVertex(plan,index,x,z)`: rounds to 1 mm, reuses a vertex within 1 cm, otherwise creates `v<n>`. This is INV3.
- `edgeKey(a,b)`: same key for (a,b) and (b,a). Later steps use it to find walls shared by two rooms.

## plan.ts
`createEmptyPlan` (ground level L0, 3.2 m, slab 0.2 m, wall 0.2 m), `findLevel`, `findRoomLevel`, `roomRing` (ids → points, `null` if corrupt), `nextId('r', ids)` (highest number + 1).

## rooms.ts — E1 core
- `roomFromSize(w,d,origin)` — rectangle ring.
- `roomFromCoords(points)` — rounds to 1 mm, drops a repeated closing point, makes it counter-clockwise.
- `validatePoints(points)` — INV1/2/3: ≥ 3 corners; no two corners within 1 cm (neighbours = `ring.zeroEdge`, others = `ring.duplicateVertex`); flat outline = `ring.zeroArea`; crossing = `ring.selfCrossing`. The flat check comes first because a bow-tie also has zero signed area.
- `overlapIssues` (internal) — INV5: bbox reject, then `intersectionArea`; returns **warnings** with the shared area.
- `createRoom(plan,index,levelId,input)` — clean → validate → height check → overlap warnings → **only then** add vertices and the room. A failed call writes nothing. It mutates `plan` in place, so inside immer's `produceWithPatches` the editor gets undo/redo patches for free (Step 3).
- `createRoomFromSize` — the "type 6, Tab, 4, Enter" flow.
- `validateRoom(plan,roomId)` — re-checks a stored room (also catches clockwise rings and missing vertices).

Issues carry a stable `code` (e.g. `ring.selfCrossing`); the UI translates codes into Arabic/English, `message` is English for logs.

## Run
```bash
cd packages/plan-kernel && npx vitest run && npx tsc --noEmit   # 45 tests
```
