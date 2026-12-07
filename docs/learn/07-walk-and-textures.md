# Learn 07: Walk mode and textures

## Walk physics (`packages/plan-kernel/src/walk.ts`)
Pure maths, no three.js and no clock.
- **Body:** a vertical capsule; from above a circle (`radius` 0.28 m) with a `height` (1.75 m) and `eye` (1.65 m). Speeds: walk 1.6, run 3.2 m/s; jump take-off 4.0 m/s (apex v²/2g = 0.82 m); gravity 9.81. **All editable** in the Environment panel ("Walking"), stored in `plan.player`.
- **Walls are solid rectangles:** `wallPieces()` (mesh.ts) gives every wall face as a segment plus a height range, with doors and windows cut out. It uses the same `facePieces()` as the 3D meshes, so what you see is what you bump into. A face blocks only while the body overlaps its height range: a low sill (0.4 m) can be vaulted with a running jump; a 0.9 m sill cannot (the jump is 0.82 m); the wall above a door blocks a jump through it.
- **Glass is solid.** **Doors are solid leaves** that swing about the hinge: closed they block, open they leave the doorway free, half open they are a diagonal wall (and push the player). `locked` doors cannot be opened.
- **No tunnelling:** `stepPlayer` splits time into 1/240 s steps, and a circle is pushed out of every segment it overlaps. Tested at 15, 30, 60, 72, 90 and 144 fps.
- **Sliding:** the velocity pointing into a wall is removed, so the player slides along it.
- **Jump:** exact constant-acceleration step (`y += v*h - g*h²/2`), so the apex does not depend on the frame rate (tested within 1 cm at 30, 60, 144 fps). No double jump. The head stops at a low ceiling.
- **Directions:** yaw 0 looks along +z; turning right lowers yaw; the right-hand side is (-cos yaw, sin yaw).
- Not yet: standing on sills, props or stairs, and step-up onto low edges (they arrive with stairs and props).

## Walk view (`apps/web/src/views/walk/walkView.ts`)
Click to capture the mouse; W A S D or arrows move, Shift runs, Space jumps, E opens or closes the nearest door (the prompt appears near a door), Esc releases the mouse. Frame time is capped at 100 ms. Doors are separate meshes pivoting on their hinge, driven by the same angle the collision uses. "Back to start" respawns in the first room.

## Textures
- **Data:** `plan.materials` (id, colour, texture, pattern size, roughness) and `room.finish = { floor, ceiling, wall }` plus `plan.exteriorWall`. A material can be shared by many rooms. `setFinish` edits the material the room already has (and shares it with the rooms you give) or creates one; `null` removes it; unused materials are removed. Bad values (colour, size 5 cm to 20 m, roughness 0..1, picture too big) are refused with a reason.
- **Meshes:** every vertex has UVs in metres (floors x, z; walls along the wall and up), so the pattern size sets the scale. Surfaces with a finish get their own mesh named `floor@m1`, `wall@m2`, `ceiling@m3`. A room's inner wall faces follow that room's `wall` finish; the outside follows `exteriorWall`. Total area is unchanged (tested).
- **Patterns:** wood, tiles, concrete, brick, plaster, carpet and marble are drawn on a canvas as light greys (no downloads), tinted by the material colour. "My picture" shrinks your image to 512 px and stores it in the plan as a small JPEG; the GLB export includes the pictures.
- **UI:** select a room: Finishes (floor, ceiling, walls) with pattern, colour, pattern size, roughness and "Apply to all rooms". Environment panel: outside of the walls. The plan view shows the floor colour.
