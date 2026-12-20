# MAH-012 — University Road and Educational Institutions: QC Report

**Status: QUALITY INSPECTION complete. FULLY COMPLETED NOT
claimed** — the bundled snapshot carries NEITHER corridor name
and zero education POIs, so the zone is NULL there and every
MAH-012 feature derives only in the streamed world + demo
(+ synthetic test scene); structure chainage is parametric
(existence verified, exact positions estimated); much of the
real area lies south of the snapshot bbox. Per the standing
rule, MAH-013 must not begin until MAH-012 is fully completed
and inspected — the parent/user decides when this round counts
as completed.

## Status sequence

1. **IDENTIFICATION complete** — two distinct parallel NW–SE
   roads identified (Campus Rd / OSM "University Road" west ≠
   Science Campus Road east, meeting only at Pusplal Chowk);
   the maidan = FWU / Siddhanath Multiple Campus, NOT
   Siddhanath Science Campus; eight institutions + hostels
   separated; "University Road" is OSM-only (no Google road).
2. **GEOGRAPHIC VERIFICATION complete** — 2026-11-30 imagery
   study (OSM Way 249344065, satellite + place photos);
   boundary, institution separation and UNVERIFIED list
   recorded in the verification notes.
3. **BUILD complete** — `src/scene/universityRoad.ts` +
   append-last wiring into buildCity, poiDetails,
   streetDetails, powerDetails, traffic, people, landscape,
   CityScene, demo.
4. **QUALITY INSPECTION complete** — 12-point check below.
5. **FULLY COMPLETED NOT claimed** — zero snapshot coverage +
   parametric chainage (see above).

## 12-point inspection

1. **Verification before build** ✓ — built only from the
   2026-11-30 verification notes; no geometry invented from
   memory; the catalogue's "dirt cricket pitch" (not observed
   in current imagery) deliberately NOT modelled.
2. **Two-corridor separation** ✓ — classifier checks the
   Science pattern first; test-asserted that a
   Science-Campus-named road never anchors the west corridor
   and vice versa, and that सडक १ (bazaar lane) and Hospital
   Road never classify.
3. **No hardcoded coordinates** ✓ — corridors, junctions,
   anchors, the pitch candidate and structures all derive
   from dataset names, shared vertices, geometric crossings,
   POI positions and data areas; minimum-length gate (200 m)
   per corridor; no unnamed-continuation fallback.
4. **Institution separation** ✓ — science-campus /
   multiple-campus / university / sunrise / school / college
   classified distinctly; hostels separate from schools;
   test-asserted Science Campus ≠ Multiple Campus and far
   POIs excluded by the 150 m gate; a non-education "Sunrise"
   (hotel) never becomes the school compound.
5. **Earlier areas untouched** ✓ — MAH-001…011 modules,
   hospital.ts, park.ts, controls round, campus.ts and hand
   pumps (groundDetails.ts) unmodified (mtime evidence below);
   demo intactness tests assert earlier meshes present,
   AREA-004 torana count still 1, and AREA-006's campus
   anchor unmoved by the new demo POIs.
6. **Yields + shared caps** ✓ — skipEarlier012 guard yields
   to every earlier zone (bazaar disc, lanes rect, station,
   municipal, district admin, parks, chowk, eye disc,
   AREA-004 band, highway + airport + hospital-road
   corridors, AREA-006 campus band); overlapping
   buildings/trees/kerbs/poles keep earlier treatment.
7. **Nothing invented** ✓ — no institution locations/functions
   beyond verified labels; no campus walls/gates except
   Sunrise's photo-verified grey wall + maroon gate; no
   storeys beyond photo-verified (Sadharna 3, Sunrise 2–3,
   Science single-storey-apparent); no readable invented text
   in 3D; label-only UNVERIFIED pins not plotted.
8. **People as real humans** ✓ — idlers are fictional
   background characters with the engine's real-human
   treatment (adult proportions, skin tones, varied everyday
   clothing, natural walking, feet on ground); no school
   uniforms invented, no child depictions, no real student
   identities.
9. **Typecheck** ✓ — `npm run typecheck` clean.
10. **Tests** ✓ — 406/406 pass (392 pre-existing + 14 new in
    `tests/universityRoad.test.ts`: classification separation,
    institution separation, anchor gates, zone derivation,
    pitch gate, layout triggers, name-gated absence, demo
    intactness, traffic boost).
11. **Build + bench** ✓ — `npm run build` clean; bench 35
    draw calls / 214,813 triangles (budget 40 / 300k).
    buildMs 3,313 ms vs 1,500 budget and mainThreadMaxMs 155
    are the pre-existing SwiftShader/VM timing artefacts
    (MAH-011 recorded buildMs 3,183 ms on the same VM).
12. **GLSL** ✓ — headless check, 0 shader errors in all 4
    colour modes (color / mono / real / pixel).

## Honest limitations

- **Snapshot coverage zero:** the bbox (S 28.9604 / W 80.1739
  / N 28.9676 / E 80.1821) carries neither corridor name and
  zero education POIs, so the zone is NULL in the snapshot.
  Siddhanath Science Campus (28.9541508), FWU south and the
  southern E–W road lie south of the bbox regardless. MAH-012
  derives in the streamed world (live OSM carries
  विश्वविद्यालय रोड + school/college POIs) and the demo.
- **Parametric chainage:** Pusplal apron, football markings,
  Sunrise compound, stream parapets and school frontages are
  placed from data triggers with estimated extents; existence
  is verified, exact positions are not surveyed.
- **Widths:** data governs (demo 7.6 m, ~140 m corridor
  spacing, parallel N–S) vs imagery estimates (7–8 m /
  6–7 m ±1.5 m, 100–200 m apart, NW–SE meeting at Pusplal) —
  discrepancy recorded, not forced.
- **Heights heuristic** (engine-wide); photo-true facades
  beyond the engine — footprint/position/floors/roof from
  data + individually varied detail.
- **Ground furniture UNVERIFIED** (Street View panorama
  failed): poles/kerbs follow the generic corridor rules,
  positions are data-anchored spacing, never surveyed.

## Untouched evidence (mtimes, pre-edit 2026-11-30)

bazaar.ts 2026-11-29 16:40:28 · marketLanes.ts 03:09:58 ·
busStation.ts 03:52:42 · municipal.ts 04:39:55 ·
districtAdmin.ts 05:35:29 · mahendraParks.ts 05:55:50 ·
madannChowk.ts 06:11:04 · eyeHospital.ts 07:06:10 ·
highwayFrontage.ts 07:41:03 · airportRoad.ts 07:58:26 ·
hospitalRoad.ts 09:18:30 · hospital.ts 2026-11-29 20:55:59 ·
park.ts 2026-11-29 15:09:12 · explore.ts 04:54:34 ·
groundDetails.ts 05:32:41 · campus.ts 01:54:03.
Verified unchanged after the build (post-edit mtime diff
identical for all 16 files; hand pumps live in
groundDetails.ts).
