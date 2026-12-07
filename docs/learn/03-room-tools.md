# Learn 03: Room tools, editing and undo

## Kernel (`packages/plan-kernel/src/edit.ts`)
Rule for every function: compute the new coordinates, check every room that uses them, and write only if all checks pass. A refused edit changes nothing, so it leaves no history step.
| Function | Does | Refuses when |
|---|---|---|
| `moveVertices(plan, Map)` / `moveVertex` | Moves corners | an affected room would cross itself, collapse, or a corner lands within 1 cm of another corner. Overlap is only a warning. |
| `setRoomSize(plan, id, w, d)` | Resizes a rectangular room, top-left corner fixed | not a rectangle, size <= 0 |
| `rectOf(plan, room)` | Width, depth and corner if the room is an axis-aligned rectangle | (returns null) |
| `removeRoom(plan, id)` | Deletes a room and the corners no other room uses | unknown room |

## Web
- **Undo/redo** (`state/store.ts`): `edit()` uses immer's `produceWithPatches`, so each step stores only the patches (what changed and how to reverse it). 200 steps are kept. A new edit clears redo. Opening a file clears history.
- **Snapping** (`tools/snap.ts`, pure and tested): an existing corner within 10 px first, then the grid (step = the current minor grid line). Shift locks to 45° from the last point. The Snap checkbox in the status bar turns it off. Corner lookup is a plain scan for now; the plan's R-tree (B4) arrives with placement in Step 4.
- **Tools** (`tools/*.ts`): a tool is an object with `move`, `click`, `key`, `overlay` and `card`. The plan view owns the pointer and keyboard and hands them to the active tool; the tool never touches three.js. The overlay (ghost, dots, length labels) is drawn on top of the plan and rebuilt only when the tool says so.
- **Room by size (R):** type width and depth in the card (Tab between them), move to see the ghost, click to place, or press Enter to place at the last position. The tool stays active.
- **Draw room (P):** click corners. Type digits to set the length of the next side, Enter to confirm it. Backspace removes the typed digit, then the last corner. Click the first corner or press Enter to close. A red dashed ghost means the outline is invalid right now.
- **Errors in plain words:** every kernel issue has a code, and `builder.issues.*` in the AR/EN catalogs holds the sentence.

## Try it
R, `5` Tab `3`, click twice; P, click four corners, Enter; V, click a room; change Width to `7`; drag nothing, type corner X values instead; set a corner so the outline crosses itself and read the message; Ctrl+Z twice; Delete.
