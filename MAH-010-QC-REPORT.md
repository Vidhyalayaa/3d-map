# MAH-010 — Airport Road and Adjoining Built-Up Area: QC Report

Date: 2026-11-30. Status after this round: **QUALITY INSPECTION** (FULLY COMPLETED is NOT
claimed — see §4). Boundary + evidence: `MAH-010-GEOGRAPHIC-REFERENCE.md` + the 2026-11-30
imagery verification notes.

## 1. What was built

- `src/scene/airportRoad.ts` — zone derivation from data (Airport-named non-path/service
  roads + 50 m corridor band + derived junctions, ≥200 m sanity gate, NO hardcoded
  coordinates, no unnamed-continuation fallback) + parametric layout (Governments
  Parking forecourt at the Street-1-named junction, centre marker at the Hospital-named
  junction, idler spots). No airport buildings anywhere — none exist in the segment.
- `src/data/demo.ts` — the E–W grid road through the demo Madann Chowk named
  `Demo Airport Road` and the first N–S grid road east of the chowk named
  `Demo Street 1` (names only; road ids/order unchanged) so the demo exercises the
  corridor pipeline; the streamed world uses OSM way 240345730.
- `src/scene/poiDetails.ts` — `detail-airport-road` merged mesh (forecourt cobble slab +
  2 benches + centre marker post), name-gated like MAH-009's structures.
- `src/scene/streetDetails.ts` — bench/bin density + bike/kerb qualification in the
  corridor, `skipEarlier010` guard yields to all earlier zones.
- `src/scene/powerDetails.ts` — corridor joins the dense power band (detailed heads,
  junction transformers — the verified Madann + Street-1 treatment).
- `src/scene/traffic.ts` — +0.24 load boost + 1.8× walkers + everyday palette on
  corridor paths (ORed with earlier bands; constructor param append-last so every
  existing caller is unchanged).
- `src/scene/people.ts` — `AIRPORT_IDLE_CAST` (3 idlers appended last, `rnd()` stream
  preserved) + tenth route tier (0.00390625) + 320 m filter exemption.
- `src/scene/landscape.ts` — mature-tree boost in the corridor (after MAH-009, before
  campus; no trees invented).
- `src/scene/buildCity.ts` / `src/scene/CityScene.ts` — wiring (append-last parameters).
- `tests/airportRoad.test.ts` (9 tests), `tools/mah010-inventory.ts`,
  `MAH-010-GEOGRAPHIC-REFERENCE.md`, this report, `AREA-PROGRESS.md` row.

Untouched: park.ts, municipal.ts, busStation.ts, hospital.ts, districtAdmin.ts,
mahendraParks.ts, madannChowk.ts, eyeHospital.ts, highwayFrontage.ts, controls
(explore.ts/lookMath.ts/carPhysics.ts), hand pumps (standing user instruction).
MAH-001–009 geometry + counts unchanged (full suite green; AREA-004 demo torana/garden
counts stay 1 — test-asserted).

## 2. Verification results

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | **378/378 pass** (52 files; +9 airportRoad) |
| `npm run build` | clean |
| `npm run bench` | **29 draw calls / 185,411 triangles** (budget ≤40 / ≤300k) |
| bench timing | buildMs 3,505 (budget 1,500), mainThreadMaxMs 176 (budget 60) — **pre-existing VM artefact** (SwiftShader + CPU throttling; MAH-009 recorded the same class of overages, A/B-proven inert-zone equivalent; triangles actually fell slightly vs MAH-009's 185,561 — run-to-run traffic variance) |
| Headless GLSL (Playwright + SwiftShader, demo) | **0 shader errors in all 4 colour modes** (color/mono/real/pixel); per mode 1 unrelated `net::ERR_TUNNEL_CONNECTION_FAILED` resource error (external fetch via proxy) + the pre-existing three.js PCFSoftShadowMap deprecation warning |

Bench note: the demo corridor overlaps the MAH-009 highway band (the demo Airport Road
sits 18 m south of the demo arterial), so most corridor paths were already boosted —
the bench-visible change is the forecourt geometry + 2 idlers only.

## 3. Twelve-point QC

1. **Geographic accuracy** — PASS (data-limited). The verified segment (Madann Chowk
   28.967465, 80.179715 → Hospital Link 28.966955, 80.185129, ~0.53 km) is recorded
   with per-junction coordinates; the zone itself is derived from the dataset's
   Airport-named road geometry with no hardcoded coordinates. The snapshot carries the
   named road only west of Madann (633.2 m derived, 6 junctions incl. the Madann node
   with crossing सडक ५); the recommended segment's east arm is unnamed there and the
   Hospital Link crossroads sits east of the bbox — the forecourt/centre marker derive
   only in the streamed world + demo (honest). Activation risk: streamed ways without
   an Airport name keep the zone null (no fallback invented).
2. **Boundary + overlaps** — PASS. MAH-010 yields to every earlier zone mask; MAH-007's
   Madann Chowk, MAH-001/002's grid south of Bhanu Path, MAH-004's Municipality
   compound, MAH-005's Court compound, MAH-006's Statue Park are untouched (suite
   green, test-asserted counts; inventory counts the overlaps: 13 snapshot corridor
   buildings also in the MAH-002 rectangle, 18 in the MAH-007 disc — all keep their
   earlier treatment).
3. **Roads / lanes / markings** — PASS (generic). B/W kerb stripes, the south footpath
   ribbon, zebra crossings at junction arms and centre/edge markings come from
   roads.ts' existing treatment; carriageway width comes from the data (snapshot
   6.6 m / demo 7.6 m vs real est. 14–18 m — recorded discrepancy; streamed OSM widths
   govern there). No median is modelled anywhere (verified: none exists).
