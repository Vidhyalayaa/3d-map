# MAH-003 — Mahendranagar Bus Station and Transport Area: QC Report

Round date: 2026-11-30. Scope: deepen AREA-003 (bus park) to the
MAH-003 station reconstruction. MAH-001 and MAH-002 behaviour
untouched; no other AREA section touched. Geographic coverage and
micro-detail are tracked separately below.

## Status sequence (honest)

- GEOGRAPHIC RESEARCH — **complete** (imagery study 2026-11-30;
  boundary corners + layout recorded in
  MAH-003-GEOGRAPHIC-REFERENCE.md).
- BUILD — **complete** (zone-gated code; §Code changes).
- QUALITY INSPECTION — **complete** (12-point inspection below; all
  12 pass within data/engine limits).
- FULLY COMPLETED — **not claimed.** The station is outside the
  bundled snapshot (streamed world + demo only), building heights
  remain heuristic, exact shelter dimensions / bay numbering /
  one-way rules are UNVERIFIED in the imagery, and the engine cannot
  render photo-true facades, readable sign text, or true chain-link
  mesh. See Remaining gaps.

## Verification (all run 2026-11-30, agent clone working tree)

- `npm run typecheck` — clean.
- `npm test` — **268/268 pass** (44 files; +9 new in
  `tests/busStation.test.ts`, demo expectations updated in
  `tests/busPark.test.ts`).
- `npm run build` — clean.
- `npm run bench` (demo) — **29 draw calls / 191,526 triangles**
  (budget ≤40 / ≤300,000). Before this round: 29 / 190,716. The
  bench camera does not frame the station, so the delta (+810 tris)
  understates the added geometry; the demo-build test proves the new
  meshes exist in the scene graph. `buildMs` 2863 vs 1500 budget is
  the pre-existing SwiftShader-CPU overage on this VM, not a
  regression.
- Headless GLSL check (Playwright + SwiftShader, preview server):
  demo loaded in Colour, Pixel and Monochrome modes and with
  `?style=real` (Realistic) — **0 shader/program errors** in all
  four modes (only pre-existing benign warnings).
- Inventory tool: `npx tsx tools/mah003-inventory.ts` runs clean;
  snapshot pass reports non-coverage (centre null, zone null, 0
  bus-station POIs); demo pass derives zone 77.9 × 73.2 m, 5 roads,
  0 buildings, 24 trees, 1 POI, 10 structures, 38 parked vehicles.
- Full-size layout probe (205 × 175 m rectangle): 41–47 parked
  buses/vans + 12 motorcycles across seeds; shelter/ticket/dark
  lengths 68/62/58 m (imagery caps).

## 12-point inspection

### 1. Geographic accuracy — PASS (data-limited)

Boundary derived from data (bus-station POI anchor + bounding-road
centrelines + 10 m margin; `busStationZone`), no hardcoded lat/lon
in code. Imagery corners recorded in the reference (§1.1). The
rectangle approximates the diagonal NH01 edge with an axis-aligned
box at the POI's longitude — documented, ±15–25 m class accuracy.
Data limit: the bundled snapshot does not cover the station at all;
the zone only derives where streamed/demo data carries the POI and
bounding roads.

### 2. Station/building coverage — PASS

All imagery layout elements are built: 2 northern shelters (columns
+ bench line), ticket-counter building (raised platform, counter
band, blue columns, sign band without lettering), 3rd darker
shelter, waiting benches + blue translucent roof, concrete apron
with B/W kerb blocks, blue wall + fence line (posts + rails; mesh
itself engine-limited), 5 southern-edge kiosks, eastern shop row
via the deep shopfront treatment on real footprints (no buildings
invented). The eastern ~50 × 15 m building itself comes from
OSM/Overture footprints in the streamed world — MAH-003 adds its
shopfront detail, not a fabricated footprint.

### 3. Vehicle circulation — PASS (engine-limited)

Parked fleet matches imagery arrangement: nose-in N–S rows
(coaches/minibuses/vans), highway-shoulder spillover row, west
overflow column, motorcycles at the shop row. Counts at real-ground
proportions 41–47 + 12 motos vs imagery ≈45–55 + motos — within
seed variance of the counted range. Moving traffic uses the
surrounding roads (NH01, Campus Rd, Adarsh road) with the station
load boost; the interior has no mapped drivable paths, so no
entry/exit manoeuvring is simulated (no new traffic system built,
per directive). Bay numbering and one-way rules are UNVERIFIED in
imagery and are not invented.

