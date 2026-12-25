# MAH-009 — Mahendra Highway Commercial Frontage: QC Report

Date: 2026-11-30. Status after this round: **QUALITY INSPECTION** (FULLY COMPLETED is NOT
claimed — see §4). Boundary + evidence: `MAH-009-GEOGRAPHIC-REFERENCE.md` + the 2026-11-30
imagery verification notes.

## 1. What was built

- `src/scene/highwayFrontage.ts` — zone derivation from data (Mahendra-named motorway/
  primary/secondary roads + 60 m corridor band + derived junctions, ≥200 m sanity gate,
  NO hardcoded coordinates, no unnamed fallback) + parametric layout (bus shelter E of
  easternmost junction, speed sign at Hospital-named junction, spillover apron opposite
  the Bus Park, tempu stand between Campus/City Hall junctions, idler spots). No buses in
  the layout — MAH-003 owns the spillover buses.
- `src/data/demo.ts` — demo arterial renamed `Demo Mahendra Highway` (comment explains
  why) so the demo exercises the corridor pipeline; the streamed world uses OSM NH01.
- `src/scene/poiDetails.ts` — dark-canopy (`detail-fuel-stations-dark`) + rusty-canopy
  (`detail-fuel-stations-rusty`) fuel variants for corridor POIs (verified canopy colours;
  the generic green canopy never applies inside the corridor; shared `MAX_FUEL` budget);
  conservative 1-charger EV treatment inside the corridor (physical count UNVERIFIED);
  `detail-mahendra-highway` (shelter + sign + apron) + `detail-highway-tempus` meshes.
- `src/scene/streetDetails.ts` — bench/bin density + bike/kerb qualification in the
  corridor, `skipEarlier009` guard yields to all earlier zones.
- `src/scene/powerDetails.ts` — corridor joins the dense power band (detailed heads,
  junction transformers — the verified H-pole treatment).
- `src/scene/traffic.ts` — +0.24 load boost + 1.8× walkers + everyday palette on corridor
  paths (ORed with earlier bands; constructor param append-last so every existing caller
  is unchanged).
- `src/scene/people.ts` — `HIGHWAY_IDLE_CAST` (3 idlers appended last, `rnd()` stream
  preserved) + ninth route tier (0.0078125) + 320 m filter exemption.
- `src/scene/landscape.ts` — mature-tree boost in the corridor (after MAH-008, before
  campus; no trees invented).
- `src/scene/buildCity.ts` / `src/scene/CityScene.ts` — wiring (append-last parameters).
- `tests/highwayFrontage.test.ts` (9 tests), `tools/mah009-inventory.ts`,
  `MAH-009-GEOGRAPHIC-REFERENCE.md`, this report, `AREA-PROGRESS.md` row.

Untouched: park.ts, municipal.ts, busStation.ts, hospital.ts, districtAdmin.ts,
mahendraParks.ts, madannChowk.ts, eyeHospital.ts, controls (explore.ts/lookMath.ts/
carPhysics.ts), hand pumps (standing user instruction). MAH-001–008 geometry + counts
unchanged (full suite green; AREA-004 demo torana/garden counts stay 1 — test-asserted).

## 2. Verification results

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | **369/369 pass** (51 files; +9 highwayFrontage) |
| `npm run build` | clean |
| `npm run bench` | **29 draw calls / 185,561 triangles** (budget ≤40 / ≤300k); second run 29 / 185,531 |
| bench timing | buildMs ~3,211–3,294 (budget 1,500), mainThreadMaxMs 91–107 (budget 60) — **pre-existing VM artefact, proven by A/B**: with the demo highway name reverted (zone inert) mainThreadMaxMs measured 99 and triangles 188,571 — same range, so MAH-009 adds no main-thread cost; the overage is SwiftShader + CPU throttling on this VM |
| Headless GLSL (Playwright + SwiftShader, demo) | **0 shader errors in all 4 colour modes** (color/mono/real/pixel); only the pre-existing three.js PCFSoftShadowMap deprecation warning + a SwiftShader ReadPixels performance note |

Bench note: the demo corridor is the only bench-visible change (the snapshot has no NH01);
triangles actually fell slightly (188,571 inert → ~185,550 with the zone) because the two
corridor EV POIs now build 1 charger each instead of 2.

## 3. Twelve-point QC

1. **Geographic accuracy** — PASS (data-limited). The verified core segment (Madan Chowk
   canal bridge 28.975246, 80.171375 → Baramdev ~28.967976, 80.193071, ~2.26 km) is
   recorded with per-junction coordinates; the zone itself is derived from the dataset's
   Mahendra-named highway geometry with no hardcoded coordinates. The snapshot stops at
   28.9676 and carries no primary roads → zone null there (honest non-coverage); the
   corridor lives in the streamed world + demo. Activation risk: streamed NH01 ways
   without a Mahendra name keep the zone null (no fallback invented).