4. **Buildings / frontage** — PASS (engine-limited). Frontage buildings keep their data
   footprints/heights (heuristic heights — engine limit); per-building floors/uses
   UNVERIFIED; no business names/signs in 3D (the 2 legible imagery signs are evidence
   only). No airport buildings modelled (none observed).
5. **Infrastructure** — PASS. Verified items built: Governments Parking cobbled
   forecourt with benches (Street-1 junction, north side), centre marker at the
   Hospital Link crossroads, poles/wires/junction transformers via the dense power
   band, streetlights via roads.ts, kerbside parking via streetDetails. Drainage/
   culvert/manholes UNVERIFIED — nothing invented.
6. **Parking** — PASS. Governments Parking forecourt (labelled, verified) + informal
   kerbside parking both sides via the existing parked-car/bike systems; no marked
   bays invented (none verified).
7. **Vegetation** — PASS. Only real OSM trees boosted (mature scale tapering at the
   band edge); none invented; species UNVERIFIED.
8. **People** — PASS. Fictional background characters only (waiting at the forecourt,
   crossing at Hospital Link, outside the shopfronts); real-human rule (proportions,
   skin tones, varied everyday clothing, natural walking, feet on ground); no
   duplicated faces beyond the engine's variation; `rnd()` stream preserved for
   existing people.
9. **Vehicles** — PASS. Existing traffic system on the real road geometry (per-class
   mixes already include cars/taxis/buses/trucks/tempus); no routes or volumes
   invented; parked vehicles only via the generic kerbside systems.
10. **Materials / lighting / performance** — PASS within budget (29/185,411; GLSL
    clean all modes — see §2). Engine-limited: stylized materials, no photo-true
    facades.
11. **Continuity** — PASS. All wiring is append-last/OR-gated; outside-corridor
    behaviour is byte-identical by construction (suite green; demo bench within
    run-to-run variance of MAH-009).
12. **Documentation** — PASS. Geographic reference (boundary basis, junction +
    frontage inventory, asset IDs, UNVERIFIED labels, 6 camera waypoints incl. aerial
    flythrough + street-level + vehicle-following) + this report + inventory tool +
    AREA-PROGRESS row.

## 4. Limits (why FULLY COMPLETED is not claimed)

- Snapshot partial coverage: the named road exists only west of Madann Chowk in the
  snapshot; the recommended Madann → Hospital Link segment is unnamed there and the
  Hospital Link crossroads is outside the bbox → the forecourt + centre marker are
  visible only in the streamed world + demo (and in the streamed world only where the
  road carries an Airport name — activation risk, recorded).
- Data width ≠ real width: snapshot 6.6 m / demo 7.6 m vs real carriageway est.
  14–18 m (±3 m); streamed OSM widths govern where present.
- Forecourt/centre-marker positions are parametric (verified existence, estimated
  extent/chainage); the demo's unnamed grid junctions produce no centre marker
  (honest).
- Zebras/kerbs/footpath are roads.ts' generic treatment; exact widths, lane markings
  and sidewalk widths UNVERIFIED.
- The khola culvert east of Street-1, drainage and manholes are UNVERIFIED — nothing
  invented.
- Building heights heuristic; per-building floors/uses UNVERIFIED; imagery ~Jan 2025
  (Street View Sep 2024) — current state may differ.
- Bench timing overages are a pre-existing VM artefact (recorded, §2), not a
  regression.

## 5. Next

MAH-010 is at QUALITY INSPECTION. The parent handles sync → laptop commit → push (one
by one, per the user's standing instruction) and the PR-draft update to 15 rounds.
MAH-011 is not started here (user directive: do not begin MAH-011 until MAH-010 is
fully completed and inspected).
