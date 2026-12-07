# Holoforge: plan, status and what is next

Updated 14 Nov 2026 (second round). Read with `docs/NEW_PLAN.md` (the original review) and the main platform plan. This file is the working list.

## 0. The short answers

**Can the project understand an Aura Mall lab file (`{ sky, ex, dim, led, mat, fx }`, like `p261114-cce38e89.json`)?**
Yes. A first importer already exists in the repo (`apps/web/src/import/auraLab.ts`, `lab/labModel.ts`, `views/view3d/auraWorld.ts`) and its tests pass, but it is *parked*: it is excluded from the type-check, it needs kernel types that did not exist (`plan.lighting`, `LabFixture`), and it keeps the whole lab file as raw JSON instead of using real levels, fixtures, materials and an environment. The plan below replaces that with a proper adapter on top of the new kernel pieces (section 3). Nothing in the lab file is lost; it round-trips back to the lab's own format.

**Can I build levels, real stairs, sun and environment, start-room selection, full fixtures with IES, grouping for speed, models and GLB import?**
Yes, all of it is buildable in this codebase. It is several steps, not one: each step ends with tests, a learn guide and a zip, in the order of section 5. The kernel half of the first four is already written and tested in this round (section 1); the screens that use it are the next step. Three things I cannot do from here and you must check: how it looks and performs in a real browser and on Quest, whether the lighting calibration against the old lab matches by eye, and your server. I will say so at each step.

## 1. State after this round (checked by running it)

| Area | Result |
| --- | --- |
| Kernel tests | **159 pass** (was 129): +30 new |
| Web type-check, web tests | clean, **88 pass** |
| Login, saving | works on your XAMPP (you confirmed); database = the six `hf_` tables |

New in the kernel (`packages/plan-kernel/src`), all pure TypeScript with tests, **not yet visible in the screens**:

| File | What it does | Proven by |
| --- | --- | --- |
| `levels.ts` | level elevations, add a level above (optionally copying the footprint), up to 30 levels | `levels-stairs.test.ts` |
| `stairs.ts` | real stairs: straight, L and U with landing; steps from the height (Blondel rule: riser <= 18 cm, 2r+g = 63 cm); 2.0 m headroom rule; the opening in the upper floor AND the lower ceiling, from one polygon; add/update/remove with refusal reasons | formulas for 20 heights; hole covers every tread under 2.0 m; floor and ceiling area drop |
| `mesh.ts` | stair meshes (solid steps), floor/ceiling with the stairwell cut out, floor slab thickness at the opening | mesh tests |
| `walk.ts` | whole-building walking: stand on the ground, upper floors or step tops; step-up (0.4 m, editable), smooth climb, walk down, fall through an opening, head clearance; `spawnState` (start room, exact spot, direction) | **simulated walks** up and down straight, L (left/right) and U (left/right) stairs: ends at 3.20 m, never hits the ceiling, never jumps more than 10 cm per frame; falling through the well lands |
| `environment.ts` | sun position from latitude, day, time and plan rotation; sky colours, sun colour and strength, weather (clear/cloudy/overcast), night | equinox noon = 60 deg south; morning east, afternoon west; seasons; night; clamping |
| `ies.ts` | reads `.ies` (LM-63): wrapped lines, commas, `TILT=INCLUDE`, multiplier, types A/B/C; peak, beam (50%) and field (10%) angles, flux; refuses broken files | beam 70 deg and field 120 deg on a known file |
| `fixtures.ts` | fixtures as rows of 13 numbers + type catalog (6 default types) + groups (on/off/dim) + IES link; mount modes floor/wall/ceiling/pendant with heights; grid placement; **`lightSources`: the render budget** (nearest N individual lights, the rest merged into clusters that keep the total light) | 400 fixtures -> <= 16 lights; light of all 400 conserved; bad edits change nothing |

## 2. Gap list against the main plan (what is still missing)

Legend: **K** kernel done this round, **U** screens still to do, **-** not started.

