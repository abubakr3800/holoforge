<div align="center">
  <img src="https://shortcircuit.company/assets/img/logo.svg" width="260" alt="Short Circuit Company">
</div>

<div style="max-width:80%;margin:0 auto;font-family:'Poppins',sans-serif;">

<h1 style="font-family:'Anton',sans-serif;text-transform:uppercase;font-weight:400;color:#eb1b26;">Holoforge — Libraries &amp; Technical Report</h1>

<p style="font-family:'Poppins',sans-serif;font-weight:300;text-transform:uppercase;letter-spacing:.08em;">Short Circuit Company · Environment Builder · Libraries, responsibilities and who talks to whom</p>

---

## 0. How to read this report

This report is about **libraries**, not folders. For every library it answers four questions:

1. **Role** – what is it responsible for?
2. **Talks to** – which other libraries / services does it call, and who calls it?
3. **What we built** – the functions we wrote ourselves, and what each one is used for.
4. **What it uses** – the third-party libraries inside it, and what we use them for.

Every number, formula or rule below is copied from the uploaded project. The file it comes from is written in the **Source** line of each section, so you can open it and check. Where the code and a comment disagree, it is flagged in [section 10](#10-things-worth-checking).

> **Scope note.** "Library" here means three kinds of thing: our own packages (`plan-kernel`, `schema`, `i18n`), our own modules inside the apps (web, PHP API), and the third-party libraries underneath them.

---

## 1. The big picture

Holoforge has one rule that shapes everything: **geometry and rules live in one pure TypeScript library (the kernel); everything else only calls it.** The web app draws and edits, the PHP API only stores and protects, and two small Python services do the jobs a browser or PHP cannot (Blender and ODA).

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','secondaryColor':'#cccccc','tertiaryColor':'#ffffff','fontFamily':'Poppins, sans-serif'}}}%%
flowchart TB
    classDef brand fill:#eb1b26,stroke:#a40e16,color:#ffffff
    classDef dark fill:#000000,stroke:#000000,color:#ffffff
    classDef grey fill:#cccccc,stroke:#000000,color:#000000
    classDef plain fill:#ffffff,stroke:#eb1b26,color:#000000

    subgraph SHARED["Shared libraries (TypeScript)"]
        KERNEL["plan-kernel<br/>geometry + rules"]:::brand
        SCHEMA["schema<br/>JSON Schema v2 + migrator"]:::brand
        I18N["i18n<br/>AR / EN catalogs"]:::brand
    end

    subgraph WEB["apps/web (browser)"]
        STATE["Store<br/>state + undo/redo"]:::dark
        TOOLS["Room tools + UI"]:::dark
        VIEWS["2D / 3D / Walk views"]:::dark
        IMPORT["Import: DXF, GLB, labs"]:::dark
        EXPORT["Export: GLB + lights"]:::dark
        PROJ["Library + Autosave"]:::dark
        CLIENT["ApiClient + Session"]:::dark
    end

    subgraph API["Server"]
        PHPN["api-php<br/>native PHP, shared hosting"]:::grey
        LARA["api<br/>Laravel 12 + Horizon"]:::grey
        DB[("MySQL")]:::plain
        REDIS[("Redis")]:::plain
    end

    subgraph WORKERS["Workers (Python, Railway)"]
        BLENDER["blender-convert<br/>GLB to FBX"]:::plain
        ODA["dwg-convert / cad-analyzer<br/>DWG to DXF"]:::plain
    end

    KERNEL --> STATE
    KERNEL --> TOOLS
    KERNEL --> VIEWS
    KERNEL --> IMPORT
    KERNEL --> EXPORT
    I18N --> TOOLS
    STATE --> PROJ
    PROJ --> CLIENT
    CLIENT -->|"HTTPS /api/v1"| PHPN
    CLIENT -->|"HTTPS /api/v1"| LARA
    SCHEMA -.->|"same schema file"| LARA
    PHPN --> DB
    LARA --> DB
    LARA --> REDIS
    PHPN -->|"key stays on server"| ODA
    IMPORT -->|"dev: /__dwg"| ODA
    EXPORT -->|"dev: /__fbx"| BLENDER
```

**Source:** `README.md` (layout block and "Environment Builder (web)"), `docs/EXPORT_WORKER.md`, `apps/web/vite.config.ts`, `apps/api-php/src/App.php`.

### 1.1 Libraries at a glance

| Library | Language | Responsible for | Talks to |
|---|---|---|---|
| `@holoforge/plan-kernel` | TypeScript | Rooms, walls, doors, levels, stairs, walking physics, sun, IES, fixtures, meshes | Used by `apps/web`; imports only Clipper2 + earcut |
| `@holoforge/schema` | TypeScript | Project document v2: validate and migrate v1 → v2 | Mirrored in PHP; shares test fixtures with it |
| `@holoforge/i18n` | JSON + Node script | Arabic / English text and the CI parity gate | Read by `apps/web/src/i18n.ts` |
| Web: state + tools + UI | TypeScript | Editing, undo/redo, panels, tools | Kernel, i18n, three.js |
| Web: views | TypeScript + three.js | 2D plan, 3D view, first-person walk | Kernel, state |
| Web: import | TypeScript | DXF / DWG, GLB, lab project files → plan | Kernel, three.js loaders, dev plugins |
| Web: export | TypeScript + three.js | GLB with real glTF lights | Kernel, three.js exporter |
| Web: projects + server | TypeScript | IndexedDB library, autosave, API client | IndexedDB, `/api/v1` |
| `apps/api-php` | PHP 8.1+ (no framework) | Live API on shared hosting | MySQL, DWG converter |
| `apps/api` | PHP 8.3 / Laravel 12 | Full API: revisions, exports, queue | MySQL, Redis, Horizon |
| `workers/blender-convert` | Python / Flask / Blender | GLB → FBX with round-trip check | Called by web dev server (later: export worker) |
| `workers/dwg-convert` | Python / Flask / ODA | DWG → DXF | Called by `api-php` and the dev server |

---

## 2. `@holoforge/plan-kernel` — the core library

**Role.** Everything that decides *what is allowed and what it looks like in numbers*: rooms, walls, openings, levels, stairs, walking, sun, light fixtures. It has **no DOM, no three.js, no clock**, so it runs in Node tests and could run in a worker.

**Talks to.** Nobody outside itself. The web app calls it; it never calls back. This is enforced by a test: `purity.test.ts` fails if any kernel file imports anything except relative files, `clipper2-js` and `earcut`, or uses `window`, `document`, `navigator` or `THREE`.

**What it uses.**

| Third-party | Version | Used for | Where |
|---|---|---|---|
| `clipper2-js` | ^1.2.4 | Polygon union / subtract / intersect / offset on integer paths | `geometry/clip.ts` |
| `earcut` | 3.0.2 | Triangulating room outlines and wall pieces into mesh triangles | `mesh.ts` |
| `vitest` + `fast-check` | ^5.1.0 / ^3.23.0 | Unit and property tests | `test/*` |

**Source:** `packages/plan-kernel/package.json`, `src/index.ts`, `test/purity.test.ts`.

### 2.1 How the pieces depend on each other

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','secondaryColor':'#cccccc','tertiaryColor':'#ffffff','fontFamily':'Poppins, sans-serif'}}}%%
flowchart LR
    classDef brand fill:#eb1b26,stroke:#a40e16,color:#ffffff
    classDef dark fill:#000000,stroke:#000000,color:#ffffff
    classDef grey fill:#cccccc,stroke:#000000,color:#000000
    classDef plain fill:#ffffff,stroke:#eb1b26,color:#000000

    MODEL["model<br/>types + constants"]:::dark
    POLY["geometry/polygon"]:::grey
    CLIP["geometry/clip<br/>Clipper2"]:::grey
    UNITS["geometry/units"]:::grey
    GRAPH["graph<br/>VertexIndex"]:::grey
    PLAN["plan"]:::grey

    ROOMS["rooms"]:::brand
    EDIT["edit"]:::brand
    PLACE["place"]:::brand
    OPEN["openings"]:::brand
    WALLS["walls"]:::brand
    LEVELS["levels"]:::brand
    STAIRS["stairs"]:::brand
    MAT["materials"]:::brand
    MODELS["models"]:::brand
    BUILD["building"]:::brand

    MESH["mesh<br/>earcut"]:::dark
    WALK["walk"]:::dark
    ENV["environment"]:::plain
    IES["ies"]:::plain
    FIX["fixtures"]:::plain

    MODEL --> POLY --> ROOMS
    UNITS --> ROOMS
    GRAPH --> ROOMS
    CLIP --> ROOMS
    PLAN --> ROOMS
    ROOMS --> EDIT --> PLACE
    EDIT --> OPEN
    CLIP --> WALLS
    WALLS --> MESH
    OPEN --> MESH
    STAIRS --> MESH
    LEVELS --> STAIRS
    MESH --> WALK
    STAIRS --> WALK
    IES --> FIX
    ENV -.-> FIX
    EDIT --> MAT
    EDIT --> MODELS
    CLIP --> BUILD
    GRAPH --> BUILD
    EDIT --> FIX
```

**Source:** the `import` lines at the top of each file in `packages/plan-kernel/src/`.

### 2.2 Ground rules every file relies on

| Rule | Value | Source |
|---|---|---|
| Units | metres; plan axes are X and Z; Y is up; a plan point is `[x, z]` | `model.ts` header |
| Room ring | the clear inner area, counter-clockwise, as vertex ids | `model.ts` header |
| Vertices | stored once in `plan.vertices`; rooms only hold ids | `model.ts` header |
| Merge tolerance | `MERGE_TOLERANCE = 0.01` m (1 cm) | `model.ts` |
| Typed input step | `INPUT_STEP = 0.001` m (1 mm) | `model.ts` |
| Schema id | `holoforge.environment/1` | `model.ts` |
| "Check first, write second" | every edit computes new numbers, checks every affected room, and writes to the plan only if all checks pass, so a refused edit changes nothing | `edit.ts`, `place.ts`, `models.ts` headers |

### 2.3 Geometry (the base layer)

**`geometry/polygon.ts`** — plain maths on rings of `[x, z]`. No ids, no plan.

| Function | What we built it for |
|---|---|
| `cross`, `signedArea` | Left/right turn and area; the sign tells the winding direction |
| `ensureCCW` | Every room ring is stored counter-clockwise |
| `segmentsIntersect`, `isSimple` | Reject self-crossing outlines before a room is created |
| `pointInPolygon` | Which room is under the mouse / where the player stands |
| `bbox`, `bboxesOverlap`, `centroid` | Fast rejection before expensive overlap checks; label and start positions |

**`geometry/clip.ts`** — thin wrapper over **Clipper2**. Clipper works on integers, so metres are multiplied by 1000 going in and divided coming out, which avoids floating-point drift.

| Function | What we built it for |
|---|---|
| `intersectionArea` | Area of overlap between two rings; `rooms.ts` uses it when checking a new room against the others |
| `wallBand` | The wall region between rooms from the wall thickness; two rooms one wall-thickness apart leave exactly one wall |
| `groupRegion`, `regionArea` | Turn Clipper's flat paths into "outer + holes" polygons and measure them |
| `clipToBox`, `unionRings`, `subtractRings` | Dividing a room, merging floors for building import, cutting stair wells |

**`geometry/units.ts`** — `snapMm` rounds to the nearest millimetre by dividing by 1000 (not multiplying by 0.001), so `6.1` stays `6.1`.

**`graph.ts`** — `VertexIndex` is a spatial hash: the plane is cut into 1 cm cells and a lookup checks only the 3 × 3 cells around the point, so "is there already a vertex here?" is O(1) on average however big the building is. `addVertex` and `edgeKey` build on it.

**`plan.ts`** — `createEmptyPlan` (one empty ground level: 3.2 m floor to floor, 0.2 m slab), `findLevel`, `findRoomLevel`, `roomRing`, `nextId`.

**Source:** `geometry/polygon.ts`, `geometry/clip.ts`, `geometry/units.ts`, `graph.ts`, `plan.ts`.

### 2.4 Rooms, editing, placing

| Module | Functions we built | Used for |
|---|---|---|
| `rooms.ts` | `roomFromSize`, `roomFromCoords`, `validatePoints`, `createRoom`, `createRoomFromSize`, `validateRoom`, `defaultRoomHeight` | Three ways in (a size, typed coordinates, a drawn outline) → one list of points → **one** validation path. Nothing is written unless every error check passes |
| `edit.ts` | `moveVertices`, `moveVertex`, `rectOf`, `setRoomSize`, `removeRoom`, type `EditResult` | Resize, move a corner, delete. Returns `{ok:true, warnings}` or `{ok:false, issues}` |
| `place.ts` | `translateRoom`, `moveRooms`, `setAttach`, `detachRoom`, `resolveAttachments`, `setWallThickness`, `divideRoom` | Moving never drags a neighbour by accident (a shared corner is copied first). **Attach** stores a constraint with an exact gap; `resolveAttachments` re-applies every constraint, so changing wall thickness moves attached rooms |
| `walls.ts` | `wallRegion` | Wall area of a level as polygons with holes |
| `openings.ts` | `addOpening`, `updateOpening`, `removeOpening`, `validateOpening`, `openingIssuesWith`, `edgeFrame` | Doors and windows belong to one room edge, measured by `offset`, `width`, `sill`, `height`. Limits: `MIN_OPENING = 0.2`, `MIN_LINTEL = 0.05`, `MIN_GAP_BETWEEN = 0.05` m |
| `levels.ts` | `levelElevation`, `levelAbove`, `buildingHeight`, `addLevelAbove` | Only floor-to-floor heights are stored; elevation is their sum, so nothing can disagree |

**Source:** the files above in `packages/plan-kernel/src/`.

### 2.5 Mesh — from numbers to triangles

`mesh.ts` turns a level into triangles for the 3D view **and** for GLB export. Because both use the same function, what you see is what you export.

| Function | Used for |
|---|---|
| `buildLevelMeshes` | Returns `floor`, `wall`, `ceiling`, `slab`, `door`, `frame`, `glass`, `stairs` as plain arrays (`positions`, `normals`, `indices`, `uvs`) |
| `wallPieces`, `facePieces`, `openingDepths` | Cut holes in walls for doors and windows; find the far side of a wall |
| `meshArea` | Area check in tests |

Every triangle gets one flat normal, and its corner order is flipped if needed so it faces the way its normal points. **Third-party:** `earcut` triangulates the outlines.

**Source:** `mesh.ts` header and exports.

### 2.6 Stairs

| Item | Value / rule | Source |
|---|---|---|
| Number of risers | `ceil(H / 0.18)` | `stairs.ts` header |
| Riser height | `r = H / n` | `stairs.ts` header |
| Tread depth | `g = 0.63 - 2r`, clamped to 0.25 … 0.32 m (Blondel) | `stairs.ts` header, constants `BLONDEL`, `MIN_TREAD`, `MAX_TREAD` |
| Headroom | 2.0 m clear above every tread; the hole in the floor above is cut to cover any tread with less | `stairs.ts` header, `HEADROOM` |
| Treads in a flight | the last riser is the upper floor itself, so `n - 1` treads | `stairs.ts` header |

Functions we built: `stairParams`, `buildStair`, `stairHoles`, `checkStair`, `addStair`, `updateStair`, `removeStair`, `allStairs`, `stairsOnLevel`. Each step is a solid block from the lower floor to its tread, so **walking collision and the mesh read exactly the same boxes**.

### 2.7 Walk — first-person physics

| Item | Value | Source |
|---|---|---|
| Player | capsule seen from above as a circle: radius 0.28 m, height 1.75 m, eye 1.65 m | `walk.ts` `DEFAULT_PLAYER` |
| Speeds | walk 1.6 m/s, run 3.2 m/s, jump 4.0 m/s, gravity 9.81 | `walk.ts` `DEFAULT_PLAYER` |
| Sub-step | time is cut into 1/240 s steps, so no wall can be passed at any frame rate (tested 15 – 144 fps) | `walk.ts` header, `SUBSTEP` |
| Step down | a drop up to 0.45 m is walked down; more is a fall | `walk.ts` `STEP_DOWN` |

Functions we built: `buildWorld`, `buildBuildingWorld`, `stepPlayer`, `startState`, `spawnState`, `interiorPoint`, `nearestLeaf`, `leafDirection`, `leafSegment`, `groundAt`, `ceilingAt`. A wall face only blocks the player while the body overlaps its height range, so a low sill can be vaulted but a full wall cannot. Doors are solid leaves that swing: closed they block, open they leave the doorway free.

### 2.8 Sun, sky, IES and fixtures (the lighting half)

**`environment.ts`** — where is the sun and how bright is the sky. Pure maths, no three.js.

```
decl = 23.44° · sin(360/365 · (284 + day))        H = 15° · (hour − 12)
E = −cos(decl)·sin(H)
N = sin(decl)·cos(lat) − cos(decl)·sin(lat)·cos(H)
U = sin(decl)·sin(lat) + cos(decl)·cos(lat)·cos(H)
```

Source: `environment.ts` header. The header states it is accurate to about one degree, "plenty for a design preview (it is not an almanac)", and `hour` is local **solar** time. Functions: `sunPosition`, `skyState`, `environmentOf`, `updateEnvironment`, `formatHour`, `dayOfYear`, `monthDay`.

**`ies.ts`** — reads IESNA LM-63 files. Functions: `parseIes`, `axisProfile`, `candelaAt`, `flux`, `spotShape`. It reads all numbers after `TILT` as one stream, because some files wrap numbers over several lines, use commas, or lack `[TEST]` keywords. Beam angle = 50 % of peak, field angle = 10 % of peak. Candela values are kept rounded to 0.1 cd.

**`fixtures.ts`** — thousands of fixtures kept cheap:

| Idea | How it works | Source |
|---|---|---|
| A fixture is a **row of 13 numbers** | columns `id, type, level, x, z, h, mount, pan, tilt, rgb, dim, on, group` | `fixtures.ts` constant `F`, `FIXTURE_COLS = 13` |
| Types live once | the row stores only the type index; shape, lumens, beam, IES are in `types` | `fixtures.ts` header |
| Mount modes | `floor`, `wall`, `ceiling`, `pendant` | constant `MOUNT` |
| Light budget | `lightSources(plan, camera, budget, cell = 4)`: up to 75 % of the budget goes to the best individual fixtures (score = intensity / (1 + distance²)); the rest are merged into clusters per level and 4 m cell, so total light stays right while the light count stays fixed | `fixtures.ts` |
| Instancing hook | `rowsByType` groups rows by type so the viewer can draw one instanced mesh per type | `fixtures.ts` |

Other functions: `addFixture`, `addFixtureGrid`, `updateFixtures`, `moveFixtures`, `removeFixtures`, `duplicateFixtures`, `addFixtureType`, `updateFixtureType`, `duplicateFixtureType`, `removeFixtureType`, `addGroup`, `updateGroup`, `removeGroup`, `storeIesProfile`, `setFixtureIes`, `fixtureAim`, `panTiltFromAim`, `fixtureY`, `ceilingHeightAt`, `typeOptics`, `effective`.

### 2.9 Materials, models and building import

| Module | Functions | Used for |
|---|---|---|
| `materials.ts` | `setFinish`, `setExteriorFinish`, `PRESETS` (wood, tiles, concrete, brick, plaster, carpet, marble) | Finishes stored once in `plan.materials`, referenced by id; picture limit `MAX_IMAGE_CHARS = 1,400,000` |
| `models.ts` | `addProp`, `addModelProp`, `updateProp`, `removeProp`, `propFootprint`, `setFixtureModel`, `useFixtureModel`, `renameModel`, `removeModel` | An imported GLB is stored once in `plan.models`; a prop is one placement. `MAX_MODEL_BYTES = 4 MB` (the plan is capped at 8 MB on the server); scale 0.001 – 1000 |
| `building.ts` | `analyzeBuilding`, `importBuilding`, `MAX_TRIANGLES = 2,000,000` | Reads a whole building from a GLB's triangles: a big up-facing flat surface with walls standing on it is a **floor**; a big down-facing one is a **ceiling**; walls on top of a slab belong to the **next level** |

---

## 3. `@holoforge/schema` — the project document v2

**Role.** Defines the *scene document* (`holoforge.project/2`, used by the lighting module) and moves old files forward. It is **separate** from the kernel's plan (`holoforge.environment/1`); see [section 7.1](#71-two-document-families).

**Talks to.** The Laravel API reads the same JSON Schema file (mounted into the PHP container). The PHP migrator mirrors this TypeScript one, and **both are tested against the same golden files** in `packages/schema/fixtures`, so the browser preview and the server import cannot disagree.

**What it uses.** `ajv` (`Ajv2020`, `allErrors`, `strict`) for JSON Schema validation; `vitest` for tests.

| Function | What we built it for |
|---|---|
| `validateProject(doc)` | Layer 1: JSON Schema shape check. Layer 2: rules a schema cannot express (row width equals column count, type index exists, no duplicate material id, every assignment points to an existing material) |
| `detectVersion(doc)` | Reads `schema: "holoforge.project/N"`, or recognises a v1 file by its `fx` array |
| `migrateToLatest(doc)` | Migrates v1 → v2; refuses files newer than the client (`schema_too_new`) |
| `v1ToV2` (internal) | Maps the original Aura lab export (`sky, ex, led, mat, fx`) to v2 and turns colours into integers |
| `MigrationError` | Stable error codes: `unrecognized_document`, `unknown_schema`, `schema_too_new`, `bad_fixture_field`, `unknown_fixture_type` |

Fixture row columns in v2: `t, x, y, z, tx, ty, tz, rgb, i, a, p, on, g`. V1 types are in a fixed order (grazer, washer, uplight, downlight, updown, flood): a row's type index is its position.

**Source:** `packages/schema/src/*.ts`, `schema/project.v2.schema.json`, `apps/api/app/Services/Scene/SceneMigrator.php` header.

---

## 4. `@holoforge/i18n` — Arabic / English text

**Role.** Holds `locales/en.json` and `locales/ar.json`, exported as `./en` and `./ar`. The web app's `i18n.ts` imports both files directly.

**Talks to.** `apps/web/src/i18n.ts` (the `t()` function). The same files are read by the CI gate `scripts/check.mjs`.

**What we built.**

| Piece | Used for |
|---|---|
| `check.mjs` | A CI gate: every key exists in every locale, no extra keys, no empty values, ICU placeholders and plural variables match, braces are balanced. README reference output: `i18n OK: ar, en · 92 keys each` |
| `t(key, vars)` (web) | Looks up the current language; supports `{name}` placeholders and ICU plurals such as `{count, plural, =0 {..} one {# room} other {# rooms}}` |
| `pickName` (web) | Chooses the Arabic or English name of a room / level / fixture type (`LName { ar?, en? }`) |

**Source:** `packages/i18n/*`, `apps/web/src/i18n.ts`, `README.md` test table.

---

## 5. The web app (`apps/web`) — library by library

**Third-party.**

| Library | Version | Used for |
|---|---|---|
| `three` | 0.187.0 | 2D plan canvas (orthographic camera), 3D view, walk view, GLB exporter and loaders |
| `immer` | 11.2.9 | Immutable plan updates and **patches** for undo / redo |
| `vite` | 8.3.6 | Dev server, build, and the dev-only plugins below |
| `typescript`, `vitest` | ^5.9.3, ^5.1.0 | Type-check and tests |

Three.js add-ons used (all from `three/addons`): `GLTFExporter`, `GLTFLoader`, `DRACOLoader`, `MeshoptDecoder`, `MeshoptSimplifier`, `OrbitControls`, `TransformControls`, `RoomEnvironment`, `SkeletonUtils`.

**Source:** `apps/web/package.json` and the `import` lines in `src/`.

### 5.1 State — `state/store.ts`

**Role.** The one place application state lives. `Store.edit(fn)` runs `produceWithPatches` from immer, so a change never mutates the old plan and every edit is recorded as *redo patches + undo patches*. `undo()` and `redo()` replay those patches; `setPlan` replaces the whole plan and clears history (old patches would no longer apply). Subscribers are told which keys changed.

**Talks to.** Kernel (creates the empty plan), every tool and panel (they call `store.edit`), `Autosave` (reads the plan to save).

**Source:** `state/store.ts`.

### 5.2 Tools and UI — `tools/*`, `ui/*`, `units.ts`

| Library | Functions we built | Used for |
|---|---|---|
| `ui/actions.ts` | `runEdit` | The single doorway: runs a kernel edit through the store (so it is undoable) and shows the kernel's issues as translated messages |
| `tools/snap.ts` | `snapPoint` | Snap order: existing corner within 10 px, then grid; **Shift** locks to the nearest 45° |
| `tools/drawRoom.ts`, `roomBySize.ts` | `createDrawTool`, `createRoomTool` | Draw a room with typed lengths, or create one by size |
| `tools/attachRoom.ts`, `divideRoom.ts`, `removeCorner.ts`, `wallEdit.ts` | `createAttachTool`, `createDivideTool`, `removeCorner`, `hitWall`, `dragMoves`, `applyDrag`, `insertCorner` | Attach with exact gap, divide, remove a corner, drag a wall (moves parallel to itself) or a corner |
| `tools/openingTool.ts`, `edgeHit.ts` | `createOpeningTool`, `nearestEdge` | Find the wall nearest to the cursor and place a door or window |
| `tools/stairTool.ts`, `fixtureTool.ts` | `createStairTool`, `createFixtureTool`, `fixtureInspector` | Stairs and fixtures tools |
| `ui/fields.ts`, `units.ts` | `lengthField`, `numberField`, `selectField`, `formatLength`, `parseLength` | Typed values. The plan always stores metres; a unit (m / cm / mm) only changes how a number is written and read |
| `ui/modal.ts`, `toast.ts`, `dom.ts` | `openDialog`, `toast`, `h`, `icon` | Dialogs on the native `<dialog>` element; no UI framework — `h()` builds elements directly |
| `ui/panels.ts`, `chrome.ts`, `fixtureManager.ts` | `renderInspector`, `renderDrawer`, `topbar`, `toolbar`, `statusbar`, `openFixtureManager` | Layout: top bar, left toolbar, drawer, inspector, status strip |

**Talks to.** Kernel (all edits), i18n (all text), store (all changes).

### 5.3 Views — what is drawn

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','secondaryColor':'#cccccc','tertiaryColor':'#ffffff','fontFamily':'Poppins, sans-serif'}}}%%
flowchart LR
    classDef brand fill:#eb1b26,stroke:#a40e16,color:#ffffff
    classDef dark fill:#000000,stroke:#000000,color:#ffffff
    classDef grey fill:#cccccc,stroke:#000000,color:#000000

    K["plan-kernel<br/>mesh + fixtures + walk"]:::brand
    SB["sceneBuilder<br/>buildLevelGroup"]:::dark
    V3["view3d<br/>orbit camera"]:::dark
    WV["walkView<br/>first person"]:::dark
    V2["plan2d<br/>orthographic"]:::dark
    FS["fixtureScene<br/>instanced bodies + lights"]:::grey
    IC["iesCookie<br/>light shape texture"]:::grey
    LOD["lod<br/>meshopt simplify"]:::grey
    GLB["export/glb"]:::dark

    K --> SB
    K --> V2
    K --> FS
    K --> WV
    SB --> V3
    SB --> WV
    SB --> GLB
    FS --> V3
    FS --> WV
    IC --> FS
    LOD --> V3
```

| Library | What it does | Notes |
|---|---|---|
| `views/plan2d/planView.ts` + `viewTransform.ts` | 2D canvas: grid, rooms, wall band, selection, pan, zoom | Renders only when something changed. Camera is plain numbers (`worldToScreen`, `screenToWorld`, `zoomAt`, `panBy`, `fitBox`, `gridSteps`). Room names and edge lengths are in an **HTML layer** so the browser shapes Arabic correctly. Plan point `[x, z]` is drawn at three.js `(x, -z)` |
| `views/view3d/sceneBuilder.ts` | `buildLevelGroup`, `geometryOf`, `paletteFromCss`, `disposeObject` | Builds three.js objects from the kernel's mesh data. Shared by the 3D view **and** GLB export |
| `views/view3d/view3d.ts` | Orbit camera, transform gizmo for fixtures | Rebuilds level meshes on change (main thread for now, per the file header) and renders on demand |
| `views/view3d/fixtureScene.ts` | `buildFixtures` | One `InstancedMesh` per fixture type (one draw call however many fixtures). Real lights are limited: `MAX_SHADOWS = 6`, `MAX_SHAPED = 4`; shadow maps 512 × 512 |
| `views/view3d/iesCookie.ts` | `cookieFor`, `outerAngle`, `unitFlux` | A three.js spot light stops dead at its cone edge; a real fixture keeps spilling. The nearest spots get a projected **texture** holding intensity by angle (cone opened to where the profile falls below 0.5 % of peak, at most 80°). Without an IES file: `exp(-ln2 · (a / half)^2.5)` with lumens kept |
| `views/view3d/lod.ts` | `applyLod` | Viewer only: far models drawn with fewer triangles (`MeshoptSimplifier`; ratios 0.3 and 0.08). Export keeps full detail |
| `views/view3d/propsScene.ts` | `preloadModels`, `modelRoot`, `addProps` | Imported GLBs parsed once and cached; each prop is a clone with its own position, rotation, scale |
| `views/walk/walkView.ts` | `WalkView` | Feeds input and time step into the kernel's `stepPlayer`; opens doors with `nearestLeaf` |
| `views/walk/startPicker.ts` | `openStartPicker`, `yawFromDrag` | Top-down map to choose the start room and facing; saved in `plan.start` |
| `views/landing/landing.ts` | `mountLanding` | Projects page: Saved (server) and Pending save (this browser) |
| `render/textures.ts` | `presetTexture`, `makeMaterial`, `shrinkPicture`, `loadImage` | Built-in patterns drawn on a canvas (no files to download); user pictures shrunk before they go into the plan |

**Source:** the headers of each file.

### 5.4 Import — everything that turns a file into a plan

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','secondaryColor':'#cccccc','tertiaryColor':'#ffffff','fontFamily':'Poppins, sans-serif'}}}%%
flowchart TB
    classDef brand fill:#eb1b26,stroke:#a40e16,color:#ffffff
    classDef dark fill:#000000,stroke:#000000,color:#ffffff
    classDef grey fill:#cccccc,stroke:#000000,color:#000000
    classDef plain fill:#ffffff,stroke:#eb1b26,color:#000000

    FILE["File chosen by the user"]:::plain
    DWG["DWG"]:::grey
    DXF["DXF"]:::grey
    GLBF["GLB"]:::grey
    JSONF["JSON project"]:::grey

    CONV["Converter<br/>ODA via server"]:::plain
    PARSE["parseDxf<br/>segments + arcs"]:::dark
    WL["wallLines<br/>drop dims, text, swings"]:::dark
    HEAL["healGaps<br/>close loose ends"]:::dark
    RFL["roomsFromLines<br/>5 cm grid, free areas"]:::dark
    SHARE["shareWalls<br/>one wall thickness apart"]:::dark
    DOORS["addDoors<br/>quarter arcs to openings"]:::dark

    PGLB["parseGlb<br/>three.js loaders"]:::dark
    BFG["analyzeGlbBuilding<br/>triangles"]:::dark
    AB["analyzeBuilding"]:::brand
    PROP["addModelProp"]:::brand

    IE["parseEnvironmentText<br/>which kind of JSON?"]:::dark
    LABS["auraLabToPlan / statueLabToPlan"]:::dark
    PLAN["Plan in the store"]:::brand

    FILE --> DWG --> CONV --> DXF
    FILE --> DXF
    FILE --> GLBF
    FILE --> JSONF
    DXF --> PARSE --> WL --> HEAL --> RFL --> SHARE --> PLAN
    PARSE --> DOORS --> PLAN
    GLBF --> PGLB --> PROP --> PLAN
    GLBF --> BFG --> AB --> PLAN
    JSONF --> IE --> LABS --> PLAN
```

| Library | Functions we built | What it is for |
|---|---|---|
| `import/dxf.ts` | `parseDxf`, `bounds`, `toUnderlay`, `readCad`, `setUnderlay` | Parses ASCII DXF into 2D segments in metres centred on the origin; also returns arcs and the arc→segment ranges so door swings can be left out of walls. Underlay lives in memory only |
| `import/wallLines.ts` | `wallLines` | Picks lines that can bound rooms: drops dimension / text / hatch layers, door swings and leaves, and far strays |
| `import/healGaps.ts` | `healGaps` | Sloppy CAD: extends loose line ends to a clean corner, joins two ends facing each other, or extends an end to touch a line within `gap`. Input is not changed; it returns connector segments |
| `import/roomsFromLines.ts` | `roomsFromLines` | Draws wall lines on a 5 cm grid, closes door gaps, and every enclosed free area becomes a room |
| `import/shareWalls.ts` | `shareWalls` | Moves facing walls of neighbours so they are exactly one wall thickness apart |
| `import/doorsFromArcs.ts` | `addDoors` | A CAD door symbol (quarter arc) becomes a door opening on the nearest room wall |
| `import/drawData.ts` | `drawDataToDxf`, `mirrorFix` | The `cad-analyzer` service returns polyline and arc points without their plane, so mirrored items arrive with X negated. LINEs are the reference; each polyline / arc / circle is kept or mirrored back so it lands inside the drawing |
| `import/glb.ts` | `parseGlb`, `readGlbFile`, `normalize`, `toDataUrl`, `fromDataUrl`, `GlbImportError` | Reads a `.glb` for use as a model; only binary glTF is accepted because a `.gltf` pointing at other files cannot be stored inside a plan |
| `import/buildingFromGlb.ts` | `collectTriangles`, `analyzeGlbBuilding` | Collects every triangle in world metres (limit `MAX_BUILDING_BYTES = 64 MB`) and feeds the kernel's `analyzeBuilding` |
| `import/importEnvironment.ts` | `parseEnvironmentText`, `isPlan` | One entry point: works out which kind of JSON it is and returns a plan |
| `import/auraLab.ts` | `auraLabToPlan`, `planToAuraLab`, `isAuraLab`, `readFixtures` | Aura lab project ⇄ plan. The lab's building is a fixed 44 m × 26 m footprint; the whole file is kept in `plan.lighting.raw` |
| `import/statueLab.ts` | `statueLabToPlan`, `planToStatueLab`, `isStatueLab`, `extentOf` | Statue Lab file ⇄ plan. Room size is worked out from the layout: width = 2 × distance of side walls (12 m default), depth = 2 × back wall (4 m default) |
| `lab/labModel.ts`, `labEdits.ts`, `labDims.ts`, `ies.ts` | `readDoc`, `editLab`, `dimOf`, `levelBands`, `parseIES` | The Aura lab's logic moved out of its `index.html` into plain functions that edit `plan.lighting.raw`. Fixture field names stay the lab's own so the file still opens in the old lab |

**Third-party:** three.js `GLTFLoader`, `DRACOLoader`, `MeshoptDecoder` (parsing GLB).

### 5.5 Export — `export/*`

| Library | Functions | What it is for |
|---|---|---|
| `export/glb.ts` | `exportGlb(plan, name, {lights, lightMode})` | Builds one three.js scene from the same level meshes the viewer shows, stacks levels by height, adds lights, writes binary glTF with `GLTFExporter` |
| `export/lights.ts` | `buildExportLights`, `kelvinRgb`, constants `PREVIEW_LIGHT_SCALE = 0.01`, `LAB_CANDELA_PER_UNIT = 40`, `FIXTURE_BODY_COLOR = 0x111111` | Every fixture becomes real glTF light nodes (`KHR_lights_punctual`): `fixture_<id>` → `light_<id>` + `body`. Intensity in **candela**; `extras.holoforge.ratedCandela` is always the physical value. A switched-off fixture is still exported with intensity 0 |
| `export/orient.ts` | `aimQuat`, `modelQuat` | The rotation that takes "down" `(0, -1, 0)` to the fixture's aim; used by the gizmo and by the export |

**Light modes.** `preview` (default) multiplies plan fixtures by 0.01 so a viewer without camera exposure looks like this tool; `physical` writes real candela, for Unity HDRP / Blender. **Colour temperature:** `kelvinRgb` uses Tanner Helland's approximation, valid 1000 K – 40000 K. **Spot cone:** the half-angle is clamped to at most 89° (`MAX_HALF_ANGLE`; the code comment says glTF's outer cone is at most 90°).

### 5.6 Projects and server — `projects/*`, `server/*`

| Library | What it does | Notes |
|---|---|---|
| `projects/library.ts` | `Library`, `Backend` interface, `MemoryBackend`, `IndexedDbBackend`, `arrange`, `StaleError` | **Local-first.** Records live in the browser's IndexedDB behind a small `Backend` interface; the list reads only the light "meta" part so a long list does not load every plan |
| `projects/autosave.ts` | `Autosave` | Saves shortly after the person pauses. States: saved, unsaved, saving, error. A change during a save marks it dirty again and one more save follows; two saves never overlap |
| `projects/summary.ts`, `thumbnail.ts` | `summarize`, `drawThumbnail` | Room count, floor area, levels; a PNG data-URL top view for the project card |
| `server/api.ts` | `ApiClient`, `ApiError` | Every request carries a bearer token **or** the session cookie plus `X-CSRF-Token` on non-GET. Every failure becomes an `ApiError` with the server's code. Reads `ETag` |
| `server/session.ts` | `login`, `logout`, `loadSession`, `saveSession`, `defaultApiUrl` | API address is always `api/v1` next to the page (recomputed, never stored). Cookie is HttpOnly so the page keeps only the CSRF token |
| `server/serverBackend.ts` | `ServerBackend` | Implements the **same** `Backend` interface as IndexedDB, so every screen works unchanged on server or browser storage |

**Talks to.** `ApiClient` → `/api/v1` of `api-php` or `api`; `Library` → IndexedDB; `StaleError` is thrown on a 409 (someone saved in between) and drives the conflict dialog.

### 5.7 Dev-only helpers (run inside `npm run dev`)

| File | What it does | Source facts |
|---|---|---|
| `dwg-plugin.ts` | `POST /__dwg`: DWG → DXF | Requires header `X-HF: 1` (forces a CORS preflight so other sites cannot call it); max 50 MB; checks magic bytes `AC10`; uses `CAD_API_URL` (online) or the ODA File Converter on the PC (`ODA_PATH`) |
| `fbx-plugin.ts` | `POST /__fbx`: GLB → FBX | Same `X-HF` header; max 200 MB; checks magic `glTF`; uses `BLENDER_API_URL` + `BLENDER_API_KEY` (Railway) or local Blender (`BLENDER_PATH`); 180 s timeout; `HF_FBX_LIGHTS=none` leaves lights out |
| `dev-server/server.mjs` | Stand-in for the Laravel API on port 8787 | Same paths, JSON, status codes and revision rules as `docs/API_BUILDER.md`. Development only: in-memory tokens, plain-text passwords |

---

## 6. The servers

### 6.1 `apps/api-php` — the native PHP API (shared hosting)

**Role.** Plain PHP 8.1+ and MySQL / MariaDB, **no framework and no Composer**. It stores Environment Builder projects and nothing else. It exists so the live site can run on a normal host (Namecheap / XAMPP).

| Class | What we built it for |
|---|---|
| `App` | The routes; handler order is always *who is calling → may they → is the input valid → do it → answer*. `GET /capabilities` reports `features` (`exports: false`, `bake: false`, `dwg` only when the converter is configured) |
| `Auth` | Two ways in. **Browser:** server-side session cookie `hf_sid` (HttpOnly, SameSite=Lax, Secure on https) + CSRF token in `X-CSRF-Token` on every change. **Program:** bearer token stored only as a sha256 hash, expires, no CSRF needed. Passwords checked with `password_verify()` (bcrypt / argon2 only). Repeated failures trigger a cool-down. Workspace and user public ids are HMAC-derived |
| `Store` | Projects on MySQL. **Compare-and-set save:** the client says which revision it started from; the save succeeds only if that is still the head, otherwise **409** with the current revision. One checkpoint per 600 s by default, pruned to the newest 50 |
| `PlanGuard` | Defensive check before storing: right shape, sane sizes, no dangling references. Limits: 5000 rooms, 100000 vertices, 64 levels |
| `Codec` | Canonical JSON (same plan = same bytes = same hash) + gzip packing |
| `Db` | PDO wrapper: prepared statements only, exceptions on every error |
| `Request`, `Response` | Parse the call; every answer carries the same safety headers |
| `Ulid` | 48-bit ms timestamp + 80 random bits, Crockford base32: time-sortable public ids |
| `convertDwg()` (in `App`) | `POST /convert/dwg`: a signed-in user sends a `.dwg`; the server forwards it with `curl` to the Railway converter using a key that never reaches the browser; returns the DXF text |

**Talks to.** MySQL; the DWG converter (Railway); the web app.

**Source:** `apps/api-php/src/*.php`, `apps/api-php/README.md`, `docs/DEPLOY_XAMPP_NAMECHEAP.md` (referenced by `tools/make-deploy.mjs`).

### 6.2 `apps/api` — Laravel 12 (the full API)

**Third-party.**

| Package | Version | Used for |
|---|---|---|
| `laravel/framework` | ^12.0 | HTTP, queue, console, config |
| `laravel/sanctum` | ^4.3 | API tokens / session auth (`auth:sanctum` on the routes) |
| `laravel/horizon` | ^5.50 | Redis queue dashboard and workers (`php artisan horizon`) |
| `opis/json-schema` | ^2.6 | JSON Schema validation of scene documents in PHP |
| `phpunit/phpunit` | ^11.5.50 | Tests |

**Source:** `apps/api/composer.json`, `routes/api.php`, `docker-compose.yml`.

#### Libraries we wrote inside it

| Library | Functions / classes | What it is for |
|---|---|---|
| `Services/Scene/JsonPatch` | `apply($doc, $ops)` | RFC 6902 patch (add, remove, replace, move, copy, test). A fixture edit is a tiny patch such as `replace /fixtures/rows/12/8` |
| `Services/Scene/SceneCodec` | `canonicalJson`, `hash`, `pack`, `unpack`, `fixtureCount` | Canonical JSON, content hash, compression of scene payloads |
| `Services/Scene/SceneMigrator` | `version`, `toLatest`, `toV1` | The PHP twin of `packages/schema` migrate; `toV1` powers the `json_v1` export |
| `Services/Scene/SceneValidator` | `validate`, `semantic` | Same two layers as the TypeScript validator |
| `Services/Revisions/RevisionService` | `createProject`, `commitSnapshot`, `commitPatch`, `saveDraft`, `checkpointDraft`, `loadHead`, `loadRevision`, `history`, `restore` | The revision engine (see diagram below) |
| `Services/Revisions/RevisionSql` | SQL constants | Every statement the write and read paths run; **tests execute these exact strings against MySQL** |
| `Services/Builder/BuilderService` | `create`, `load`, `save`, `checkpoint`, `revisions`, `revision`, `restore`, `list`, `rename`, `duplicate` | Same compare-and-set model as `api-php/Store`, on the `DbGateway` |
| `Services/Builder/PlanGuard` | `check` | Same checks as the PHP-native one |
| `Services/Install/Installer` | `createOwner` | First-run: one owner + one workspace + membership in one transaction |
| `Support/DbGateway` (+ `LaravelDb`, `PdoDb`) | `transaction`, `select`, `selectOne`, `statement`, `insertGetId` | A thin SQL port: production uses Laravel's connection, tests and tools use PDO — the SQL that ships is what the tests run |
| `Support/Access` | `project`, `builderProject`, `workspace` | Role checks; **404 (not 403)** for non-members so ids cannot be probed |
| `Support/PartitionPlanner` | `ensureAhead`, `dropOlderThan` | Monthly RANGE partitions of `audit_events`; retention = drop a partition |
| `Support/SqlSplitter`, `Ulid` | `split`, `new` | Run a `.sql` file statement by statement; time-sortable public ids |
| `Jobs/RunExportJob` | `handle` | PHP makes `json` and `json_v1`; every other format goes to Redis (see 7.3) |
| `Http/Middleware/SetLocale` | `handle` | Language priority: `?lang=` > user's saved locale > `Accept-Language` > `en` |
| Commands | `hf:install`, `hf:password`, `hf:db:partitions` | Create the owner, reset a password (revokes all tokens), maintain partitions |

#### The revision engine

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','secondaryColor':'#cccccc','tertiaryColor':'#ffffff','fontFamily':'Poppins, sans-serif'}}}%%
flowchart TB
    classDef brand fill:#eb1b26,stroke:#a40e16,color:#ffffff
    classDef dark fill:#000000,stroke:#000000,color:#ffffff
    classDef grey fill:#cccccc,stroke:#000000,color:#000000
    classDef plain fill:#ffffff,stroke:#eb1b26,color:#000000

    A["Autosave: PUT draft"]:::plain
    D[("project_drafts<br/>ONE row, ops merged")]:::grey
    C["Checkpoint<br/>save / idle / import / restore"]:::brand
    L["Lock project row<br/>SELECT ... FOR UPDATE"]:::dark
    R[("project_revisions<br/>narrow rows")]:::grey
    P[("revision_payloads")]:::grey
    H[("project_heads<br/>newest full document")]:::grey

    A --> D --> C --> L
    L -->|"every 20th revision: full snapshot"| R
    L -->|"others: RFC 6902 patch"| R
    R --> P
    L --> H
    OPEN["Open project"]:::plain -->|"one PK lookup"| H
    READ["Read old revision"]:::plain -->|"replay at most 19 patches"| R
```

**Facts and sources**

| Fact | Value | Source |
|---|---|---|
| Snapshot frequency | every 20th revision (`SNAPSHOT_EVERY = 20`) | `RevisionService.php` |
| Draft size cap | `MAX_DRAFT_BYTES = 8,000,000` | `RevisionService.php` |
| Numbers per project | gap-free (row lock) | `RevisionService.php` header |
| Concurrency test | 8 processes × 25 commits → exactly 200 consecutive revisions | `docs/DATABASE.md` ("tested") |
| Database | MySQL 8.0 / 8.4, 22 tables, `DATETIME(3)` UTC, `utf8mb4_0900_ai_ci` | `docs/DATABASE.md` |
| Measured hot queries | Projects menu 0.09 ms; open project < 0.2 ms; history page 0.07 ms (warm buffer pool, 20,000 projects / 600,000 revisions) | `docs/DATABASE.md` ("measured") |

#### Rate limits on the routes

| Route | Limit | Source |
|---|---|---|
| `POST auth/login` | 10 / min | `routes/api.php` |
| Everything signed-in | 240 / min | `routes/api.php` |
| `PUT builder-projects/{id}` | 120 / min | `routes/api.php` |
| `POST …/projects/import` | 20 / min | `routes/api.php` |
| `POST …/assets` | 60 / min | `routes/api.php` |
| `POST …/exports` | 30 / min | `routes/api.php` |

#### Assets (content-addressed)

`AssetController` sniffs the real MIME type with `finfo` (never trusts the client header), answers **415** for anything not in `holoforge.asset_mimes`, stores bytes under `cas/<2>/<2>/<sha256>.<ext>`, so identical bytes are stored once, and serves them with `Cache-Control: private, max-age=31536000, immutable`. Visibility is checked per workspace in SQL. Limits: import 25 MB, asset 200 MB (`config/holoforge.php`).

### 6.3 Infrastructure libraries

| Piece | Version / setting | Used for | Source |
|---|---|---|---|
| MySQL | 8.4 | Primary database | `docker-compose.yml` |
| Redis | 7 (alpine), append-only, 512 MB, `noeviction` | Queue and the `hf:exports` stream | `docker-compose.yml` |
| PHP-FPM | 8.3 alpine; ext `pdo_mysql`, `zip`, `intl`, `opcache`, `pcntl`, `redis`; OPcache JIT tracing | Runs Laravel | `infra/php/Dockerfile` |
| Horizon container | `php artisan horizon` | Queue worker | `docker-compose.yml` |
| nginx | 1.27 alpine; body limit 210 MB; gzip | Web entry on `:8080` | `infra/nginx/default.conf` |
| Caddy | automatic HTTPS reverse proxy, HSTS | Production front | `infra/Caddyfile` |

---

## 7. How the libraries talk to each other

### 7.1 Two document families

The project has **two** kinds of saved document. Mixing them up is the easiest way to get confused.

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','secondaryColor':'#cccccc','tertiaryColor':'#ffffff','fontFamily':'Poppins, sans-serif'}}}%%
flowchart LR
    classDef brand fill:#eb1b26,stroke:#a40e16,color:#ffffff
    classDef dark fill:#000000,stroke:#000000,color:#ffffff
    classDef grey fill:#cccccc,stroke:#000000,color:#000000

    ENV["holoforge.environment/1<br/>the PLAN: rooms, levels, fixtures"]:::brand
    PRJ["holoforge.project/2<br/>the SCENE: fixture rows, materials"]:::dark

    ENV --- K["plan-kernel types"]:::grey
    ENV --- G1["PlanGuard (PHP, shape only)"]:::grey
    ENV --- BP["builder-projects routes"]:::grey

    PRJ --- S["schema package"]:::grey
    PRJ --- G2["SceneValidator + SceneMigrator (PHP)"]:::grey
    PRJ --- PR["projects / revisions / exports routes"]:::grey
```

**Source:** `packages/plan-kernel/src/model.ts` (`SCHEMA_ID`), `packages/schema/src/types.ts` (`SCHEMA_ID`), `apps/api/routes/api.php`.

### 7.2 Saving a project (autosave → server)

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','actorBkg':'#000000','actorTextColor':'#ffffff','actorBorder':'#000000','noteBkgColor':'#cccccc','noteTextColor':'#000000','signalColor':'#000000','fontFamily':'Poppins, sans-serif'}}}%%
sequenceDiagram
    autonumber
    participant UI as Tool or panel
    participant ST as Store (immer)
    participant K as plan-kernel
    participant AS as Autosave
    participant LB as Library
    participant SB as ServerBackend
    participant AC as ApiClient
    participant API as api-php or Laravel
    participant DB as MySQL

    UI->>ST: runEdit(kernel edit)
    ST->>K: edit(draft) e.g. createRoom
    K-->>ST: ok or issues (nothing written if issues)
    ST-->>AS: changed (patches recorded for undo)
    AS->>AS: wait until the person pauses
    AS->>LB: save(plan, base revision)
    LB->>SB: save
    SB->>AC: PUT builder-projects/{id}
    AC->>API: cookie + X-CSRF-Token (or Bearer)
    API->>API: Auth, ownership, PlanGuard.check
    API->>DB: compare-and-set on head revision
    alt still the head
        DB-->>API: new revision number
        API-->>AC: 200 + ETag
    else someone saved in between
        API-->>AC: 409 + current revision
        AC-->>SB: ApiError
        SB-->>AS: StaleError, conflict dialog
    end
```

**Source:** `ui/actions.ts`, `state/store.ts`, `projects/autosave.ts`, `projects/library.ts`, `server/serverBackend.ts`, `server/api.ts`, `apps/api-php/src/Store.php`, `BuilderService.php`.

### 7.3 Exporting

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','actorBkg':'#000000','actorTextColor':'#ffffff','actorBorder':'#000000','noteBkgColor':'#cccccc','noteTextColor':'#000000','signalColor':'#000000','fontFamily':'Poppins, sans-serif'}}}%%
sequenceDiagram
    autonumber
    participant W as Web: export/glb
    participant DEV as Vite plugin /__fbx
    participant BL as blender-convert (Railway)
    participant BP as Blender + script
    participant CT as ExportController
    participant Q as RunExportJob (Horizon)
    participant R as Redis hf:exports
    participant WK as Export worker (planned)

    Note over W,BP: Today, in development: GLB to FBX
    W->>W: exportGlb (kernel meshes + glTF lights)
    W->>DEV: POST GLB with X-HF header
    DEV->>BL: POST /api/convert/glb-to-fbx (Bearer key)
    BL->>BP: blender -b --python blender_glb_to_fbx.py
    BP->>BP: import GLB, write FBX, re-import, compare
    BP-->>BL: HF_REPORT line, exit code 0 or 3
    BL-->>DEV: FBX + X-HF-Report header (or 422 with report)
    DEV-->>W: FBX

    Note over CT,WK: Server queue path (contract in docs/EXPORT_WORKER.md)
    CT->>CT: insert export_jobs row, deduped by revision + format + options
    CT->>Q: dispatch RunExportJob
    alt json or json_v1
        Q->>Q: build in PHP, store as content-addressed asset
    else glb, glb_web, fbx, unity, hfpack
        Q->>R: XADD hf:exports (job, format)
        R-->>WK: worker reads (not implemented yet)
    end
```

**Source:** `apps/web/fbx-plugin.ts`, `workers/blender-convert/*`, `apps/api/app/Jobs/RunExportJob.php`, `docs/EXPORT_WORKER.md`, `README.md` ("workers/export … not implemented yet"), `docker-compose.yml` (export-worker block is commented out).

### 7.4 DWG into rooms

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#eb1b26','primaryTextColor':'#ffffff','primaryBorderColor':'#a40e16','lineColor':'#000000','actorBkg':'#000000','actorTextColor':'#ffffff','actorBorder':'#000000','noteBkgColor':'#cccccc','noteTextColor':'#000000','signalColor':'#000000','fontFamily':'Poppins, sans-serif'}}}%%
sequenceDiagram
    autonumber
    participant U as cadImportDialog
    participant AC as ApiClient.uploadText
    participant PHP as api-php /convert/dwg
    participant OD as dwg-convert (Railway, ODA)
    participant IM as dxf + wallLines + healGaps + roomsFromLines
    participant K as plan-kernel

    U->>AC: DWG file, unit, build rooms?
    AC->>PHP: POST application/octet-stream (cookie + CSRF)
    PHP->>PHP: check AC1 magic, size limit
    PHP->>OD: POST /api/convert/dwg-to-dxf (Bearer key)
    OD-->>PHP: DXF text
    PHP-->>AC: DXF text
    AC-->>IM: parseDxf
    IM->>IM: drop dimension layers, close gaps, find free areas
    IM->>K: createRoom, addDoors (openings)
    K-->>IM: issues for anything invalid
```

**Source:** `ui/cadImportDialog.ts`, `server/api.ts` (`uploadText`), `apps/api-php/src/App.php` (`convertDwg`), `workers/dwg-convert/README.md`, `import/*`.

---

## 8. The workers

### 8.1 `workers/blender-convert` — GLB → FBX

| Part | Responsible for | Facts |
|---|---|---|
| `app.py` | Flask app, `GET /health` | Started by `gunicorn app:app` |
| `convert_endpoint.py` | `POST /api/convert/glb-to-fbx?lights=none|keep` | `Authorization: Bearer <CONVERT_API_KEY>` (16+ characters, otherwise 503 — it never runs open); magic `glTF`; `CONVERT_MAX_MB` default 100; `CONVERT_TIMEOUT` default 180 s; **one conversion at a time** (a second request gets 503 "busy"); every request uses its own temporary folder, deleted afterwards |
| `blender_glb_to_fbx.py` | The Blender script | Import GLB → flatten `extras.holoforge` into `hf_<name>` custom properties (FBX properties are flat) → export FBX (`axis_forward=-Z`, `axis_up=Y`, embedded textures) → **re-import its own FBX and compare** fixture count, mesh count, and model size (sorted dimensions, 1 % tolerance) → print `HF_REPORT {json}`; exit 3 if the round trip does not match |
| `Dockerfile` | Image | Python 3.12 slim + Blender 4.5.11 (`BLENDER_VERSION` build arg); the build runs Blender once so a missing system library fails the build; `gunicorn --workers 1 --threads 4 --timeout 300` |

Status codes: 400 bad input, 401 wrong key, 413 too big, 422 round trip mismatch (with the report), 500 Blender failed, 503 not configured / busy, 504 timeout. Default `lights=none` in the endpoint and script (meshes and fixture empties only; light units do not survive FBX reliably); the dev plugin defaults to `keep`.

**Third-party:** Flask ≥ 3.0, gunicorn ≥ 22, Blender (`bpy`, `mathutils`).
**Source:** `workers/blender-convert/*`, `apps/web/fbx-plugin.ts`.

### 8.2 `workers/dwg-convert` — DWG → DXF

A Flask blueprint to drop into the existing Railway service: `POST /api/convert/dwg-to-dxf`, same key rule (`CONVERT_API_KEY`, 503 without it, 401 wrong). It runs the **ODA File Converter**, optionally under a virtual display (`ODA_USE_XVFB`, default 1); `CONVERT_MAX_MB` default 30, `CONVERT_TIMEOUT` default 120. Result: exact arcs, closed polylines and mirrored blocks.
**Source:** `workers/dwg-convert/README.md`, `convert_endpoint.py`.

### 8.3 `tools/` — command-line helpers

| Script | Used for |
|---|---|
| `tools/test-all.sh` (+ `.bat`) | Runs i18n check, schema tests, type-check and the PHP/MySQL suite |
| `tools/e2e.sh` | 49 checks over real HTTP: login, import, projects, revisions (409, 422), assets (415), a `json_v1` export through Redis → Horizon |
| `tools/dwg-to-dxf.mjs` | Convert DWG files from the command line (local ODA or online converter) |
| `tools/make-deploy.mjs` | Builds the web app and assembles the folder to upload to Namecheap; `config.php` is deliberately not copied |
| `tools/bootstrap-api.sh`, `configure-env.php`, `register-provider.php`, `db/apply.php`, `backup.sh`, `smoke.sh`, `build-schema.sh` | Install and maintenance |

---

## 9. Key numbers in one table

| Number | Value | Source file |
|---|---|---|
| Vertex merge tolerance | 0.01 m | `plan-kernel/src/model.ts` |
| Fixture row width | 13 numbers | `plan-kernel/src/fixtures.ts` |
| Light budget split | 75 % individual / rest clustered, 4 m cell | `plan-kernel/src/fixtures.ts` |
| Riser limit / Blondel / headroom | 0.18 m / 0.63 / 2.0 m | `plan-kernel/src/stairs.ts` |
| Player radius / height / eye | 0.28 / 1.75 / 1.65 m | `plan-kernel/src/walk.ts` |
| Walk sub-step | 1/240 s | `plan-kernel/src/walk.ts` |
| Max triangles for building import | 2,000,000 | `plan-kernel/src/building.ts` |
| Max GLB model in a plan | 4 MB | `plan-kernel/src/models.ts` |
| Max GLB for building read | 64 MB | `web/src/import/buildingFromGlb.ts` |
| Preview light scale | 0.01 | `web/src/export/lights.ts` |
| Real lights in viewer | shadows 6, shaped 4 | `web/src/views/view3d/fixtureScene.ts` |
| Snapshot every | 20 revisions | `api/app/Services/Revisions/RevisionService.php` |
| Draft cap | 8,000,000 bytes | `api/app/Services/Revisions/RevisionService.php` |
| Plan limits (PHP guard) | 5000 rooms, 100000 vertices, 64 levels | `api/app/Services/Builder/PlanGuard.php` |
| Plan stored whole, server cap | 8 MB | comment in `plan-kernel/src/models.ts` |
| Test counts (as written in the roadmap) | 159 kernel tests, 88 web tests | `docs/ROADMAP.md` ("Round of 14 Nov 2026") |

---

## 10. Things worth checking

These are observations from reading the files. They are not confirmed bugs.

1. **Secrets inside the zip.** `apps/web/.env` contains `CAD_API_KEY` and the live Railway URL; `apps/api/.env` contains an `APP_KEY`; `apps/api-php/config/config.php` exists next to `config.example.php` and holds the database settings and the `secret` used for workspace ids. `tools/make-deploy.mjs` says `config.php` must not travel in a zip. Rotate these before the archive is shared outside the team.
2. **Draco comment vs code.** The header of `import/glb.ts` says Draco files are refused, but the file imports `DRACOLoader` and `apps/web/public/draco/` ships the decoder. Check which is current.
3. **Two copies of the store and the 2D view.** `src/store.ts` + `src/planView.ts` (older) sit next to `src/state/store.ts` + `src/views/plan2d/planView.ts`. In the files I searched, only the old `planView.ts` imports the old `store.ts`; nothing else did. They look like leftovers.
4. **Export worker not built.** The `export-worker` service is commented out in `docker-compose.yml`, `workers/export/` only has a Python script copy, and `api-php` reports `exports: false`. The queue path in section 7.3 stops at Redis.
5. **Plan checks exist twice in PHP** (`api/app/Services/Builder/PlanGuard.php` and `api-php/src/PlanGuard.php`) and once in `dev-server/server.mjs` ("Same checks as PlanGuard.php"). Keep the three in step when a limit changes.
6. **Laravel front-end tooling is the skeleton default** (`apps/api/package.json`: Tailwind, axios, laravel-vite-plugin); the Holoforge client is `apps/web`.
7. **No external documentation links** are included, because the task rule is that every claim comes from the uploaded files; add official docs links per library if you want them in the final version.

---

## Appendix — brand reference used in this report

Taken from the Short Circuit brand guidelines page (`shortcircuit.company/SCbrand`).

| Item | Value |
|---|---|
| Primary Red | `#eb1b26` |
| Dark Red | `#a40e16` |
| Black / Grey / White | `#000000` / `#cccccc` / `#ffffff` |
| Headlines (EN) | Anton, normal weight, all caps |
| Body (EN) | Poppins Regular; subheadings Medium; small heads Light, caps |
| Arabic | IBM Plex Sans Arabic (headlines Bold, subheads Medium, body Normal) |
| Scale | Golden ratio ×1.618 |
| Logo | `https://shortcircuit.company/assets/img/logo.svg` (light) · `…/logo-dark.svg` (dark); width : height = 1 : 0.445 |
| Layout | content uses 80 % of the page width, 10 % margin each side |

In the diagrams: **red** = our libraries, **black** = web / runtime modules, **grey** = helpers and data, **white with red outline** = external services and actions.

<p align="center" style="font-family:'Poppins',sans-serif;font-weight:300;text-transform:uppercase;letter-spacing:.08em;">Short Circuit Company · Visual Identity Guidelines</p>

</div>
