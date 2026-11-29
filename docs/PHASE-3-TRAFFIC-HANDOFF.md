# Phase 3 traffic foundation — Codex

Implemented 2026-11-29. This completes the driving-side code integration, not the full Phase 3 acceptance gate.

## Changes

- `src/scene/trafficSide.ts`: converts the lane template into a path-relative offset using the selected driving side and vehicle travel direction.
- `src/scene/traffic.ts`: accepts a driving-side constructor argument (default right for compatibility) and uses it for vehicle placement. Lane offsets are mirrored for left driving. Pedestrians and trains keep their existing placement.
- `src/scene/CityScene.ts`: supplies `ACTIVE_REGION.drivingSide` when constructing traffic. This requires no changes to Muse's region/config files; selecting a left-driving Bhimdatta profile enables the behavior automatically.
- `tests/trafficSide.test.ts`: checks positions against the actual `pointAt` geometry for north/east paths and both travel directions, plus signed offsets across a one-way carriageway.

## Validation

- `npm test`: 65/65 tests pass across 14 files.
- `npm run build`: passes, including TypeScript checking. Existing ineffective dynamic-import warning for `src/data/cache.ts` remains.
- No browser visual confirmation performed in this delivery. Geometry tests verify side placement; they do not verify junction animation visually.

## Dependencies and remaining work

Muse should select `BHIMDATTA_REGION` with `drivingSide: 'left'`. At implementation time the active profile remained `LEGACY_REGION`, so the current startup still uses right driving.

After profile selection, visually inspect opposite-direction traffic, one-way roads, junction transitions and headlights. The profile is application-wide, so switching to a Vietnam snapshot while Bhimdatta is active still uses the active profile's drive side. Per-snapshot region selection is a later integration decision; it is not inferred from coordinates here.

Traffic counts, vehicle mix, rush-hour curves, speeds, building style and landscape are unchanged. Local calibration needs evidence. Phase 3 remains partial until visual checks and the remaining local appearance work are complete.

Muse and Copilot files were not edited. Codex owns the traffic implementation files listed above.
