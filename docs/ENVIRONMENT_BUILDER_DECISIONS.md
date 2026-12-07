# Environment Builder: decisions and plan amendments (7 Nov 2026)

These change or extend "Holoforge Environment Builder: Technical Plan". Where they differ, this file wins.

## Decisions from the owner
| # | Decision | Effect on the plan |
|---|---|---|
| D1 | **Every dimension must be settable and editable**, wall thickness included | See "Editable dimensions" below. Typed values accept m, cm or mm. |
| D2 | Straight walls and flat slabs for version 1, **but the plan must allow other shapes later** | See "Room for other shapes" below. |
| D3 | **Walls and doors are physical, solid and real; walking must feel like a real simulation, including jumping** | Amends section 8 (below). |
| D4 | **Exporting must not be dropped** | New milestone E8b (below). |
| D5 | Defaults accepted: 0.2 m walls, typed sizes = clear inner size, GLB only for import at first, VR walking later | none |

## Editable dimensions (D1)
| Value | Where it is edited | Step |
|---|---|---|
| Default wall thickness, floor-to-floor height, slab, room height, names | Inspector (done) | 2 |
| Room width, depth, every corner coordinate | size field, coordinates table, drag | 3-4 |
| Thickness of one wall (per edge override) | Inspector with an edge selected. Stored as `wallOverrides: { "<edgeKey>": metres }` | 5 |
| Gap between attached rooms | Attach constraint field. When wall thickness changes, attached rooms move so the gap stays equal to it | 4 |
| Door and window width, height, sill, thickness, swing | Inspector | 7 |
| Stair width, step count, riser, tread, landing | Inspector (derived values shown, overrides allowed) | 6 |
| Prop position, rotation, scale | Inspector and numeric fields | 7 |
| Fixture height, mount mode, distance | Inspector | 8 |

## Room for other shapes (D2)
Reserved now, built later, so no data migration is needed:
- A ring entry may become `{ v: "v3", bulge: 0.4 }` (arc to the next vertex, as in DXF). Plain ids stay valid, so version 1 files load unchanged.
- Kernel functions work on polylines. Curved edges are flattened within a tolerance (1 mm) before clipping, while the exact arc is kept in the data.
- Slabs and roofs get an optional `profile` (flat now; sloped or stepped later).
- `schema` stays `holoforge.environment/1` until a real change; adding optional fields is not a breaking change.

## Physical walls, doors and real walking (D3; replaces 8.1 and 8.2)
- **Character controller, no physics engine for the building.** A capsule (radius 0.28 m, eye height 1.65 m, both editable) with gravity 9.81 m/s², a jump (default take-off speed 4.0 m/s, so about 0.82 m high), step-up 0.35 m, run and walk speeds. Fixed time step (1/120 s, several per frame) so a fast player never passes through a wall.
- **Walls are solid volumes.** Collision segments carry a vertical range (`yMin`, `yMax`). Full-height walls cannot be crossed or jumped. A window sill (0.9 m) can be jumped onto or over only where the opening is not glazed. Ceilings and slabs stop the head, except at stair holes.
- **Doors are physical.** A closed door is a solid collider. E opens or closes it; an open leaf stays solid as its swept rectangle. Doors can be set to locked or passable per door. Optional later: push doors by walking into them (Rapier, only for dynamic props and doors).
- **Why not a full physics engine:** the building is static, so exact segment tests are cheaper and cannot tunnel. An engine is added only for dynamic props, and only if needed.
- **Tests (E7):** a scripted player cannot pass through any wall, closed door or ceiling at 60 and 72 fps; jump apex matches v²/2g within 1 cm; standing on a sill, a stair or a prop is stable.

## Export (D4)
New milestone **E8b Export**, delivered with E8 (the existing export plan in `docs/EXPORT_WORKER.md` and the main plan):
| Format | How | Notes |
|---|---|---|
| Environment JSON | Browser, now (Top bar, Export) plus Import | Round-trips the plan exactly |
| GLB | Browser (three.js `GLTFExporter`) from the E3 meshes, or the server bake | Metres, Y up, rooms/walls/floors/doors/props with materials |
| FBX | Server export worker (glTF-Transform / Blender) | For 3D editors |
| Unity package | Server export worker | Handedness and scale handled in the worker |
Fixtures export as instanced points or meshes, as in the project export.

## Resolved: shared walls (raised in Step 1)
Rooms never share vertices across a wall. Two rooms that sit side by side keep a gap of exactly one wall thickness, and the wall fills that gap. Attach stores `gap: 'wall'` (follows the plan's wall thickness) or a fixed number. Corners may still merge where two rooms only touch at a corner, and moving a room copies shared corners first, so nothing is dragged along by accident.
