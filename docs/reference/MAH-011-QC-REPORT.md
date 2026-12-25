# MAH-011 — Hospital Road and Medical Facilities: QC Report

**Status: QUALITY INSPECTION complete. FULLY COMPLETED NOT
claimed** — the bundled snapshot carries both named roads but
zero medical POIs and zero bridge-flagged segments, so
facility anchors, the veterinary exterior, pharmacy
frontages, culvert parapets and the Hospital Chowk
island/shelter derive only in the streamed world + demo
(+ synthetic test scene); structure chainage is parametric
(existence verified, exact positions estimated). Per the
standing rule, MAH-012 must not begin until MAH-011 is fully
completed and inspected — the parent/user decides when this
round counts as completed.

## Status sequence

1. **IDENTIFICATION complete** — two distinct parallel E–W
   roads identified (Hospital Road ≠ Eye Hospital Marg);
   Hospital Link = connector; Provincial Hospital = AREA-004
   compound between the roads; Eye Hospital = MAH-008 on Eye
   Marg's S side; Veterinary = ANIMAL, separate.
2. **GEOGRAPHIC VERIFICATION complete** — 2026-11-30 imagery
   study (OSM Way 249854464 / 1106794017, satellite +
   street-level imagery); boundary, facility separation and
   UNVERIFIED list recorded in the verification notes.
3. **BUILD complete** — `src/scene/hospitalRoad.ts` + append-last
   wiring into buildCity, poiDetails, streetDetails,
   powerDetails, traffic, people, landscape, CityScene, demo.
4. **QUALITY INSPECTION complete** — 12-point check below.
5. **FULLY COMPLETED NOT claimed** — partial snapshot
   coverage + parametric chainage (see above).

## 12-point inspection

1. **Verification before build** ✓ — built only from the
   2026-11-30 verification notes; no geometry invented from
   memory.
2. **Two-corridor separation** ✓ — classifier checks the Eye
   pattern first; test-asserted that an Eye-named road never
   anchors the Hospital corridor and vice versa, and that
   "Hospital Link" anchors neither (junction only).
3. **No hardcoded coordinates** ✓ — corridors, junctions,
   anchors and structures all derive from dataset names,
   shared vertices, geometric crossings and POI positions;
   minimum-length gate (200 m) per corridor; no
   unnamed-continuation fallback.
4. **Facility separation** ✓ — human-medical / veterinary
   (ANIMAL) / red-cross classified separately; Provincial +
   Eye Hospital record-only; test-asserted veterinary never
   joins the human-medical set; "Prashant Medical Hall"
   deliberately unmatched (UNVERIFIED).
5. **Earlier areas untouched** ✓ — MAH-001…010 modules,
   hospital.ts, park.ts, controls round and hand pumps
   unmodified (mtime evidence below); demo intactness tests
   assert MAH-001…010 counts unchanged and AREA-004 torana
   count still 1 (never duplicated).
6. **Yields + shared caps** ✓ — skipEarlier011 guard yields
   to every earlier zone (bazaar disc, lanes rect, station,
   municipal, district admin, parks, chowk, eye disc,
   AREA-004 band, highway + airport corridors); overlapping
   buildings/trees/kerbs/poles keep earlier treatment.
7. **Nothing invented** ✓ — no hospitals/clinics/departments/
   signs/patients/ambulances beyond verified labels;
   UNVERIFIED pins (Sunil Bakery, Jyoti Community Center,
   Prashant Medical Hall) not plotted; zebra crossings left
   to streetDetails (not duplicated).
8. **People as real humans** ✓ — idlers are fictional
   background characters with the engine's real-human
   treatment (proportions, skin tones, varied clothing,
   natural walking, feet on ground); no fictional patients
   or medical activity.
9. **Typecheck** ✓ — `npm run typecheck` clean.
10. **Tests** ✓ — 392/392 pass (378 pre-existing + 14 new in
    `tests/hospitalRoad.test.ts`: classification separation,
    anchor gates, zone derivation, layout triggers,
    name-gated absence, demo intactness, traffic boost).
11. **Build + bench** ✓ — `npm run build` clean; bench 29
    draw calls / 189,301 triangles (budget 40 / 300k).
    buildMs 3,183 ms vs 1,500 budget is the pre-existing
    SwiftShader/VM artefact (MAH-010 recorded 3,505 ms);
    mainThreadMaxMs 35 ✓.
12. **GLSL** ✓ — headless check, 0 shader errors in all 4
    colour modes (color / mono / real / pixel).

## Honest limitations

- **Snapshot coverage partial:** both corridors derive
  (Hospital Rd 248.2 m of named segments inside the bbox,
  Eye Marg 569.9 m) but the snapshot has zero medical POIs
  and zero bridge flags; Hospital Chowk (80.1849164), the
  Veterinary Hospital, Jhilke Chowk and the Eye Hospital
  tail (80.1835771) lie east of the bbox (80.1821) and live
  in the streamed world + demo only. Snapshot layout = 3
  idler spots only.
- **Parametric chainage:** splitter island, bus shelter,
  culvert parapets, veterinary exterior and pharmacy
  frontages are placed from data triggers with estimated
  extents; existence is verified, exact positions are not
  surveyed.
- **Widths:** data governs (snapshot 6.6 m both roads; demo
  7.6 m, 70 m corridor spacing) vs imagery estimates
  (6.5–8.0 m / 5.5–7.0 m, ~150–180 m apart) — discrepancy
  recorded, not forced.
- **Heights heuristic** (engine-wide); photo-true facades
  beyond the engine — footprint/position/floors/roof from
  data + individually varied detail.

## Untouched evidence (mtimes, pre-edit 2026-11-30)

airportRoad.ts 07:58:26 · bazaar.ts 2026-11-29 16:40:28 ·
busStation.ts 03:52:42 · carPhysics.ts 04:54:38 ·
districtAdmin.ts 05:35:29 · explore.ts 04:54:34 ·
eyeHospital.ts 07:06:10 · groundDetails.ts 05:32:41 ·
highwayFrontage.ts 07:41:03 · hospital.ts 2026-11-29
20:55:59 · lookMath.ts 05:10:28 · madannChowk.ts 06:11:04 ·
mahendraParks.ts 05:55:50 · marketLanes.ts 03:09:58 ·
municipal.ts 04:39:55 · park.ts 2026-11-29 15:09:12.
Verified unchanged after the build (see final check).