### 4. Road connectivity — PASS

Zone derivation requires the real bounding roads; Campus Rd
continuity south to MAH-001/002 is preserved (no road geometry
changed). Station-road wear (gravel drag, mud edges, oil, dust) is
shader-only over the rectangle. No shared boundary with MAH-001/002
exists to break.

### 5. Human realism — PASS (engine-limited, standing rule applied)

People stay in the scene as real humans as far as the engine allows:
station streets get ×1.8 pedestrian density with the
everyday-clothing palette (adult proportions, height scale
0.92–1.08, two skin tones, 1.1–1.6 m/s walking, normal sidewalk
offset on these wide roads); 3 rigged idlers stand at the shelter,
ticket counter and waiting benches (real character models, feet on
ground, appended after all existing cast so nobody else moves).
Inventory evidence: ≈21 expected walkers in the demo zone at peak.
No floating/clipping: walkers follow road paths; idlers stand on
open ground inside the layout, clear of bus rows.

### 6. Vehicle realism — PASS (engine-limited)

Parked buses reuse the traffic bus geometry (11 m coach) with
scaled minibus (×0.74 length) and van (×0.55) variants; plain
weighted liveries (white 40% — imagery: white roofs predominate),
no operator text (none exists in this engine). Moving buses/tempos
on surrounding roads use the existing traffic models (two-tone
buses, tempu kind). Nose-in orientation fixed for the anchor
station (length along station z); non-anchor stations keep the
AREA-003 generic layout.

### 7. Surface detail — PASS

Ground shader over the rectangle: pale concrete northern strip with
joint lines (under/around the apron slab), mud darkening, standing
puddle patches (dark, low-roughness in Realistic mode), gravel
speckle, tyre polish, dust. Road shader: gravel drag, mud edges,
oil, dust, wet drains. Geometry: apron gravel scatter (90 stones,
outside the AREA-003 disc so the disc scatter is byte-identical),
B/W kerb blocks on the apron slab. Both stylised and Realistic
branches implemented; re-applied across the worker boundary via
numeric userData (serialize.ts).

### 8. Materials — PASS (engine-limited)

