# Learn 05: Placing rooms (move, attach, divide)

## Kernel: `packages/plan-kernel/src/place.ts`
| Function | Does |
|---|---|
| `translateRoom` | Moves one room rigidly. Corners shared with another room are copied first, so only this room moves. Overlap is a warning. |
| `moveRooms(ids, dx, dz)` | Hand move. A moved room that was attached becomes free (its constraint would pull it back); rooms attached to it follow. |
| `setAttach(roomId, {room, side, align, offset, gap})` | Attaches a room. `side` = where it sits relative to the target (top = smaller z). `align` start/center/end slides it along the shared side, `offset` shifts it further. `gap: 'wall'` = exactly one wall thickness and follows it; a number is a fixed gap. Refuses loops (A to B to A). |
| `resolveAttachments(levelId)` | Re-applies every attachment, targets first (sorted by chain depth), so a chain of attached rooms settles in one pass. Running it twice changes nothing (tested). |
| `setWallThickness` | Sets the thickness and resolves attachments, so rooms with `gap: 'wall'` move apart or together. |
| `divideRoom(roomId, axis, at)` | Cuts a room with a straight wall at x = at (`'x'`) or z = at (`'z'`). Removes one wall thickness around the line using Clipper intersections with two boxes; every resulting piece becomes a room (a concave room can give 3 or more). Refuses a line that misses the room. |

Rounding fix found on the way: `snapMm` now uses `Math.round(v * 1000) / 1000`, so 6 + 0.1 is exactly 6.1 and not 6.1000000000000005.

## Web
- **Drag** (select tool): press on a room and move. The first room's top-left corner snaps (grid, or another room's corner; the moving rooms' own corners are ignored so a room cannot snap to itself). A red ghost shows where it will land; release to commit. One undo step.
- **Nudge:** arrow keys move the selection 0.1 m; Shift 1 m; Alt 0.01 m.
- **Attach tool (A):** click the room to move, then the room to attach it to. The side is chosen from where the first room already is (`sideOf`, tested). The card sets alignment and whether the gap follows wall thickness. In the inspector every part (target side, alignment, offset, gap) stays editable, and Detach frees the room.
- **Divide tool (C):** hover a room, a ghost shows the wall; Tab switches vertical and horizontal; click to cut.
- **Wall thickness** in the inspector now goes through `setWallThickness`, so attached rooms follow it live.

## Try it
Load the sample plan. Drag the Meeting room, then Ctrl+Z. Arrow keys nudge it. Press A, click the Lobby then the Corridor: it snaps below with 0.2 m. Press Esc, set Wall thickness to 0.5: the Lobby moves to keep one wall. Press C, hover the Office, Tab to switch direction, click.
