# Vehicle exploration and road race — Codex

Updated 2026-11-29. Supersedes the camera-only flight and airborne ring race.

## Delivered modes

- **Walk:** eye-level camera, basic building-footprint collision and model-bound constraints.
- **Helicopter:** visible cockpit/fuselage, skids, tail, animated main and tail rotors. W/S forward/back, A/D yaw, Q/E altitude, Shift boost. Acceleration eases in and release decays to hover. Smooth third-person chase camera.
- **Jet:** visible swept wings, canopy, fins and exhausts. Continuous forward speed, W/S throttle, A/D turn with visual banking, up/down pitch, Q/E altitude, Shift boost. Separate flight motion from helicopter, smooth chase camera. Ground/building collision or leaving the supported local flight boundary stops flight; Restart resets it.
- **Road race:** visible car/wheels with chase camera, W/up accelerate, S/down brake, A/D constrained lane steering. Steering assist follows connected road geometry, including bends/elevations. Course preserves one-way direction, excludes footpaths/tunnels, and never joins disconnected road endpoints. Checkpoints every 80 m plus finish, distance/speed/timer HUD and Restart. This replaces the previous airborne course; there is no longer an air race in this version.
- Exit/Escape restore orbit view. Dialogs pause movement; blur clears held controls. Pointer buttons support movement without a keyboard.

## Model detail

Neighborhood models up to 2,500 input buildings preserve available footprint corners instead of replacing ordinary buildings with rectangular prototypes. Larger models retain instancing. Procedural close-range details remain visible in exploration modes. No claim of surveyed roofs, facades, height or tree accuracy is made.

## Files

Core: `src/scene/explore.ts`, `playerMotion.ts`, `playerVehicles.ts`, `raceRoute.ts`; integration: `CityScene.ts`, `buildCity.ts`, `src/main.ts`, `src/style.css`, `openstreetmap/index.html`. Tests: `tests/explore.test.ts`, `tests/raceRoute.test.ts`.

## Validation

- Full suite: **77/77 tests pass across 16 files**.
- Production build and TypeScript checking pass. Existing ineffective dynamic-import warning remains.
- Tests cover hover decay, jet movement/bank/pitch, braking, named vehicle animation parts, lifecycle/camera restoration, synthetic road-race completion, unavailable course, connected routes, one-way constraints and exclusion of disconnected roads.
- Browser: inspected visible helicopter, jet and car chase views; helicopter acceleration reached 60 km/h. Actual Bhimdatta road course generated 947 m with 12 checkpoints; driving reached 164 m and passed two checkpoints. Full real-course completion has not been verified; mobile hardware performance remains unverified.

## Remaining limitations and integration

Vehicles are locally authored procedural low-poly models. Flight dynamics are arcade approximations, not a helicopter/jet simulator. Jet camera steering is heading-following; no cockpit view or sound. Race uses road-following assist, not free car physics: no suspension, tire friction, opponents or vehicle collisions. Camera occlusion by nearby buildings is not solved, so tight streets can obstruct the chase camera. The road route can finish at a dead end and cannot extend beyond the loaded model. Checkpoint course generation is local and does not represent a real-world race.

Muse/Copilot: preserve UI additions if syncing another checkout, especially `src/main.ts`. Data tools and Nepal assets were not edited for this delivery. The original UI assignment ownership is subordinate to the owner's subsequent request for these interactions.