| Main plan item | Status |
| --- | --- |
| Environment Builder E0-E3 (kernel, 2D editor, placement, 3D) | done earlier |
| E4 levels and stairs | **K** done, **U** to do (Step 10) |
| E5 doors/windows | done (parametric); double/sliding/custom leaf **-** |
| E5 GLB props / **GLB import** | **-** (Step 13, 14) |
| E6 fixtures and heights | **K** done, **U** to do (Step 12) |
| E7 walk | physics + stairs **K**; minimap, touch, gamepad, portal culling **-** |
| **Sun / environment modes** | **K** done, **U** to do (Step 11) |
| **Pick a room (2D or 3D) as the walk start** | **K** `spawnState` done, **U** to do (Step 10) |
| IES import | **K** parser done, **U** (file picker, preview, assign to a type) to do (Step 12) |
| Fixture grouping / fastest project | **K** instancing plan + `lightSources` done, **U** instanced meshes and light pool **-** (Step 12); baked light tier **-** (Step 18) |
| Materials library / ambientCG | **-** (Step 15) |
| Aura lab files | importer parked; **-** (Step 16) |
| Publish + bake, FBX / Unity export, VR | **-** (Steps 18-20) |
| Learn guides for each step | 01-10 written; 11 written this round (kernel part) |
| Benchmarks folder (B1-B5) | **-** (Step 17) |

## 3. Understanding Aura lab files (the compatibility plan)

### 3.1 What a lab file is
Not a floor plan: a **parametric facade building** (44 m x 26 m, rounded corner, three floor bands derived from `dim.gh` and `dim.hu`), generated by code (`auraWorld.ts`), plus: a **sky preset** (`dusk | night | day`) with exposure `ex`, a **LED strip**, 18 named **materials** (`stone, glass, frame, corten, ground, sign, acr, shop, ceil, intl, mez, led, side, plant, line, bed, gab, trunk`, each `{c, r, m, e, ei, t, tr}`) and a list of **fixtures** `fx[]` with the lab's own types (`grazer, washer, uplight, downlight, updown, flood, wup, wdown, strip ...`). Your sample file has `fx: []` (zero fixtures), sky `dusk`, `ex 1.05`.

### 3.2 How each part maps into Holoforge

| Lab field | Becomes | Needs |
| --- | --- | --- |
| `dim` (27 numbers) | a **shell** `{ kind: "aura-facade", params }` in `plan.shells`; the building is drawn by a registered generator (the lab's own scene code, moved under the module interface) | `shells` in the model; generator registry (the plan's `registerModule`) |
| floor bands from `gh`, `hu` | three **levels** with the real elevations (already done by the old importer) | Step 10 |
| `sky` + `ex` | **environment preset** `dusk/night/day` (lab colours, fog, exposure) *or* the real-sun mode | Step 11 |
| `led` | a **LED strip element** of the shell (on, colour, intensity) | Step 16 |
| `mat` (18 entries) | **materials library** + **part assignments** `part:facade/stone -> material` (plan section 4.1/9). Needs metalness, emissive, transparency on materials (today only colour, texture, roughness) | Step 15 |
| `fx[]` | rows in the fixture table: `k` -> a fixture type; `x,y,z` -> position with a new mount mode **free** (absolute height); `tx,ty,tz` -> pan and tilt (aim at a point); `i` -> candela through a **calibration factor**; `a`, `p` -> cone and penumbra; `col`, `cct`, `on`, `ies` kept | Step 12 + 16 |
| fixture placement on stone panels, fit-to-panel, distribute, 12 presets, landscape | lab tools re-hosted as **commands** of the lighting module | Step 16 |
| GLB / models | props (Step 14); a GLB building can also be a **reference shell** | Step 13 |
| anything unknown | kept in `extras` and written back out | Step 16 |

**Round trip:** import then export gives the same lab file (the old importer already did this with `plan.lighting.raw`; the new one keeps the same rule, tested with your `p261114-...json` as a golden file).