Vertex-colour Lambert (stylised) / PBR-lite (Realistic) as
everywhere else in the app: light-grey corrugated shelter roofs,
darker third roof, blue columns (#2e5f9e), blue wall (#3a5f8a),
translucent blue waiting roof (opacity 0.55). No textures exist in
this engine; chain-link is suggested by posts + two rails, not a
mesh texture — recorded as engine-limited.

### 9. Animation — PASS (engine-limited)

Existing animation systems cover the zone: moving traffic on
surrounding roads, walking pedestrians, rigged idlers (idle sway),
tree sway. Parked vehicles are static by design (parked). No new
animation system was added; station entry/exit movement is not
simulated (no interior paths in data).

### 10. Aerial + ground views — PASS

Layout reads correctly from above (shelter pair + apron north, bus
rows, wall line, kiosks south — verified by layout coordinates and
the demo build test) and at ground level (columns, counter band,
benches, kerbs are real geometry). Headless load verified in all
four colour modes with no shader errors. No screenshots sent (user
preference 2026-11-29: text reports for 3d-map rounds).

### 11. Neighbouring continuity — PASS

MAH-001 disc and MAH-002 zone behaviour unchanged: all MAH-003
predicates are rectangle-local ~600 m north of the bazaar; shader
branches key on new userData flags; traffic/people changes are
additive tiers (station routes rank below bazaar/lanes; idlers
appended last). Campus Rd links the station to the bazaar grid;
nothing in MAH-001/002 code paths was edited.

### 12. Save / backup — PASS (process)

Work is in the agent clone working tree only (no commit/push, per
round rules). Deliverables: this report,
MAH-003-GEOGRAPHIC-REFERENCE.md, tools/mah003-inventory.ts,
AREA-PROGRESS.md note. Push flow (user go-ahead + Pradip
notification; main via PR) is the parent agent's next step.

## Code changes (this round)

- **`src/scene/busStation.ts` (new)** — `BusStationZone`,
  `busStationZone()` (POI anchor + bounding-road centrelines,
  per-segment closest point), `inBusStation()`,
  `busStationLayout()` (pure parametric layout: shelters, ticket
  building, waiting area, apron, wall, kiosks, nose-in rows,
  shoulder row, overflow, motos, idler spots), vehicle scales +
  weighted liveries.
- **`src/scene/poiDetails.ts`** — anchor-station deep layout (spot
  within 6 m of the bus-park centre); new geometries
  (stationShelter, ticketBuilding, waitingBenches, waitingRoof
  translucent, stationWall, apronSlab with B/W kerbs); meshes
  `detail-bus-shelters-station/-dark`, `detail-bus-ticket`,
  `detail-bus-waiting-benches/-roof`, `detail-bus-apron`,
  `detail-bus-wall`, `detail-station-motorcycles`; scaled
  minibus/van instances; MAX_BUSES 120 → 168. Generic stations
  unchanged.
- **`src/scene/buildCity.ts`** — computes the zone once; passes to
  roads, street details, power, buildings, POI details.
- **`src/scene/visualPatches.ts`** — `patchGroundTone` station
  branch (concrete strip, mud, puddles, gravel, polish; `Bs` cache
  key; userData `busStationGround` + `bsMin/MaxX/Z`).
- **`src/scene/roads.ts`** — `patchRoadWear` station branch
  (gravel drag, mud edges, oil, dust; `Bs` key; userData
  `busStationRoad`); `buildRoads` passes the zone.
- **`src/scene/landscape.ts`** — computes the zone; passes to both
  ground-tone calls and ground details.
- **`src/scene/serialize.ts`** — re-applies both patches from
  userData across the worker boundary.
- **`src/scene/realistic.ts`** — BS_ASPHALT / BS_SOIL branches
  (puddles lower roughness; `Bs` cache key).
- **`src/scene/buildings.ts`** — `busStationZone` opt; tube houses
  in the rectangle get deep shopfronts (Campus Rd shop row).
- **`src/scene/streetDetails.ts`** — benches/bins/bike-rows/kerb
  stones at band density inside the rectangle.
- **`src/scene/powerDetails.ts`** — dense detailed poles + junction
  transformers on rectangle roads.
- **`src/scene/groundDetails.ts`** — finished gate/wall hardware in
  the rectangle; 90-stone gravel scatter outside the AREA-003 disc
  (disc scatter untouched).
- **`src/scene/traffic.ts`** — constructor zone param; +0.24 load
  boost on station paths; ×1.8 pedestrian want + everyday palette
  (normal lateral offset).
- **`src/scene/CityScene.ts`** — passes the derived zone to Traffic.
- **`src/scene/people.ts`** — station route tier (score 0.5,
  exempt from the 320 m park filter); 3 station idlers appended
  last (rnd stream preserved).
- **`tests/busStation.test.ts` (new)** — zone derivation, null
  cases, west fallback, predicate, full-size layout counts,
  demo build, Traffic walker gain, determinism.
  **`tests/busPark.test.ts`** — demo expectations updated to the
  deep layout (5 kiosks, station shelters, bus range).
- **`tools/mah003-inventory.ts` (new)** — snapshot non-coverage
  report + demo inventories with MAH003 IDs, density evidence,
  waypoints.

## Remaining gaps (why FULLY COMPLETED is not claimed)

- **Snapshot non-coverage:** the bundled Bhimdatta snapshot does
  not include the station; MAH-003 renders only in the streamed
  world + demo. Offline snapshot users see the AREA-003 disc
  treatment only where data exists (it doesn't, in the snapshot).
- **Heuristic heights / no shop identity:** streamed footprints
  carry estimated heights; the shop row gets generic deep
  shopfronts (no business names — none invented).
- **UNVERIFIED imagery items:** exact shelter/building dimensions,
  bay numbering, one-way circulation, gate positions, ticket
  counter count, western overflow formal status, taxi/tempo stand,
  below-surface drainage, post-Jan-2025 changes.
- **Engine limits:** no readable text (sign bands are blank), no
  true chain-link mesh, no interior vehicle manoeuvring (no mapped
  interior paths), no photo-true facades — the stylised engine's
  ceiling, reached deliberately.
- **Counts vs imagery:** parked fleet 41–47 at full size vs
  ≈45–55 counted Jan 2025 (occupancy variance by seed/time of day);
  raising occupancy to force the top of the range would overfill
  the aprons at other seeds.
