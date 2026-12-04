# MAH-008 — Eye Hospital and Surrounding Urban Blocks: QC Report

Round: MAH-008 (2026-11-30). Scope: the Mahendranagar Eye Hospital compound east of the
Shalghadi Rd junction + the surrounding urban blocks (see
`MAH-008-GEOGRAPHIC-REFERENCE.md`). MAH-001–007 and AREA-004 are preserved; nothing in
this round modifies them.

## Status sequence (honest)

| Stage | Status |
|---|---|
| Geographic verification (imagery study) | COMPLETE (2026-11-30, `MAH-008-verification-notes.md`) |
| Geographic reference + inventory tool | COMPLETE (`MAH-008-GEOGRAPHIC-REFERENCE.md`, `tools/mah008-inventory.ts`) |
| Zone-gated code + tests | COMPLETE (`src/scene/eyeHospital.ts` + wiring, `tests/eyeHospital.test.ts`) |
| Quality inspection (12-point) | COMPLETE (this report) |
| FULLY COMPLETED | **NOT claimed** — data limits remain (below) |

## Verification (all run 2026-11-30, agent clone working tree)

- `npm run typecheck` — **clean** (0 errors).
- `npm test` — **360/360 pass** (348 before + 12 new MAH-008 tests). The new tests cover:
  eye/Provincial anchor separation (incl. the required test that the Provincial anchor
  is NOT classified as the eye hospital), name-pattern exclusions
  (Provincial/Zonal/Veterinary/clinic/eye-care never match), Devanagari + romanised
  duplicate names, AREA-004 anchor choice unchanged, zone derivation (fronting road,
  compound side, rectangle, predicates), N–S fronting-road rejection, no-road null,
  yaw rule, layout placement/determinism, demo build (compound + motorcycles present;
  Provincial torana + garden counts stay exactly 1), traffic walker boost +
  determinism.
- `npm run build` — **clean** (tsc + vite build).
- `npm run bench` (demo, `?demo&bench`, SwiftShader) — **drawCalls 29 (budget 40) ✓,
  triangles 189,381 (budget 300,000) ✓, mainThreadMaxMs 40 (budget 60) ✓**;
  `buildMs 3,723 (budget 1,500) ✗` — the known pre-existing SwiftShader VM artefact
  (fps 0.2 = software rendering on this VM), recorded, not blocking. MAH-008 adds two
  meshes (`detail-eye-hospital`, `detail-eye-hospital-motorcycles`); bench draw calls
  stay 29 (the bench camera does not frame the demo compound; the test suite proves the
  meshes exist in the demo build).
- Headless GLSL check (Playwright + SwiftShader, demo in color/mono/real + pixel):
  **0 shader/GLSL errors in all 4 modes**; 1 pre-existing three.js deprecation warning
  per mode (`PCFSoftShadowMap has been removed. Using PCFShadowMap instead.`) — unrelated
  to this round (MAH-008 adds no shader patches; plain Lambert materials only).
- Inventory run (`npx tsx tools/mah008-inventory.ts`): snapshot pass reports the zone
  null (no hospital POI in the snapshot — honest non-coverage), fronting road 8
  segments / 6.6 m, 12/17 vertices inside the MAH-002 lanes, 118 buildings within
  150 m of the road's clipped east end; demo pass derives the zone (compound
  70 × 95 m), 10 structures, 12 motorcycles, 3 idler spots, and confirms the demo
  AREA-004 centre still picks the Provincial POI (distance 0 to the Provincial anchor,
  446.9 m to the eye anchor at demo scale).

## 12-point inspection

### 1. Geographic accuracy — PASS (data-limited)
The hospital is identified from fresh imagery (pin 28.9631052, 80.1835771), Building B
is verified by three sources, and every position in code derives from data (anchor POI,
nearest fronting road, bounding N–S roads) — no hardcoded coordinates. Limits: Building
A is a massing block (footprint UNVERIFIED); the compound rectangle is a derivation
(S/W/E lines UNVERIFIED); the road name is UNVERIFIED in Google sources (geometry
verified); snapshot coverage ends at 80.1821 (zone null there).