### 3.3 Walking inside a generated building
A generated facade has no room polygons, so collision comes from its **mesh** (BVH capsule queries, the plan's Step 12 idea), not from the 2D plan. Stairs, levels and rooms you draw yourself keep using the kernel physics; both work in one world.

### 3.4 The risk, stated plainly
The lab runs on three.js r128 (old light units). Intensities `i` must be converted to candela with a **calibration factor that has to be measured against the old lab by eye**. I can compute and test the maths, but only you can confirm "this looks the same as the lab". I will give you a side-by-side checklist and a single calibration number you can change.

## 4. The features you asked for, as specifications

**Environment and sun (Step 11).** Environment panel (right side, also in walk mode with keys): preset buttons Day / Dusk / Night (lab look) and **Real sun**: time of day slider, date, latitude (default Giza 30), which way the plan faces (compass), weather, exposure, shadows on/off, fixture brightness gain. Sun and sky colours from `environment.ts`; sun shadows through windows; time changes live without rebuilding the building. In walk mode `[` and `]` move the time by 30 minutes.

**Choose the start room (Step 10).** A *Walk from here* button on any selected room; **click a room in the 3D view to select it**; right-click in 2D; a saved start (`plan.start`: room, optional exact spot and direction). A level switcher chooses the height automatically (the player starts on that level's floor). Respawn returns to the same start.

**Real stairs (Step 10).** Stair tool: click the first riser, aim, click; straight, L or U (landing included), left/right turn, width editable; steps count from the real height between levels; the opening is cut in the floor above and the ceiling below automatically; the plan shows treads, arrow and "18 x 17.8 cm"; warnings when the top does not land in a room above. Walking: you climb step by step with a smooth rise, can run, jump, and walk down; the building view shows **all levels stacked** (with a "this level only" switch), levels list with Add level (copy footprint option).

**Fixtures (Step 12).** Fixture tool (F): pick a type, click to place; grid fill for a room; every value editable (type, level, x, z, mount and height with a number and a dimension line, pan, tilt, colour, dimming, on/off, group). Catalog editor: lumens, watts, CCT, beam, size, shape, omni. **IES import**: choose a `.ies` file, see its curve and angles, name it, assign to a type; the 3D cone follows the file's beam and field angles. Copy, move, delete, select by group, apply to all of a type. Groups: one switch and one dimmer for many fixtures.

**Fastest possible project (Steps 12 and 18).**
1. Fixtures are rows, not objects (done): tiny files, tiny undo steps.
2. **One instanced mesh per fixture type** (one draw call per type, 5,000 fixtures = 6 calls).
3. **Light budget**: only 8 real lights on desktop (4 in VR); `lightSources` picks the nearest and merges the rest into clusters (done, tested), reassigned only when the camera moves 0.75 m or something is edited.
4. Shadows from the sun only; fixture shadows off unless selected.
5. **Baked light tier** (Step 18): per-room light accumulation so walking costs the same with 50 or 5,000 fixtures. Highest risk item, measured first, fallback is the pool above.
6. Everything else from the main plan section 5.2 (merge per room, static matrices, render on demand, KTX2) as listed in Step 17.

**Models and GLB (Steps 13-14).** GLB reference shell first (import a building, units check, slice to 2D, trace, walk with BVH collision), then props: library, validation and optimisation, units guess (a 90-unit chair = centimetres), ghost placement with snapping, instancing, collision flag, door leaf from GLB.

## 5. Steps in order

Each step: kernel and tests first, then screens, then a learn guide, then a zip with "what is still missing". "You check" means I cannot verify it here.

| Step | Content | Done when | You check |
| --- | --- | --- | --- |
| **10** Levels, stairs, start room | Levels tab with Add level; all levels stacked in 3D and walk; stair tool + inspector; stairwell openings visible; plan symbols; Walk-from-here, click-to-select room in 3D, saved start; multi-level walking in the app | Walk from level 0 to level 1 on straight, L and U stairs in the browser | feel of climbing; RTL panels |
| **11** Environment and sun | Environment panel, lab presets + real sun, shadows, time keys in walk, lights follow time | Move the time slider: shadows through a window move; night is dark | look of the sky; shadow quality |
| **12** Fixtures, IES, groups | Fixture tool, inspector, catalog, grid fill, IES import with curve, groups, instanced bodies, light pool + clusters, selection in 2D and 3D | 2,000 fixtures: no extra draw calls per fixture; 8 real lights; IES cone changes shape | frame rate on your PC; light look |
| **13** GLB reference shell | import a building GLB, units, slice, trace, BVH walking | trace a GLB and walk through it | your own model |
| **14** GLB props + doors kinds | prop library, optimise job (server), ghost placement, instancing, colliders, door kinds | place 100 chairs = 1 draw call per model | model quality |
| **15** Materials library | materials with metalness/emissive/transparency, part assignments, user textures, ambientCG import (server job) | assign a material to a part and export it | ambientCG access from your host |
| **16** Aura lab adapter | import/export lab files through shells + materials + fixtures + calibration; re-hosted lab tools; golden test with `p261114-cce38e89.json` | the sample imports and exports identically; fixture presets work | **side-by-side with the old lab** |
| **17** Performance foundation | benchmark folder B1-B5, geometry worker with dirty-room rebuild, R-tree, adaptive pixel ratio, merge per room | numbers in `npm run bench` | frame times on your PC |
| **18** Publish, bake, exports | server bake job (needs Railway/VPS), baked light tier, GLB (web/editor), FBX, Unity package | cold load target on a test building | your server |
| **19** Walk completion | minimap, touch, gamepad, portal culling | 60 fps in a 100-room test | tablets |
| **20** VR | locomotion, panels, menu | full loop on Quest | Quest 3 |

Parked-file cleanup (old E7): the orphan files leave the `tsconfig` exclude list as their step lands (stairs: Step 10, lab/import: Step 16).

## 6. Decisions I need from you (defaults in bold)

1. Stair types now: **straight, L, U** (spiral later). OK?
2. Walk step-up **0.4 m** and head clearance **2.0 m**: change?
3. Fixture light units: **photometric values (lumens, candela, IES) with a "fixture gain" in the Environment panel** so they stay visible in daylight. OK?
4. Real sun default place: **Giza (30 N)**, plan top facing north. Cairo coordinates are almost identical; say if you want a map-based picker later.
5. Aura files: keep the **lab's own scene generator for the facade** (same look) and move it behind a shell; do not redraw it from rooms. OK?
6. Lights per frame budget: **8 desktop, 4 VR** (clusters included). Change after you see your GPU.

## 7. Earlier edits still open (from the first round)

| # | Edit | Notes |
| --- | --- | --- |
| E1 | Wire sign-in to your existing `users` table | send `SHOW CREATE TABLE users;` and `SELECT LEFT(password,7)` (optional; `hf_users` works now) |
| E2 | Real-browser pass of the projects page, RTL, dark/light | your checklist below |
| E3 | Pending badge and Save to server button inside the editor | small |
| E4 | `capabilities` probe hides heavy buttons when no worker | small |
| E5 | Railway worker -> PHP API with a service token | with Step 18 |
| E6 | Server hardening (limited MySQL user, https, config outside `public_html`, private session folder, WAF, CSP, backups) | before going live |
| E8 | Housekeeping: delete stray `gitignore`, the `apps/web/src/{state,views` folder; **never zip `.env` or `config.php`** (the zip you sent contained both: rotate the DB password and `APP_KEY` if it left your machine) | |
| E10 | Offline editing of server projects, sharing between people | later, optional |

## 8. Checklist for the projects page (about 10 minutes)

1. Signed out: **Saved on the server** with "Sign in..." and **Pending save** with local projects.
2. Five wrong passwords: the sixth says "Too many attempts".
3. Sign in: Saved shows **New environment**; header shows your name.
4. **Save to server** on one pending project: it moves up with the green badge.
5. **Save all to server**: Pending section disappears.
6. Create an environment, edit, close, reopen: change is there.
7. Same project in two browsers, change both: the older one shows the conflict dialog.
8. Stop Apache, reload: pending projects still open; Saved shows "cannot be reached" + Retry.
9. Arabic: sections, badges, "Save all" read right-to-left without overlap.
10. Sign out, press Back: no server data is shown.
