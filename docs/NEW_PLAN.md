# Holoforge Environment Builder: review and new plan (8 Nov 2026)

Based on the original technical plan (requirements R1 to R16, milestones E0 to E9, optimisation table in section 9, decisions in section 13) compared with the code as it is after Step 8.

## 1. Where we are against the original requirements

| ID | Requirement | State | Notes |
|---|---|---|---|
| R1 | Create inside the tool, optimised and easy | **Partly** | Works; optimisation items of section 9 are mostly not done (see 3) |
| R2 | Start by typing dimensions | **Done** | Room by size (R) |
| R3 | Or type coordinates | **Partly** | Corner X/Z are editable; there is no "create a room from a typed list of coordinates" form |
| R4 | Or draw the 2D plan | **Done** | Draw (P) with typed lengths, Shift 45 degrees; no Tab-for-angle yet |
| R5 | Set the height | **Done** | per room, per level, slab |
| R6 | Name the room | **Done** | AR and EN names |
| R7 | Put each room in the right place | **Done** | drag + snap, nudge, attach with exact gap that follows wall thickness |
| R8 | Create stairs | **Not done** | Step 10 |
| R9 | New floor above | **Not done** | Step 10 |
| R10 | Divide a floor into rooms | **Done (straight cuts)** | angled cuts missing |
| R11 | Import GLB models inside rooms | **Not done** | GLB export exists; import of props is Step 15 |
| R12 | Fixtures and height control | **Not done** | Step 16 |
| R13 | Doors and windows | **Done (parametric)** | single door and plain window. Double, sliding, "opening only" and custom GLB leaf are missing |
| R14 | Walk, easy and optimised | **Partly** | physics, doors, jumping done; no stairs, no culling, no touch, minimap or gamepad |
| R15 | Best interface | **Partly** | command palette, right-click menus, box select, bottom typed-value field, underlay are missing |
| R16 | Understand every line | **Done so far** | a learn guide per step; benchmark folder still missing |

Added beyond the original plan: textures and finishes, walk-mode settings, projects landing page and local saving.

## 2. Milestones: done and missing

| Milestone | Done | Missing (moves to the new plan) |
|---|---|---|
| E0 kernel | model, polygon maths with property tests, vertex pool (grid hash), rooms, INV1 to INV5 | `sharedEdges`; INV6 (levels and stairs); benchmark folder with B1 to B5; ESLint rule (replaced by a test) |
| E1 2D editor | shell, grid/pan/zoom, immer undo/redo, tools, inspector, AR/EN/RTL, labels layer | **autosave to server**; R-tree snapping (linear scan now); snap to edge midpoint, perpendicular foot and extension guides; Tab-for-angle input; box select; underlay; command palette; right-click menu; bottom typed-value strip; "rooms from typed coordinates" form |
| E2 placement | attach, drag, nudge, divide | angled divide; (shared-vertex walls replaced by the one-wall-gap rule, recorded in decisions) |
| E3 3D | wall region, meshes with UVs, orbit view, area tests | **geometry worker with transferable buffers and dirty-room queue**; merge per room; rebuild benchmark B1/B2 |
| E4 levels, stairs | nothing | everything: Step 10 |
| E5 openings, GLB | cut, jambs, lintel, sill, leaf, frame, glass, tools | door kinds; custom leaf GLB; **GLB import job, library, ghost placement, instancing** |
| E6 fixtures | nothing | everything |
| E7 walk | physics, jumping, solid walls/windows/doors, locked doors, settings | `groundY` with stairs, step-up, collision grid index, portal culling, minimap, touch joystick, gamepad, prop colliders |
| E8 publish/bake | JSON and GLB export from the browser | **server bake job, manifest, streaming loader, FBX and Unity export** |
| E9 VR | nothing | everything |

## 3. Optimisation table (section 9): state
Done: 11 render on demand (partly: no adaptive pixel ratio), 14 patches (undo/redo; server autosave arrives in Step 9). Partly: 3 merge by material (done per material, not per room). Missing: 1 dirty-room rebuild, 2 worker, 4 portals, 5 instancing, 6 static matrices review, 7 KTX2 and shared material library, 8 baked light, 9 LOD, 10 bake on publish, 12 streaming, 13 R-tree and BVH. Benchmarks B1 to B5: none yet.

## 4. New plan, in your order

Each step ends with: tests passing, a learn guide (R16), a zip, and a short note of what is still missing.

### Phase A: the four you asked for
| Step | Content | Acceptance |
|---|---|---|
| **9. Server save and login** | Laravel endpoints for builder projects (list, create, open, save with revision check, rename, duplicate, delete, thumbnail, history and restore, workspaces list); login screen; server projects beside local ones; conflict handling; copy between server and browser; contract tests that run against the Laravel API and against a dev server | PHP tests and the contract suite pass on your machine; a project saved on one browser opens on another |
| **10. Levels and stairs** | add level above, level switcher and elevations, INV6, `stairParams` (Blondel rule, 20 heights tested), stair tool (straight, L, U), stair hole with headroom rule, stairs in 3D, plan symbols, walk with `groundY` and step-up, per-level meshes and export | stair numbers match plan section 5.4; walk from level 0 to level 1 |
| **11. DXF import** | DXF parser, underlay with scale from units or two-point calibration, layers on/off, wall-line to room detection with review, door/window symbol detection, image and PDF underlay with calibration, DXF export of the plan, helper script for DWG through your ODA converter | a clean test drawing becomes rooms in one click; a 5% messy one can be fixed by hand |
| **12. GLB reference shell** | import a building GLB as a visual shell, units check, slice at a chosen height shown in 2D, trace tools, optional automatic room detection from the slice, walk collision from the mesh (BVH) | trace a GLB building and walk through it |

### Phase B: the rest of the original plan
| Step | Content | From |
|---|---|---|
| 13 | **Performance foundation**: benchmark folder (B1 to B5), R-tree snapping, geometry worker with dirty-room queue, collision grid, adaptive pixel ratio | E1, E3, E7, section 9 |
| 14 | **Editor polish**: command palette (AR/EN), right-click menus, box select, bottom typed-value strip, full snapping priority, Tab-for-angle, rooms from typed coordinates, angled divide | E1, E2, section 6.3 |
| 15 | **GLB props**: import job and library (validate, optimise, units check, thumbnail), ghost placement, instancing, prop colliders, door kinds and custom leaf | E5 |
| 16 | **Fixtures and height control**: mount modes, heights, dimension lines, link to the lighting module | E6, R12 |
| 17 | **Walk completion**: portal culling, minimap, touch and gamepad | E7 |
| 18 | **Publish and bake, FBX and Unity export**: server job, manifest, streaming loader | E8 |
| 19 | **VR** | E9 |

## 5. Rules I keep for every step
1. Kernel first, pure TypeScript, with tests before any UI.
2. A refused edit changes nothing and says why in both languages.
3. Every dimension is editable.
4. Nothing is claimed that I could not run. What I cannot run here (PHP, MySQL, Quest) is written with tests for you to run, and I say so.
5. Screens work in English and Arabic, dark and light.
