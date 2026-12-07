# Learn 08: Projects and the landing page

## What you get
Open the app: you land on **Your projects** (`#/`). Each card shows a thumbnail (top view of the first level), name, rooms, area, levels and when it was last edited. Click a card to open the editor (`#/p/<id>`). **Projects** (top left of the editor) takes you back.

## Saving
- **Autosave:** about 0.8 s after you stop changing something, the project is saved. The chip next to the name shows *Saved / Not saved yet / Saving… / Could not save*. Ctrl+S (or the Save button) saves immediately. Leaving the editor saves first. Closing the tab with unsaved changes asks for confirmation.
- **Where:** in this browser (IndexedDB, database `holoforge`). Two stores: `records` (the whole plan) and `meta` (name, dates, summary, thumbnail), written in one transaction. The projects list reads only `meta`, so a long list stays fast.
- **If the browser blocks storage** (private mode), projects live in memory and the page says so: export JSON to keep your work.
- **Earlier draft:** the single local draft of Steps 2 to 7 is moved into the list once, as a project.

## Files (`apps/web/src/projects/`, `views/landing/`)
| File | Job |
|---|---|
| `summary.ts` | rooms, floor area, levels of a plan |
| `library.ts` | `Library` (list/sort/search, create, save, rename, duplicate, remove) over a `Backend`: `IndexedDbBackend`, `MemoryBackend` (tests, fallback) |
| `autosave.ts` | the save timer and state machine: one save at a time; a change during a save triggers one more save; a failed save keeps the change and can be retried |
| `thumbnail.ts` | draws the small picture with the 2D canvas (walls from the kernel's `wallRegion`, floor colours from finishes) |
| `landing.ts` | the page: cards, search, sort, dialogs, per-card menu |
| `ui/modal.ts` | name and confirm dialogs on `<dialog>` |

## Moving to a server later
`Library` only talks to the `Backend` interface (`listMeta`, `get`, `put`, `remove`). A `ServerBackend` that calls the endpoints in `docs/API_ENVIRONMENTS.md` replaces `IndexedDbBackend` (or sits in front of it for offline use) without changing any screen.

## Try it
Open the app, New environment, name it, press R and place a room, press Projects: the card appears with a thumbnail. Reload the page: it is still there. Card menu: Rename, Duplicate, Export JSON, Delete. Import JSON takes a file you exported. Switch to Arabic and dark/light on the page.
