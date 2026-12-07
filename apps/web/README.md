# Holoforge web (Environment Builder) – Step 2

The first thing you can SEE. It uses `packages/plan-kernel` directly (no server needed) and the Short Circuit brand
(https://shortcircuit.company/SCbrand): red #eb1b26 / #a40e16, Anton + Poppins, IBM Plex Sans Arabic, logo ratio 1:0.445.

## Run it (Windows: Git Bash or PowerShell, from the project root `C:\xampp2\htdocs\holoforge`)

```bash
npm install            # once; installs the web app and links the kernel + i18n packages
npm run dev:web        # starts Vite and opens http://localhost:5173
```

Other commands: `npm run build:web` (typecheck + production build in apps/web/dist), `cd packages/plan-kernel && npx vitest run` (kernel tests).
Needs internet in the browser for the Google fonts and the SC logo (the logo falls back to a text wordmark if it cannot load).
The Laravel API / Docker is NOT needed for this step.

## What to try

| Do this | You see |
| --- | --- |
| Click **Load sample plan** | 4 rooms built by the kernel (office, meeting room, corridor, L-shaped lobby) with walls |
| Click a room (plan or list) | Red outline, length badges on each edge, Inspector with area, perimeter, width × depth |
| Edit **Clear height**, names (EN/AR), **Wall thickness**, level height, slab | Values change live; every dimension takes a typed number in the unit chosen at the bottom (m / cm / mm) |
| Press **R**, type width, Tab, depth, move the mouse, click | Ghost rectangle follows the mouse, room is created through the kernel (overlap shows a warning) |
| Mouse wheel / drag empty space / right-drag / Space+drag | Zoom around the cursor / pan |
| **F** or the fit button | Frames all rooms |
| **العربية** button | Panels mirror right-to-left, plan does not mirror |
| Sun button | Dark / light theme (logo switches to the right version) |

Keys: V select · R room by size · F fit · Esc back to select.

## Not yet (grey buttons, by design)

Undo/redo and autosave (immer patches, E1) · draw room (P) · editing room width/depth/corners (needs `moveVertex`) ·
3D / Walk / VR (E3, E7, E9) · stairs and levels (E4) · doors, windows, GLB (E5) · export and publish (E8; export formats listed in the plan are kept).
The plan view is Canvas 2D for now; three.js arrives with the 3D mode in E3 and takes over the plan view then.

## Files

```
src/main.ts      builds the layout (top bar, tools, drawer, inspector, status) and wires it to the store
src/store.ts     UI state + thin calls into plan-kernel (createRoomFromSize, createRoom, VertexIndex)
src/planView.ts  the canvas: grid, walls preview, rooms, labels, pan/zoom, picking, ghost
src/i18n.ts      EN/AR lookup over packages/i18n (new "builder" section)
src/styles.css   SC brand tokens, dark/light themes, RTL-safe layout
```
