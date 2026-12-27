# MAH-013 — Central Residential Blocks: QC Report

**Status: QUALITY INSPECTION complete. FULLY COMPLETED NOT
claimed** — the bundled snapshot derives both blocks but only
partially (the south block's southern part lies below the
bbox; Shalghadi Rd is unnamed in the snapshot; zero shop POIs,
no construction-tagged building and no vacant grass/field
area in the west band, so corner shops / the unfinished frame
/ vacant patches derive only in the streamed world + demo);
structure chainage is parametric (existence verified, exact
positions estimated); OSM footprints are sparse west of
Campus Rd. Per the standing rule, MAH-014 must not begin
until MAH-013 is fully completed and inspected — the
parent/user decides when this round counts as completed.

## Status sequence

1. **IDENTIFICATION complete** — the adjoining housing is an
   L-shaped Ward 18 area: WEST block (Janaki Tol side) +
   SOUTH block (unnamed lanes); NO north block and NO east
   block exist as adjoining housing; the Hospital Rd → Eye
   Marg transitional strip is a bazaar extension, excluded.
2. **GEOGRAPHIC VERIFICATION complete** — 2026-11-30 imagery
   study (OSM ward relations 15989001/15989002, satellite +
   Earth + Street View at 3 points); boundary, block
   separation and UNVERIFIED list recorded in the verification
   notes.
3. **BUILD complete** — `src/scene/residentialBlocks.ts` +
   append-last wiring into buildCity, poiDetails,
   streetDetails, powerDetails, traffic, people, landscape,
   CityScene, demo.
4. **QUALITY INSPECTION complete** — 12-point check below.
5. **FULLY COMPLETED NOT claimed** — partial snapshot
   coverage + parametric chainage (see above).

## 12-point inspection

1. **Verification before build** ✓ — built only from the
   2026-11-30 verification notes; no geometry invented from
   memory; the north/east "blocks" (which do not exist) and
   the transitional strip deliberately NOT modelled as
   housing.
2. **Two-block separation** ✓ — lanes are classified by side
   tests against the named boundary roads (west of Sadak
   5/Campus Rd + south of Airport Rd vs south of Eye Marg +
   east of Campus Rd); test-asserted that a west lane never
   anchors the south block and vice versa, and that the
   transitional strip, north belt, east-of-Shalghadi lanes,
   numbered bazaar lanes, Hospital Road, Eye Marg, Airport
   Road, the MAH-012 corridor names and the highway never
   classify.
3. **No hardcoded coordinates** ✓ — boundary lines, lanes,
   junctions, plots, shops, vacant areas and the construction
   spot all derive from dataset names, road classes, shared
   vertices, geometric crossings, POI positions and data
   areas; minimum-length gate (200 m) per block; distance
   gates (600 m) bound the blocks where a boundary road is
   unnamed in the data; no unnamed-boundary fallback.
4. **No invented names/places** ✓ — "Janaki Tol" cited as a
   Google label (OSM: "Baagbani(janaki tol)"); the south block
   carries no name (none verified, none invented); "Amar
   Shahid Tol" recorded UNVERIFIED, never used; no north or
   east block; no building counts/occupancy/household details;
   no readable invented text in 3D.
5. **Earlier areas untouched** ✓ — MAH-001…012 modules,
   hospital.ts, park.ts, controls round, campus.ts and hand
   pumps (groundDetails.ts) unmodified (mtime evidence below);
   demo intactness tests assert earlier meshes present,
   AREA-004 torana count still 1, and the demo shop POIs
   (kind 'convenience') inert for every earlier system.
6. **Yields + shared caps** ✓ — skipEarlier013 guard yields
   to every earlier zone (bazaar disc, lanes rect, station,
   municipal, district admin, parks, chowk, eye disc,
   AREA-004 band, highway + airport + hospital-road +
   university corridors, AREA-006 campus band); plot walls
   complement groundDetails' generic walls by hash gate (no
   house is ever double-walled, test-asserted); overlapping
   buildings/trees/kerbs/poles keep earlier treatment.
