# 11 · Levels, stairs, sun, IES and fixtures (the kernel part)

Everything here is pure TypeScript in `packages/plan-kernel/src`: no screen, no three.js. Tests: `test/levels-stairs.test.ts`, `test/sun-ies-fixtures.test.ts`. Run `npm test -w packages/plan-kernel`.

## Levels (`levels.ts`)
A level stores only its height. Its floor height is the sum of the levels below (`levelElevation`), so changing a height moves everything above and nothing can disagree. `addLevelAbove({ copyFootprint })` copies the rooms of the top level using the SAME corner ids, so the walls line up and moving a corner moves both floors.

## Stairs (`stairs.ts`)
- Steps: `n = ceil(H / 0.18)`, riser `r = H / n`, tread `g = 0.63 - 2r` clamped to 0.25 to 0.32 (Blondel's comfort rule). Example H = 3.2 m: 18 risers of 17.8 cm and 27.4 cm treads.
- The last riser is the upper floor, so a flight has `n - 1` treads. Each tread is a solid box from the lower floor up to its top: the mesh and the walking collision read the SAME boxes.
- L and U stairs split the risers half and half around a landing; `turn` chooses left or right.
- **Headroom:** a tread needs 2.0 m (plus a 10 cm margin) up to the underside of the slab above. Treads without it lie under the opening. The opening is one polygon (union of those treads) used three times: cut from the upper floor, from the lower ceiling, and from the walking supports. `stairHoles(plan, level, 'floor'|'ceiling')`.
- `grep -r "INVARIANT" packages/plan-kernel/src/stairs.ts` lists S1 to S3, each tested.

## Walking (`walk.ts`)
- `buildBuildingWorld` puts every level in one world at its true height.
- Standing: `groundAt` returns the highest support at or below the feet plus `stepUp` (0.4 m): the ground, an upper floor (minus openings) or a step top. A step taller than `stepUp` above the feet is treated as a wall.
- Climbing rises at 4 m/s toward the support (smooth, not a teleport); descending follows at 6 m/s up to 45 cm, more is a fall.
- Head: `ceilingAt(world, x, z, y)` ignores ceilings below the feet and ceilings with an opening above you, so you walk up through the stairwell.
- `spawnState` chooses where you begin: a picked room, the saved `plan.start`, or the first room; an L-shaped room whose centre is outside still gets a point inside it (`interiorPoint`).

## Sun (`environment.ts`)
East-North-Up sun vector from declination and hour angle; plan rotation by `north`. Colours and intensities from the sun height (twilight from -6 to 12 degrees). This is a design preview, accurate to about a degree, not an almanac.

## IES (`ies.ts`)
LM-63 text to a table `cd[horizontal][vertical]`; averaged to one profile by angle; beam = full angle at 50% of peak, field = at 10%. The viewer uses beam and field for the cone and soft edge; the table is kept in the plan so the project is self-contained.

## Fixtures (`fixtures.ts`)
One row of 13 numbers per fixture; a short list of types; groups. **Why it is fast:** rows are plain numbers (undo patches are a few bytes), one instanced mesh per type (one draw call per type), and `lightSources` creates a fixed number of real lights: the nearest ones individually, the rest merged by 4 m cells with their intensities added, so the total light stays right while the cost stays constant. Test: 400 fixtures with a budget of 16 give at most 16 lights; with a budget of 200 the sum of candela equals 400 times one fixture.

## Exercises
1. Change `MAX_RISER` to 0.16 and run the tests: which fail and why?
2. A 2.6 m high level: how many treads, and how long is the opening?
3. Make a U stair turn right in a room only 3 m deep: what does `checkStair` say?