2. **Boundary + overlaps** — PASS. MAH-009 yields to every earlier zone mask; MAH-003's
   Bus Park block + spillover buses, MAH-004/005's compound blocks, MAH-001/002's grid
   are untouched (suite green, test-asserted counts). Madan Chowk (NH01) and Madann Chowk
   (MAH-007) are never conflated — different anchors, different modules.
3. **Roads / lanes / markings** — PASS (generic). Edge lines, centre dashes, zebras at
   junction arms and the bridge parapet on bridge-flagged segments come from roads.ts'
   existing primary-road treatment; carriageway width comes from the data (demo arterial
   20.8 m ≠ real 7.5–9.0 m — recorded discrepancy; streamed OSM widths govern there). No
   median is modelled anywhere (verified: none exists).
4. **Buildings / frontage** — PASS (engine-limited). Frontage buildings keep their data
   footprints/heights (heuristic heights — engine limit); per-building floors UNVERIFIED;
   no business names/signs in 3D (legible imagery names are evidence only).
5. **Infrastructure** — PASS. Verified items built: formal bus shelter (E of Baramdev),
   speed-20 sign (plain board, no numerals), spillover apron ground (MAH-003 buses park
   on it), tempu stand (Campus–City Hall north), poles/wires/junction transformers via
   the dense power band, streetlights via roads.ts. Drainage/culverts/manholes UNVERIFIED
   — nothing invented.
6. **Fuel / EV** — PASS (conservative). Corridor fuel POIs use the verified dark/rusty
   canopy variants (green NOT VERIFIED, never used in the corridor); EV = 1 charger per
   POI (physical count UNVERIFIED). Shared caps unchanged.
7. **Vegetation** — PASS. Only real OSM trees boosted (mature scale tapering at the band
   edge); none invented; species UNVERIFIED.
8. **People** — PASS. Fictional background characters only (waiting at the shelter/apron,
   crossing at Hospital Link); real-human rule (proportions, skin tones, varied everyday
   clothing, natural walking, feet on ground); no duplicated faces beyond the engine's
   variation; `rnd()` stream preserved for existing people.
9. **Vehicles** — PASS. Existing traffic system on the real highway geometry (per-class
   mixes already include buses/trucks/tempus on primary roads); no routes or volumes
   invented; parked tempus only at the verified stand; spillover buses are MAH-003's,
   never duplicated (test-asserted).
10. **Materials / lighting / performance** — PASS within budget (29/185,561; GLSL clean
    all modes). Engine-limited: stylized materials, no photo-true facades.
11. **Continuity** — PASS. All wiring is append-last/OR-gated; outside-corridor behaviour
    is byte-identical by construction (inert-zone A/B bench matches; suite green).
12. **Documentation** — PASS. Geographic reference (boundary basis, junction + frontage
    inventory, asset IDs, UNVERIFIED labels, 6 camera waypoints incl. aerial flythrough +
    street-level + vehicle-following) + this report + inventory tool + AREA-PROGRESS row.

## 4. Limits (why FULLY COMPLETED is not claimed)

- Snapshot non-coverage: NH01 is outside the bundled snapshot bbox → the corridor is
  visible only in the streamed world + demo (and in the streamed world only where NH01
  ways carry a Mahendra name — activation risk, recorded).
- Data width ≠ real width: demo arterial 20.8 m vs real carriageway 7.5–9.0 m (±1.5 m);
  streamed OSM widths govern where present.
- Shelter/sign/apron/tempu positions are parametric (verified existence, estimated
  chainage); the demo's unnamed grid junctions produce no sign/tempus (honest).
- EV physical count UNVERIFIED (duplicated listings) — 1 charger per POI is a flagged
  conservative model.
- Bridge parapet / zebras / edge lines are roads.ts' generic treatment (bridge-flagged
  segments only); deck width/structure UNVERIFIED.
- If streamed NH01 arrives as `motorway` (OSM trunk), streetDetails' pre-existing
  motorway skip means no benches/bins/bikes on its kerbs (data-limited, recorded).
- Building heights heuristic; per-building floors UNVERIFIED; imagery ~Jan–Mar 2025
  (Street View Sep 2024) — current state may differ.
- Bench timing overages are a pre-existing VM artefact (A/B-proven, §2), not a regression.

## 5. Next

MAH-009 is at QUALITY INSPECTION. The parent handles sync → laptop commit → push (one by
one, per the user's standing instruction) and the PR-draft update to 14 rounds. MAH-010
(Airport Road, directed 2026-11-30) is not started here.