### 2. Building coverage — PASS (data-limited)
Compound structures per §4 of the reference: Building B at verified dims, Building A
massing, gatehouse, signboard, WARD shed, 2 shelters, grey shed, wall segment, dirt
forecourt, 12 motorcycles. Surrounding blocks keep their data footprints/heights
(heuristic heights — engine limit). Nothing invented: no departments, no functions from
labels, no lettering, no car park, no emergency vehicles.

### 3. Hospital identification — PASS
The eye anchor is name-classified (eye hospital / आँखा अस्पताल / aakha aspatal) among
hospital POIs only; the Provincial/Zonal/Veterinary/clinic/eye-care exclusions are
test-asserted. The Provincial anchor is classified record-only (nearest within 700 m)
and never built by MAH-008. "Mahakali Eye Hospital" (nonexistent in Maps) is never used.
Nearby medical buildings are listed as exclusions (reference §5) and never merged.

### 4. Road connectivity — PASS
The fronting E–W road, Shalghadi Rd, Sunil St and the north E–W road all come from the
dataset; the zone derives its frontage and compound edges from them. No roads are added
or moved. Data width 6.6 m vs imagery corridor ~10–11 m is recorded as a discrepancy
(data governs).

### 5. Human realism — PASS (engine-limited, standing rule applied)
People stay as real humans as far as the engine allows: real proportions, skin tones,
varied everyday clothing, natural walking, feet on ground (existing walker/idler
systems). MAH-008 adds 3 idlers (veranda, entrance, footpath) + walker density on the
frontages — ordinary public activity only; **no patients, no medical activity, no
emergencies, no identifiable persons**. Fictional background characters only.

### 6. Vehicle realism — PASS (engine-limited)
Parked motorcycles (imagery rows, cap 12) on the forecourt/footpath edge; cars/buses via
the generic traffic system on the roads. **No emergency vehicles** — none verified
inside the compound. Vehicle load boost ORs with earlier bands (already-boosted paths
unchanged).

### 7. Vegetation / terrain — PASS (data-limited)
Real OSM trees in the disc get mature scale (the canopy that hides Building A from
satellite + street trees); no trees invented. The dirt forecourt is a ground patch
(verified). Terrain is the engine's flat ground (no elevation data) — stated plainly.

### 8. Materials / lighting — PASS (engine-limited)
Plain Lambert vertex-colour materials, same as MAH-006/007; **no new shader branches**
(worker boundary safe; serialize/realistic tests green). Blue corrugated roof, red
coping, blue-grey walls, white railings per imagery colours. GLSL clean in all 4 modes
(above).

### 9. Animation — PASS (engine-limited)
No new animation systems; walkers/idlers use the existing people/traffic animation.
Deterministic per seed (test-asserted).

### 10. Aerial + ground views — PASS
Aerial: Building B's bright blue roof reads as the compound's landmark (as in
satellite); Building A is a massing block under the tree boost. Ground: veranda +
benches, entrance/gatehouse/signboard, forecourt + motorcycle rows all placed in the
road-local frame. Camera waypoints in reference §7.

### 11. Neighbouring-area continuity — PASS
MAH-008 yields to every earlier mask: landscape boost runs after MAH-007 (AREA-004's
hospital boost earlier in the chain keeps its own where discs touch); streetDetails
`skipEarlier008` guard skips earlier-zone sample points on eye-only roads; traffic/people
tiers are strictly below every earlier tier; the poiDetails intercept changes treatment
at the eye POI only (spot still counts toward `MAX_HOSPITALS`). Full suite 360/360 —
no MAH-001–007 or AREA-004 test changed. `hospital.ts`, `park.ts`, `municipal.ts`,
`busStation.ts`, `districtAdmin.ts`, `mahendraParks.ts`, `madannChowk.ts` and all
controls code untouched.

