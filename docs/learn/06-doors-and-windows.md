# Learn 06: Doors and windows

## Data (`model.ts`, `openings.ts`)
An `Opening` belongs to one room edge: `room`, `edge: [vertexId, vertexId]`, `offset` (distance from the edge's first corner to the near side), `width`, `height`, `sill`, plus for doors `leafThickness`, `hinge` (first/second corner), `swing` (in/out) and `locked`. Defaults: door 0.9 x 2.1 m, window 1.2 x 1.2 m with a 0.9 m sill. **Every value is editable.**
- `addOpening(plan, roomId, edgeIndex, input)`: centred on the edge unless `offset` is given.
- `updateOpening(plan, id, patch)` / `removeOpening`.
- **INV4** (`validateOpening`): at least 20 cm wide and high; fits inside the edge; leaves at least 5 cm of wall above; no overlap with another opening on the same edge (5 cm apart at least). A refused edit changes nothing and says why.
- Openings follow room edits: moving or copying corners keeps the edge ids correct; resizing or moving a corner so an opening would no longer fit is refused; deleting a room deletes its openings; dividing a room removes its openings (with a warning; carrying them over is a later improvement).

## Meshes (`mesh.ts`)
- **Where the hole goes:** every wall face that lies in the opening's plane and overlaps its span is cut (`faceHit`, `Builder.sides` with cuts). That covers both faces of a shared wall and the outside face of an outer wall.
- **How deep:** `openingDepths` takes the nearest wall face behind the room's own face (a neighbour's edge when rooms are one wall apart, otherwise the outside face), so the tunnel is exactly as deep as the wall there.
- **Tunnel:** two jambs, the head (underside) and, for raised openings, the sill top.
- **Parts:** the door leaf (a box in the middle of the wall), window frame bars and a thin glass pane, as separate meshes (`door`, `frame`, `glass`) so they get their own materials. All are exported to GLB.
- Tests check areas by hand: a 0.9 x 2.1 door in a 0.2 m wall removes 2 x 1.89 m² of face and adds 1.02 m² of tunnel.

## Web
- Plan: the opening is drawn as a cut through the wall band, with the door swing arc and leaf, or three glass lines for a window. Click it to select; Delete removes it.
- **Door (D) / Window (W) tools:** move along a wall, a ghost shows the opening centred on the cursor (snapped to 5 cm), click to place. Width, height and sill in the card apply to the next one.
- **Inspector:** type, width, height, sill, distance from corner, door thickness, hinge, swing, locked. Out-of-range values show the reason next to the field.
- 3D: holes, leaves, frames and glass appear and update live.

## For walk mode (next)
The collision data is already there: each opening is a gap in the wall between `sill` and `sill + height`; a door leaf is solid unless opened (and cannot be opened when `locked`).
