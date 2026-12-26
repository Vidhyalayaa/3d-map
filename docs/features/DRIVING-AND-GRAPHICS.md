# Free driving and nearby graphics

Implemented by Codex, 2026-11-29.

## Driving

Road-following steering assist has been removed. A fixed 120 Hz arcade bicycle model integrates world velocity, speed-dependent steering, acceleration, brake/reverse, drag, lateral grip and slip. Space applies the handbrake and reduces lateral grip; off-road surfaces reduce grip and top speed. Collision sub-sampling tests building footprints and the selected model boundary to prevent skipping through thin obstacles. The route remains a guide, not a movement constraint. Gates must be visited in order with the player's actual position.

Controls: W/up accelerate, S/down brake then reverse, A/D or left/right steer, Space handbrake, Restart reset, Escape exit. Pointer buttons offer the same controls. Direction and distance in the HUD point toward the next gate. A short camera obstruction check reduces wall clipping.

This is an arcade approximation. It does not contain GTA's full vehicle/suspension system, deformable cars, dynamic traffic collisions, or a measured terrain surface. The selected map bounds remain the driving boundary. Bridges follow nearby mapped road elevation; full wheel-by-wheel suspension and bridge collision are not implemented.

## Graphics residency

Static meshes and instances are partitioned into 100 m cells, preserving building IDs, materials, transforms and instance shader attributes. Driving/walking generally renders cells within 220 m and decorative details within 80 m; hysteresis reduces popping and aircraft range expands with altitude. Fog softens the distance transition. Offscreen frustum culling remains enabled. Distant inactive cell GPU buffers are released after five seconds; retained CPU arrays allow the buffers to upload again when the cell is revisited. Dynamic lamp references are preserved. Nearby vehicles and pedestrians are packed into their rendered instance buffers; simulation continues outside the local view.

Overview deliberately displays the entire selected model. This delivery controls GPU residency and draw work; source map data and CPU geometry for the selected bbox are still fetched/built upfront. It is not network tile streaming or lazy CPU geometry generation. Those require an incremental data/worker cache pipeline. GLB export explicitly includes hidden distance-culled geometry so export still contains the complete selected model.

## Verification

- Full suite: **94/94 tests pass in 19 files**, using two workers and a 30-second timeout on the loaded laptop.
- Production build and TypeScript checking pass; existing ineffective dynamic-import warning remains.
- Physics tests cover frame-rate equivalence, free steering, braking/reverse, low-grip/handbrake response, and narrow-wall collision.
- Spatial tests cover triangle/attribute/material preservation, instanced building IDs/matrices/colors, nearby visibility, buffer eviction/re-entry and lamp identity.
- Browser: accelerated to 63 km/h, steered from 93 to 148 degrees and off the guide route, passed one real course checkpoint, and handbraked to 0 km/h.
- Browser diagnostics on the same selected area: overview 767 active cells / 784 GPU geometries; driving near the spawn 184 cells / 260 GPU geometries. Counts change with position and visibility. These are residency counts, not FPS or VRAM-byte measurements.

Files: `src/scene/carPhysics.ts`, `spatialGraphics.ts`, `explore.ts`, `CityScene.ts`, `traffic.ts`, `src/main.ts`, `openstreetmap/index.html`, and physics/spatial tests. Development-only canvas data attributes expose active cell and geometry counts for inspection.