### 12. Save / backup — PASS (process)
Working tree only (no commit/push by this round — the parent handles sync/push one by
one). Inventory output reproducible via `tools/mah008-inventory.ts`. Docs:
`MAH-008-GEOGRAPHIC-REFERENCE.md`, this report, `AREA-PROGRESS.md` updated.

## Code changes (this round)

New files:
- `src/scene/eyeHospital.ts` — anchors (eye + record-only Provincial), zone derivation
  (fronting road, compound side, rectangle, disc), predicates, yaw, parametric layout.
- `tests/eyeHospital.test.ts` — 12 tests.
- `tools/mah008-inventory.ts` — snapshot + demo inventory generator.
- `MAH-008-GEOGRAPHIC-REFERENCE.md`, `MAH-008-QC-REPORT.md` (this file).

Wiring (append-last parameters; earlier behaviour byte-identical where the eye zone is
absent):
- `src/scene/buildCity.ts` — computes anchors + zone; passes to streetDetails/poiDetails.
- `src/scene/poiDetails.ts` — 8 new geometry builders; hospital-branch intercept for
  the classified eye spot (builds the compound instead of the Provincial torana+garden;
  `hospitals++` preserved); emits `detail-eye-hospital` +
  `detail-eye-hospital-motorcycles`.
- `src/scene/streetDetails.ts` — `inEh` predicate; bench/bin density ORs; bike/kerb
  qualification + `skipEarlier008` guard.
- `src/scene/traffic.ts` — `eyeHospitalZone` param (last); `inEyeHospitalBand`; load
  boost OR; walker density/palette ORs.
- `src/scene/people.ts` — route tier 0.015625 (eighth), filter exemption, `EYE_IDLE_CAST`
  + 3 idlers appended last.
- `src/scene/landscape.ts` — tree-scale boost after MAH-007, before campus.
- `src/scene/CityScene.ts` — passes the zone to `Traffic`.
- `src/data/demo.ts` — `Demo Mahendranagar Eye Hospital` POI (kind `hospital`, south of
  an E–W grid road) so the demo exercises the full pipeline.
- `AREA-PROGRESS.md` — MAH-008 row.

Untouched (per round rules): `hospital.ts` (AREA-004), `park.ts`, `municipal.ts`,
`busStation.ts`, `districtAdmin.ts`, `mahendraParks.ts`, `madannChowk.ts`, controls
(`explore.ts`/`lookMath.ts`/`carPhysics.ts`), hand pumps (standing instruction).

## Remaining gaps (why FULLY COMPLETED is not claimed)

1. **Building A footprint UNVERIFIED** — canopy-obscured in satellite; modelled as a
   massing block from ground-photo proportions only (16 × 28 m, 4 levels, setback
   estimated). Floor count, orientation, roof and precise setback unverified.
2. **Compound S/W/E wall lines, gate leaf, car parking, internal paths UNVERIFIED** —
   not modelled (only the verified roadside wall segment west of B; its height has two
   differing observations, flagged).
3. **Road name UNVERIFIED in Google sources** — आँखा अस्पताल मार्ग geometry verified,
   name recorded as data evidence only. Data width 6.6 m vs imagery corridor ~10–11 m.
4. **Snapshot non-coverage** — no hospital POI in the bundled snapshot (bbox east
   80.1821); the compound lives in the streamed world + demo only, like MAH-003/004/005.
5. **Departments/functions unknown** — exam+OT activity proven by interior photos but
   unlabelled; nothing assigned. WARD/chasma-ghar labels recorded, never lettered.
6. **Heuristic building heights + no shop identity** in the surrounding blocks (engine
   data limits, same as every MAH round). Photo-true facades and detailed human faces
   are beyond this stylized engine — stated plainly.
7. **AREA-004 interaction (pre-existing)**: `hospitalCentre` picks by building density;
   in a dataset where the eye area out-densified the Provincial cluster, the AREA-004
   band would centre on the eye POI. MAH-008 yields to that band wherever it is; the
   demo still picks the Provincial POI (verified).
8. Imagery is ~Jan 2025 (Street View Sep 2024) — current state may differ.
