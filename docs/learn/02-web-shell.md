# Learn 02: Web shell and the 2D plan view

Package `apps/web` (Vite + TypeScript + three.js). Run: `npm run dev -w apps/web`.

## Files, in reading order
| File | Job |
|---|---|
| `src/units.ts` | `formatLength` and `parseLength`. The plan stores metres; the unit only changes how numbers are written and read. Accepts Arabic digits, comma decimals and a suffix ("30 cm" in a metre field). |
| `src/i18n.ts` | Looks up `builder.*` keys in the shared AR/EN catalogs (`packages/i18n`), with `{name}` placeholders and ICU plurals. |
| `src/state/store.ts` | The state object and `edit(fn)`. `edit` uses immer, so the old plan is never changed in place: this is what Step 3 turns into undo/redo patches. |
| `src/views/plan2d/viewTransform.ts` | Camera maths on plain numbers: world to screen, zoom at cursor, pan, fit, grid spacing. Fully unit tested. |
| `src/views/plan2d/planView.ts` | three.js orthographic canvas: grid, rooms, wall band, selection; HTML label layer; pointer and keyboard. |
| `src/ui/*` | Top bar, tool bar, drawer, inspector, status strip, form fields. Plain DOM helpers, no framework. |
| `src/app.ts` | Wires everything, applies language and theme to `<html>`, saves a local draft. |
| `src/styles.css` | SC brand tokens (colours, fonts, golden-ratio sizes) in one place. |

## How it stays fast
- **Render on demand:** a frame is drawn only after something changed (`invalidate()` with `requestAnimationFrame`). Idle cost is zero.
- **Camera is numbers:** pan and zoom change four numbers; the grid is rebuilt only for the visible area and only when the view changes.
- **Labels are repositioned, not rebuilt:** CSS transforms per frame; labels too small to read are hidden.
- **Honest limit:** the scene is rebuilt whole on each edit. That is fine for tens of rooms; Step 5 replaces it with dirty-room rebuilds in a worker, as the plan says.

## Try it (what to click)
1. Load sample plan. 2. Click "Office": 4 red edge lengths and the room fields appear. 3. Change Clear height to `2.7`, then `270 cm` (unit suffix works). 4. Press Esc: Wall thickness `0.4` and watch the walls thicken. 5. Bottom right: unit `cm`. 6. Top bar: العربية, then the sun/moon. 7. Export, then Import. 8. Space + drag or right-drag pans, wheel zooms at the cursor, `F` fits.
