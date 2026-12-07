# Roadmap

Done (this repo): MySQL schema, revision engine, v1/v2 migration + legacy export, schema/i18n packages, API layer (written), Docker/CI, run + deploy guide.

Next, in order:
1. Web client: port Aura onto the data model (fixtures as rows, instanced), Projects menu, AR/EN toggle, import/export UI.
2. Lighting tiers (light pool, baked lightmaps), materials + ambientCG import, export workers (GLB, FBX, Unity), VR menu.
3. **Environment Builder** (saved 6 Nov 2026): rooms from sizes/drawing, placement, dividing, stairs, floors, doors, GLB props, fixtures with heights, walk-through, publish/bake. Full technical plan (requirements R1-R16, architecture, function catalogue, geometry formulas, UI flow, optimization table with benchmarks, milestones E0-E9, learn-every-line standard, decisions): the document "Holoforge Environment Builder: Technical Plan" (https://claude.ai/artifact/XXchoVcYkEdWPi2Di9b69F). Short version: section 16 of the main plan (https://claude.ai/artifact/WPCmFZsbsqbWRvJB1mN2YJ).
4. Learn series: `docs/learn/` walkthroughs of every subsystem (what it does, why it is fast, annotated code, benchmarks), starting with the backend already delivered.


## Environment Builder progress (started 7 Nov 2026)

- [x] Step 1: `packages/plan-kernel` core: model, polygon maths, vertex pool, rooms from size/coordinates, validation (INV1-INV3, INV5). Guide: `docs/learn/01-plan-kernel-core.md`.
- [x] Step 2: `apps/web` shell (SC brand, AR/EN, dark/light, layout of plan section 6.2), 2D plan canvas with grid/pan/zoom/select, wall band, editable wall thickness / level height / slab / room name + height, JSON export + import. Guide: `docs/learn/02-web-shell.md`.
- [x] Step 3: room tools in the UI: room by size (R), draw room (P) with typed lengths, snapping (corner, grid, Shift 45°), corner coordinates and width/depth in the inspector, delete, undo/redo (immer patches). Guide: `docs/learn/03-room-tools.md`.
- [x] Step 4 (moved up at the owner's request): 3D view (E3): floors, walls, ceilings, slab from kernel meshes, orbit camera, ceilings toggle, top view, GLB export (first part of E8b). Guide: `docs/learn/04-3d-view.md`.
- [x] Step 5: placing and dividing rooms (E2): drag with snapping, arrow-key nudge, attach (A) with an exact gap that follows wall thickness, divide (C), editable attachment in the inspector. Guide: `docs/learn/05-placing-rooms.md`. Not yet: R-tree index (plain scan is used; added when a plan has hundreds of rooms).
- [x] Step 6: doors and windows (E5, part 1): openings in the kernel (INV4), real holes in the wall meshes with jambs, head and sill, door leaves, window frames and glass, plan symbols (door swing arc, window glass lines), door (D) and window (W) tools, inspector with every dimension editable (width, height, sill, offset, thickness, hinge, swing, locked). Guide: `docs/learn/06-doors-and-windows.md`.
- [x] Step 7: walk mode (E7) with physical walls, windows, glass and swinging doors, gravity, jumping, locked doors, editable body and speed settings; plus texture adding (finishes for floor, ceiling, inner and outer walls: 7 built-in patterns, plain colour, or your own picture; exported to GLB). Guide: `docs/learn/07-walk-and-textures.md`.
- [x] Step 8: projects and the landing page: saving in the browser (IndexedDB) with autosave and Ctrl+S, a projects page (thumbnails, search, sort, new, import, rename, duplicate, export, delete), `#/` and `#/p/<id>` routes, a storage interface ready for a server backend. Guide: `docs/learn/08-projects-and-landing.md`. Server saving and login: contract in `docs/API_ENVIRONMENTS.md` (not built: needs your PHP stack).
- [x] Step 9: server save and login (see `docs/NEW_PLAN.md` for the full review and plan). Laravel endpoints, tables and tests written for you to run; web sign-in, server projects, revision check with conflict dialog, copy between browser and server, dev stand-in API, contract tests. Guide: `docs/learn/09-server-save-and-login.md`; contract: `docs/API_BUILDER.md`.
- [x] Step 9b: one site, one list. Native PHP API on your MySQL (`apps/api-php`), same-origin sign-in (no server address), cookie session + CSRF, Saved / Pending save on one projects page, deploy packager, 0 audit problems, build passes. See `docs/PLAN_EDITS.md`, `docs/DEPLOY_XAMPP_NAMECHEAP.md`, `docs/learn/10-native-php-api-and-one-list.md`.
- [ ] Next (see NEW_PLAN): Step 10 levels and stairs, Step 11 DXF import, Step 12 GLB reference shell, then the rest of the original plan. Earlier note: DXF import (underlay + room detection) and GLB reference shell (see the answer on importing), levels + stairs, GLB props, fixtures, FBX/Unity export, publish.

## Round of 14 Nov 2026 (second)
- [x] Kernel: levels, real stairs (straight/L/U), whole-building walking with step-up, start-room selection, sun and sky, IES reader, fixtures (rows, types, groups, light budget with clusters). 159 kernel tests, 88 web tests. See `docs/learn/11-...md`.
- [ ] Next, in order (details in `docs/PLAN_EDITS.md` section 5): Step 10 screens for levels/stairs/start room, Step 11 environment and sun, Step 12 fixtures + IES + groups, Step 13-14 GLB, Step 15 materials, Step 16 Aura lab adapter, then performance, publish, walk completion, VR.
