# MAH-014 — Western Frontage (Option B narrow scope): QC Report

**Status: QUALITY INSPECTION complete. FULLY COMPLETED NOT
claimed** — the bundled snapshot derives only the north
strip as a thin sliver (Airport Rd at its north bbox edge;
0 POI anchors; 1 building in the strip; the Gobralya-18
frontage does not derive — no name in OSM, north segment
west of the bbox, no ditch waterways), so the frontage,
frontages, tower, plots and paddy derive only in the
streamed world + demo; structure chainage is parametric
(existence verified, exact positions estimated); OSM
footprints are sparse W of Campus Rd and very sparse W of
Gobralya-18. Per the standing rule, MAH-015 must not begin
until MAH-014 is fully completed and inspected — the
parent/user decides when this round counts as completed.

## Status sequence

1. **IDENTIFICATION complete** — there are NO distinct
   western residential/commercial blocks outside MAH-013
   (the Janaki Tol grid is the only dense west-side
   fabric). The user delegated the scope choice
   (2026-11-30, "choose best options"); Option B chosen:
   Gobralya-18 north frontage + Airport Rd north
   institutional strip only. Kiran Tol / Harit Tole rural
   fringe = context (fields + base-layer buildings), no
   rural-fringe module, no blocks invented in fields.
2. **GEOGRAPHIC VERIFICATION complete** — 2026-11-30
   imagery study (Maps satellite 17–19z, Earth web, OSM,
   Street View thumbnails); traced boundary (ditch
   tree-line superseding MAH-013's straight edge), overlap
   rule, and UNVERIFIED list recorded in the verification
   notes.
3. **BUILD complete** — `src/scene/westernFrontage.ts` +
   append-last wiring into buildCity, poiDetails,
   streetDetails, powerDetails, traffic, people, landscape,
   CityScene; demo names/POIs/area only (MAH-009…013 +
   Detail R1 demo states unchanged); inventory tool;
   geographic reference; this report; tests; AREA-PROGRESS
   row.
4. **QUALITY INSPECTION complete** — 12-point inspection
   below. FULLY COMPLETED not claimed (snapshot coverage
   partial, chainage parametric, heuristic heights).

## 12-point inspection

1. **Verification before build** ✓ — built only from the
   2026-11-30 verification notes; no geometry invented
   from memory; the non-existent "western blocks" and the
   rural fringe deliberately NOT modelled as blocks.
2. **Two-sub-zone separation** ✓ — the north strip (N of
   Airport Rd centerline) and the Gobralya frontage (wedge
   E of the diagonal, W of the ditch, N of the bend) are
   derived and predicated separately; test-asserted that
   the Janaki Tol grid (E of the ditch), the Airport Rd
   carriageway (MAH-010), east-of-boundary points, points
   south of the bend, and points west of the diagonal
   never classify; decoy diagonal east of the boundary,
   orthogonal west lanes, and the bazaar lane सडक १ never
   become the Gobralya diagonal.
3. **No hardcoded coordinates** ✓ — Airport Rd lines, west
   boundary, diagonal (name or geometry fallback), ditch
   lines, bend (closest approach or heading change),
   junctions, plots, cricket area, warehouses, paddy areas
   and POI anchors all derive from dataset names, road
   classes, shared vertices, geometric crossings, POI
   positions and data areas; ≥200 m gates per sub-zone;
   250 m / 150 m band gates; no unnamed-boundary fallback.
4. **No invented names/places** ✓ — names exactly as
   verified ("Gobralya-18", "Gobralya-4", "Kiran Tol",
   "Harit Tole Rd", "Janaki Tol"); no other neighbourhood
   name; no blocks in fields; no building
   counts/occupancy/household details; no readable
   invented text in 3D; listing labels cited as labels
   only (e.g. "Kalpana Pharmacy" never becomes a shop
   anchor without a data shop signal — test-asserted).
5. **Earlier areas untouched** ✓ — MAH-001…013 modules,
   hospital.ts, park.ts, controls (explore.ts), campus.ts,
   Detail Round 1 systems (buildings.ts archetype
   seed/shaders, details.ts houseFront/externalStair,
   roofs.ts ridge caps, realistic.ts) and hand pumps
   (groundDetails.ts) unmodified (mtime evidence below);
   demo intactness tests assert earlier meshes present,
   AREA-004 torana count still 1, and MAH-013's demo
   corner shops unchanged (['Demo Corner Store', 'Demo
   Kirana Store'] — the demo north-strip shop can never be
   one, test-asserted).
6. **Yields + shared caps** ✓ — skipEarlier014 guard yields
   to every earlier zone (bazaar disc, lanes rect, station,
   municipal, district admin, parks, chowk, eye disc,
   AREA-004 band, highway + airport + hospital-road +
   university corridors, AREA-006 campus band, MAH-013
   blocks); plot walls complement groundDetails' generic
   walls by hash gate (no house ever double-walled,
   test-asserted) and exclude MAH-013 plots via
   ¬inWestBlock; frontage caps shared (12 shops, 8
   institutions, 6 warehouses, 40 plots, 6 paddy).
7. **Nothing invented** ✓ — no storeys beyond the Kalpana
   Pharmacy photo point (never generalised); shopfronts
   generic parametric (shutters UNVERIFIED, no lettering);
   cricket oval only on a qualifying data area (no stands
   invented); tower only at a data tower anchor; paddy
   only on data field/grass areas west of the diagonal;
   no stream water modelled (water UNVERIFIED); Gobralya
   surface never modelled as definitively paved (data
   surface governs).
8. **People as real humans** ✓ — idlers and frontage
   walkers are fictional background characters with the
   engine's real-human treatment (adult proportions, skin
   tones, varied everyday clothing, natural walking, feet
   on ground); no real identities; no exaggerated traffic
   or artificial crowds (existing per-class vehicle mixes
   only; traffic boost +0.24 / ×1.8 on frontage paths
   only, test-asserted).
9. **Typecheck** ✓ — `npm run typecheck` clean.
10. **Tests** ✓ — 445/445 pass (430 pre-existing + 15 new
    in `tests/westernFrontage.test.ts`: POI classification,
    name recognition, geometry-fallback diagonal + decoys,
    name preference, no-boundary absence, two-sub-zone
    derivation + bend, separation predicates, plot
    hash-gate complement, strip-alone derivation,
    heading-change bend + arclength guard, layout triggers,
    data-gated absence, demo intactness at two scales,
    traffic boost).
11. **Build + bench** ✓ — `npm run build` clean; bench 35
    draw calls / 207,515 triangles (budget 40 / 300k).
    buildMs 3,907 ms vs 1,500 budget and mainThreadMaxMs
    116 are the pre-existing SwiftShader/VM timing
    artefacts (MAH-013 recorded buildMs 3,862 ms /
    mainThreadMaxMs 82 on the same VM; triangle counts do
    not reproduce exactly across runs on this VM — Detail
    R1's recorded 275,099 was measured elsewhere; the
    MAH-014 merged mesh adds ≤1 draw call and a few
    hundred triangles at demo caps).
12. **GLSL** ✓ — headless check, 0 shader errors in all
    colour modes (color / mono / real; MAH-014 adds no
    shader code — standard Lambert materials only, same
    as MAH-013).

## Honest limitations

- **Snapshot coverage is partial by construction:** the
  bundled bbox (N 28.9676) cuts the north strip to a
  sliver and excludes the Gobralya north segment (W
  80.1739). The snapshot derives the strip (884 m of
  Airport Rd, 11 junctions, cricket candidate, 1 building
  in-band, 2 idler spots) and nothing else; the Gobralya
  frontage, frontages, tower, plots and paddy are
  streamed-world + demo only. This is recorded, not
  forced.
- **OSM carries Gobralya-18 unnamed** (`noname=yes`), so
  the streamed-world derivation depends on the geometry
  fallback (diagonal component touching Airport Rd west
  of the boundary + the west boundary south of Airport
  Rd). If OSM way segmentation breaks that component, the
  frontage will not derive — the failure mode is absence,
  never invention.
- **The ditch depends on OSM waterway coverage.** Where
  absent, the bend derives from heading change only and
  the wedge's east edge is bounded by MAH-013's
  ¬inWestBlock exclusion instead of the tree-line.
- **MAH-013 claims the diagonal as a west lane** in
  OSM-style data, so its 40 m lane band along Gobralya-18
  is MAH-013's; MAH-014 plots/boosts yield there by
  design. POI frontages (Ace, Simsar) use wedge side
  tests + the bend guard so they still render — frontage
  geometry cannot duplicate MAH-013.
- **Chainage is parametric:** shopfront/institution/
  forecourt extents, the cricket oval size (clamped from
  the data area), the tower height (~15 m), plot-wall
  margin (3.5 m) and paddy patch sizing are estimated;
  existence and relative arrangement are verified.
- **Heights heuristic; footprints sparse** west of Campus
  Rd (satellite shows more roofs than OSM) — recorded,
  never counted.
- **Demo geometry ≠ real geometry:** the demo Gobralya
  road is a straight N–S grid road (real: NW–SE diagonal);
  demo widths/spacings are the grid's, not the EST real
  widths. The demo wedge is fully inside MAH-013's lane
  bands, so demo plots = 0 (recorded).

## Untouched evidence (mtimes, pre-edit 2026-11-30)

All 22 protected files byte-identical mtimes before/after
the MAH-014 build (pre-edit record `/tmp/mah014-pre-mtimes.txt`,
re-stat after build):

- MAH-001…013 modules: bazaar.ts 2026-11-29 16:40:28,
  marketLanes.ts 2026-11-30 03:09:58, busStation.ts
  03:52:42, municipal.ts 04:39:55, districtAdmin.ts
  05:35:29, mahendraParks.ts 05:55:50, madannChowk.ts
  06:11:04, eyeHospital.ts 07:06:10, highwayFrontage.ts
  07:41:03, airportRoad.ts 07:58:26, hospitalRoad.ts
  09:18:30, universityRoad.ts 09:47:01,
  residentialBlocks.ts 10:17:58 — all unchanged.
- hospital.ts (AREA-004) 2026-11-29 20:55:59, park.ts
  2026-11-29 15:09:12, explore.ts (controls) 2026-11-30
  04:54:34, campus.ts 01:54:03 — unchanged.
- Detail Round 1 systems: buildings.ts 11:17:16,
  details.ts 11:18:36, roofs.ts 11:17:34, realistic.ts
  11:16:03 — unchanged.
- Hand pumps: groundDetails.ts 05:32:41 — unchanged.

Files created: `src/scene/westernFrontage.ts`,
`tools/mah014-inventory.ts`, `tests/westernFrontage.test.ts`,
`MAH-014-GEOGRAPHIC-REFERENCE.md`, `MAH-014-QC-REPORT.md`.
Files changed (append-last wiring only):
`src/scene/buildCity.ts`, `src/scene/poiDetails.ts`,
`src/scene/streetDetails.ts`, `src/scene/powerDetails.ts`,
`src/scene/traffic.ts`, `src/scene/people.ts`,
`src/scene/landscape.ts`, `src/scene/CityScene.ts`,
`src/data/demo.ts` (names/POIs/area only), `AREA-PROGRESS.md`
(MAH-014 row). Agent clone only — NOT committed/pushed
(parent syncs to laptop/VS Code + pushes one by one).