7. **Nothing invented** ✓ — no storeys beyond the 3 Street
   View points (never generalised); no per-plot house designs
   (walls follow each real footprint's frame); corner shops
   only at main-road-edge POIs (test-asserted: a deep-lane
   shop never becomes a corner shop); the unfinished frame
   only at a data-derived spot (absent in the snapshot);
   vacant patches only on data grass/field areas; tanks only
   on flat-roof plots.
8. **People as real humans** ✓ — idlers and lane walkers are
   fictional background characters with the engine's
   real-human treatment (adult proportions, skin tones,
   varied everyday clothing, natural walking, feet on
   ground); no real identities, no household details, no
   exaggerated traffic or artificial crowds (existing
   per-class vehicle mixes only).
9. **Typecheck** ✓ — `npm run typecheck` clean.
10. **Tests** ✓ — 420/420 pass (406 pre-existing + 14 new in
    `tests/residentialBlocks.test.ts`: boundary classification,
    lane exclusion incl. the Janaki Tol exception, block
    separation, shop gates, zone derivation, plot hash-gate
    complement, layout triggers, data-gated absence, demo
    intactness, traffic boost).
11. **Build + bench** ✓ — `npm run build` clean; bench 35
    draw calls / 265,331 triangles (budget 40 / 300k).
    buildMs 3,862 ms vs 1,500 budget and mainThreadMaxMs 82
    are the pre-existing SwiftShader/VM timing artefacts
    (MAH-012 recorded buildMs 3,313 ms / mainThreadMaxMs 155
    on the same VM).
12. **GLSL** ✓ — headless check, 0 shader errors in all 4
    colour modes (color / mono / real / pixel; 1 non-shader
    console error in some modes — pre-existing).

## Honest limitations

- **Snapshot coverage partial:** the bbox (S 28.9604 / W
  80.1739 / N 28.9676 / E 80.1821) covers most of the west
  block and only the south block's northern slice (the block
  continues to ~28.9585); Shalghadi Rd is unnamed there (east
  extent = data extent + 600 m Eye gate); zero shop POIs, no
  construction-tagged building, no vacant grass/field area in
  the west band — corner shops, the unfinished frame and
  vacant patches derive in the streamed world + demo only.
- **Parametric chainage:** plot walls (footprint frame + 3.5 m
  margin), gates, tanks, shop frontages, the frame and vacant
  patches are placed from data triggers with estimated
  extents; existence/character is verified, exact positions
  are not surveyed. Ground furniture (poles/wires/lights)
  verified only at 3 Street View points — lane-side placement
  is data-anchored spacing, never surveyed; manholes/drainage
  UNVERIFIED and not modelled.
- **Widths:** data governs (snapshot lanes 6.6 m, demo 7.6 m)
  vs imagery estimates (south E–W 5 m ±1, N–S 4–5 m ±1; west
  E–W 5–6 m ±1, N–S 3–5 m ±1) — discrepancy recorded, not
  forced. West dirt tracks are `path`-class in the data and
  are not modelled as lanes.
- **Heights heuristic** (engine-wide); storeys verified only
  at 3 Street View points and never generalised; photo-true
  facades and micro-detail (grills, handles, cracks, stains)
  beyond the engine — footprint/position/floors/roof from
  data + individually varied detail, walls/gates/tanks/plot
  trees at the engine's ceiling.
- **Footprint sparsity:** OSM footprints west of Campus Rd
  are sparse/incomplete vs satellite — band building counts
  (1,284 of 1,825 in either 40 m band) are data counts, never
  presented as real building counts.

## Untouched evidence (mtimes, pre-edit 2026-11-30)

bazaar.ts 2026-11-29 16:40:28 · marketLanes.ts 03:09:58 ·
busStation.ts 03:52:42 · municipal.ts 04:39:55 ·
districtAdmin.ts 05:35:29 · mahendraParks.ts 05:55:50 ·
madannChowk.ts 06:11:04 · eyeHospital.ts 07:06:10 ·
highwayFrontage.ts 07:41:03 · airportRoad.ts 07:58:26 ·
hospitalRoad.ts 09:18:30 · universityRoad.ts 09:47:01 ·
hospital.ts 2026-11-29 20:55:59 · park.ts 2026-11-29
15:09:12 · explore.ts 04:54:34 · groundDetails.ts 05:32:41 ·
campus.ts 01:54:03.
Verified unchanged after the build (post-edit mtime diff
identical for all 17 files; hand pumps live in
groundDetails.ts).
