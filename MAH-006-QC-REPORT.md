# MAH-006 — Mahendranagar Park and Surrounding Urban Blocks: QC Report

Quality inspection of the MAH-006 deep reconstruction (Mahendra
Statue Park + the triangular Campus Rd park, with their
surrounding urban blocks) against the 2026-11-30 imagery study.
Geographic coverage and detailing are tracked separately, per the
user's status sequence.

## Status sequence (honest)

- **Geographic verification:** COMPLETE — the two central parks
  distinguished with evidence (see MAH-006-GEOGRAPHIC-REFERENCE.md
  §1.1); the "Mahendranagar Park" pin recorded as wrong (farmland);
  the park.ts model discrepancy recorded prominently (§2.3 of the
  reference); other parks recorded as separate/out of scope.
- **Build:** COMPLETE (agent clone working tree, uncommitted —
  MAH-006 lands in the user's VS Code via the parent's laptop
  sync/push flow; this report makes no push claim).
- **Quality inspection:** COMPLETE (this report).
- **Fully completed:** NOT CLAIMED — Park A and the Park B layout
  are live in the streamed world + demo only (the bundled snapshot
  keeps park.ts's conflated park by guard), Park B feature
  positions are parametric estimates, and several features remain
  UNVERIFIED (§11 of the reference). See "Remaining gaps".

## Verification (all run 2026-11-30, agent clone working tree)

- `npm run typecheck` — **clean**.
- `npm test` — **333/333 pass** (314 pre-existing + 19 new in
  `tests/mahendraParks.test.ts`; MAH-001/002/003/004/005 + AREA-002
  park + hospital + controls tests all still pass — no earlier
  area's geometry counts changed).
- `npm run build` — **clean**.
- `npm run bench` (demo) — **29 draw calls / 195,839 triangles**
  (before: 29 / 194,226; budget ≤40 / ≤300,000). buildMs 3876 +
  mainThreadMaxMs 118 exceed their timing budgets — the
  pre-existing SwiftShader-CPU overage on this VM, not a
  regression signal.
- Headless GLSL check (Playwright + SwiftShader, preview server):
  demo in Colour (+ Pixel toggle) / Monochrome / Realistic —
  **0 shader errors, 0 console errors**. All 4 colour modes compile.
- `npx tsx tools/mah006-inventory.ts` — runs clean; snapshot pass
  reports 1 park-kind area, 1 park POI ("Central Park"), the 3
  manual park areas, statuePark null, triangular ring present
  (20,904 m²), manualPark true, triangularLayout false (honest
  non-coverage + guard); demo pass derives the 35 × 25 m statue
  rectangle + 14,112 m² triangular ring, 47 structures, 6
  waypoints.
- Demo-build test asserts all 3 MAH-006 meshes exist
  (`detail-statue-park`, `detail-statue-bust`,
  `detail-triangular-park`); the manual-features test asserts NO
  `detail-triangular-park` (and no `detail-statue-park`) builds
  where park.ts's manual features exist; the traffic test asserts
  park-band frontages gain pedestrians while the bazaar disc stays
  market-dense.

## 12-point inspection

### 1. Geographic accuracy — PASS (data-limited)

Both parks identified and distinguished with evidence (satellite
17–20z, Earth 1/17/2025 + 2021, Street View Sep 2024, place
photos): Park A (Mahendra Statue Park, 28.9674375, 80.1817179,
~35 × 25 m, Bhanu Path frontage) and Park B (triangular, ~28.9633,
80.1781, ~3 ha, Campus Rd × Science Campus Road). The wrong
"Mahendranagar Park" farmland pin is excluded by the deliberately
narrow name pattern (test-asserted). Corner coordinates UNVERIFIED
— zones derive from mapped rings/roads, never invented corners.
Park B feature positions are parametric from ring geometry
(arrangement imagery-confirmed, positions not surveyed).

### 2. Building coverage — PASS (data-limited)

Surrounding urban blocks build from real footprints (heights
heuristic unless tagged — the standing data limit). Demo band:
265 buildings inventoried (33 inside park polygons — a demo-grid
artefact, recorded honestly). Snapshot Park A surroundings: 63
buildings within 120 m with no park anchor — the blocks exist in
data; only the park is unmapped there. No buildings invented:
Park B's NW-corner building (function UNVERIFIED) is not modelled;
no hero geometry for any surrounding block.

### 3. Park identification — PASS

The two parks are classified by independent evidence and never
merged: Park A by narrow name pattern + small-area gate; Park B
by size gate + most-trees rule. The conflated park.ts model is
recorded as a discrepancy (§2.3 of the reference), kept untouched,
and guarded against stacking with the MAH-006 layout
(test-asserted). Other parks (Shalgadi Eco, Siddhibinayak, NR
Garden, Khula Manch) recorded as separate/out of scope.

### 4. Road connectivity — PASS

Park A fronts Bhanu Path with the gate on the frontage side
(front vector derived from the nearest road, not hardcoded);
Park B's ring is bounded by Campus Rd / Science Campus Road / the
unnamed E–W road in the data. Demo: 15 roads intersect the parks
or band. No roads invented or modified; the surroundings band
reuses existing road paths for traffic/people.

### 5. Human realism — PASS (engine-limited, standing rule applied)

People stay real humans as far as the engine allows: adult
proportions, two skin tones, varied everyday clothing (band paths
use the everyday-clothing palette), natural walking, feet on
ground. Park-band pedestrian want ×1.8; 6 fictional park idlers
appended last (rnd stream for existing people unchanged); rigged
route tier 0.0625 through the statue rectangle. Fictional
background characters only — no invented identities; the memorial
bust is unlabelled.

### 6. Vehicle realism — PASS (engine-limited)

Band paths get the +0.24 load boost (cap 1.5) with the existing
vehicle kinds/mix (tempu included); demo evidence ≈1,094 expected
moving vehicles at peak before global caps. No vehicles invented
inside the parks (both are pedestrian grounds in imagery).

### 7. Vegetation / terrain — PASS (data-limited)

Real OSM trees only — no invented trees. Trees inside park rings
keep mature scale via the existing `allParkRings` rule;
surroundings trees get the mature boost tapering across the 120 m
band; MAH-006 rings are excluded from the generic park scatter so
hand-built lawns stay clear (Central Park precedent). Park A
palms/shrubs are layout features from imagery (SW/SE palms,
red-flowering bushes), seeded inside the rectangle. Terrain
remains the flat Terai slab (engine reality).

### 8. Materials / lighting — PASS (engine-limited)

No new shader branches: park interiors reuse the park-lawn /
plaza / footpath branches by colour/class keying, and Park A
frontages reuse the MAH-002 lanes branch — zero worker-boundary
or serialize risk, and MAH-006 yields to every earlier mask by
construction. Park meshes are vertex-coloured Lambert (+ polished
Standard for the golden bust, like park.ts's bust). Existing
lighting/sun cycle applies.

### 9. Animation — PASS (engine-limited)

Walkers/riders/drivers on band frontages; idlers stand at the
statue platform/gate and the triangular pavilion/basin/memorial/
play spots; crown sway applies to zone trees via the shared
patch. No new animation systems added.

### 10. Aerial + ground views — PASS

Statue park reads from above (walled rectangle, axial path,
platform + pillar) and from the ground (gate steps, railings,
bust). Triangular park reads from above (fenced triangle, avenue,
pavilion, basin + obelisk) and from the ground (pavilion,
memorial, play cluster). Waypoints MAH006-CAM-01…06 recorded in
the reference (§9).

### 11. Neighbouring-area continuity — PASS

MAH-001/002/003/004/005 + AREA-002 untouched: all MAH-006 systems
zone-gated; the triangular layout is guarded off wherever
park.ts builds (snapshot); street-detail/tree-boost band systems
skip the triangular ring when AREA-002's `centralParkRing` exists
(snapshot counts + RNG unchanged); traffic/people params appended
last; people cast appended last. 333/333 tests incl. all
earlier-area suites. Boundary ownership recorded: Bhanu Path vs
MAH-002 (MAH-006 owns the park rectangle, MAH-002 the grid);
182 m ring-to-bazaar-centre vs MAH-001's 150 m disc (no overlap);
AREA-002 owns the snapshot park's surroundings band.

### 12. Save / backup — PASS (process)

All work in the agent clone working tree (uncommitted, per the
standing flow); deliverables on disk: `MAH-006-GEOGRAPHIC-
REFERENCE.md`, `MAH-006-QC-REPORT.md`, `tools/mah006-inventory.ts`,
`tests/mahendraParks.test.ts`, AREA-PROGRESS.md row. No git
operations performed by this round.

## Code changes (this round)

- **New:** `src/scene/mahendraParks.ts` (anchors, zone derivation,
  predicates, yaw, 2 layouts), `tests/mahendraParks.test.ts`
  (19 tests), `tools/mah006-inventory.ts`,
  `MAH-006-GEOGRAPHIC-REFERENCE.md`, `MAH-006-QC-REPORT.md`.
- **poiDetails.ts:** 24 new geometry builders (statue wall/gate/
  steps/slab/path/platform/pillar/bust/globe lamp/floodlight/
  notice board/palm/shrub, triangular fence/path/pavilion/
  obelisk/basin/memorial/carousel/swings/slide/goalpost/bench) +
  `park` spot branch + 3 meshes (non-indexed normalisation for
  the merge).
- **buildCity.ts:** anchors/zone computed; passed to street
  details + POI details; `park` added to POI_DETAIL_KINDS +
  frontage yaw.
- **demo.ts:** 2 park areas (35 × 25 m statue rectangle,
  triangular park ~14,112 m²) + 2 park POIs.
- **streetDetails.ts:** MAH-006 band bench/bin density (triangular
  ring only when AREA-002's ring is absent).
- **landscape.ts:** zone wiring, scatter exclusion for MAH-006
  rings, surroundings mature-tree boost after MAH-005.
- **traffic.ts:** zone param (appended last) + boost/walkers/
  palette.
- **people.ts:** route tier 0.0625 + 6-person idle cast appended
  last.
- **CityScene.ts:** Traffic param only (no SMALL_DETAILS entries —
  the merged park meshes are large).
- **Untouched (by design):** `park.ts` (discrepancy recorded,
  guard only), `municipal.ts`, `busStation.ts`, `hospital.ts`,
  `districtAdmin.ts`, `bazaar.ts`, `marketLanes.ts`, controls
  (`explore.ts`/`lookMath.ts`/`carPhysics.ts`), hand pumps,
  `buildings.ts`, `powerDetails.ts`, `groundDetails.ts`,
  `visualPatches.ts`, `roads.ts`, `serialize.ts`, `realistic.ts`.

## Remaining gaps (why FULLY COMPLETED is not claimed)

- **Model discrepancy (user decision pending):** park.ts's
  conflated "Central Park" (pool + star + temple) still builds in
  the bundled snapshot at Park B's location. MAH-006 guards
  against stacking and records the discrepancy; retiring or
  keeping park.ts is the user's call.
- Snapshot non-coverage: Park A has no anchor in the bundled
  snapshot; the Park B layout builds only in streamed datasets +
  demo. Bundled-snapshot users see park.ts's park until streamed
  tiles load.
- Real-ground hero placement depends on streamed data carrying a
  name-matched statue-park POI and a park-kind area for Park B;
  if OSM/OpenFreeMap lack them, the zones stay null — honest, but
  coverage is data-dependent.
- Park B feature positions are parametric estimates from ring
  geometry (imagery confirms features + rough arrangement, not
  surveyed positions). Park A dimensions are scale-bar estimates
  (platform ruler-measured at 22.49 m).
- UNVERIFIED and unmodelled: Park B's local name; gate
  count/locations (fence continuous); basin water/function (dry);
  memorial bust identity (blank plaque); NW-corner building;
  lamps/signboards; Park A second gate, benches, plaque text;
  exact corners/surveyed sizes; satellite capture date; bust
  still in place post-Feb-2026.
- Engine ceiling: stylized low-poly map — no photo-true facades,
  no readable signage (by rule), no facial detail; lawns are
  shader-toned, not planted geometry.
