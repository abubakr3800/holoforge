# Learn 04: The 3D view and GLB export

## Kernel: `packages/plan-kernel/src/mesh.ts`
`buildLevelMeshes(plan, level)` returns four meshes (floor, wall, ceiling, slab) as plain arrays `{ positions, normals, indices }`. No three.js, so it can move into a worker later.
- Axes: plan (x, z) stays (x, z), Y is up. Floors at y = 0, slab below, ceilings at each room's clear height, walls up to level height minus slab.
- **Floors and ceilings:** each room's polygon, triangulated with `earcut` (handles concave rooms).
- **Walls:** the wall band from `wallRegion` (outer ring plus one hole per room). Top cap = earcut with holes. Side faces: for every edge of every ring a vertical quad. Rule: solid material is on the LEFT of an outer ring and of a hole, so every side face points to the RIGHT of the walking direction.
- **Slab:** underside of the building footprint plus its outer edge.
- **Winding:** `Builder.tri` gives every triangle a flat normal and flips the corner order if the triangle would face away from it. Tests check that every triangle faces its normal and that areas match hand calculations (wall area = top cap + inner faces + outer faces).

## Web
- `views/view3d/sceneBuilder.ts`: mesh data to three.js meshes (standard materials named floor/wall/ceiling/slab). Used by the viewer and the exporter, so the export is exactly what you see.
- `views/view3d/view3d.ts`: perspective camera with orbit controls (never below the floor), hemisphere + directional light, floor grid, red highlight for the selected room, Fit and Top view buttons, Ceilings toggle (off by default so you can see inside). Renders on demand.
- `export/glb.ts`: same groups with a neutral palette, written as binary glTF with three's `GLTFExporter`. Metres, Y up. FBX and Unity come with the server export worker.
- `app.ts`: the top-bar tabs Plan / 3D swap the canvas; tools are disabled in 3D.

## Honest limits
Meshes are rebuilt whole in the main thread on every edit (fine for tens of rooms). Dirty-room rebuilds in a worker, merged draw calls and culling come with the optimisation work in section 9 of the plan. No doors, windows or stairs yet, so walls are solid all around.

## Try it
Load the sample plan, open the 3D tab, drag to orbit, tick Ceilings, click Top view, select a room in the left list (red floor), change its height or the wall thickness and watch it update, then Export > GLB and open the file in any glTF viewer.
