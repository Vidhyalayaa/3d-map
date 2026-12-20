# MAH-005 — District Administration Office and Government Offices: QC Report

Quality inspection of the MAH-005 deep reconstruction (District
Administration compound + CDO Quarter + District Traffic Office,
with the east-of-Hospital-Link offices on real footprints) against
the 2026-11-30 imagery study. Geographic coverage and detailing
are tracked separately, per the user's status sequence.

## Status sequence (honest)

- **Geographic verification:** COMPLETE — the cluster institutions
  distinguished with evidence (see MAH-005-GEOGRAPHIC-REFERENCE.md
  §1.1); City Police recorded as label-only (no building); Public
  Health building assignment UNVERIFIED (not classified); southern
  group recorded as neighbouring/future; District Police Office
  excluded (~1 km SW).
- **Build:** COMPLETE (agent clone working tree, uncommitted —
  MAH-005 lands in the user's VS Code via the parent's laptop
  sync/push flow; this report makes no push claim).
- **Quality inspection:** COMPLETE (this report).
- **Fully completed:** NOT CLAIMED — the bundled snapshot does not
  reach the cluster (live in streamed world + demo only), hero
  dimensions are imagery estimates, and several features remain
  UNVERIFIED (§12 of the reference). See "Remaining gaps".

## Verification (all run 2026-11-30, agent clone working tree)

- `npm run typecheck` — **clean**.
- `npm test` — **314/314 pass** (298 pre-existing + 16 new in
  `tests/districtAdmin.test.ts`; MAH-001/002/003/004 + hospital +
  controls tests all still pass).
- `npm run build` — **clean**.
- `npm run bench` (demo) — **29 draw calls / 194,226 triangles**
  (before: 29 / ~195,100; budget ≤40 / ≤300,000). buildMs 3103 +
  mainThreadMaxMs 84 exceed their timing budgets — the pre-existing
  SwiftShader-CPU overage on this VM, not a regression signal.
- Headless GLSL check (Playwright + SwiftShader, preview server):
  demo in Colour (+ Pixel toggle) / Monochrome / Realistic —
  **0 shader errors, 0 console errors**. All 4 colour modes compile.
- `npx tsx tools/mah005-inventory.ts` — runs clean; snapshot pass
  reports 0 government POIs, 0 government-kind buildings, anchors
  all-null, zone null (honest non-coverage); demo pass derives the
  230 × 230 m cluster zone + 120 × 140 m compound, 37 structures,
  17 parked vehicles, 6 waypoints.
- Demo-build test asserts all 7 MAH-005 meshes exist
  (`detail-district-admin-compound`, `detail-district-admin-blocks`,
  `detail-district-admin-atrium`, `detail-cdo-quarter`,
  `detail-traffic-office`, `detail-district-admin-cars`,
  `detail-district-admin-motorcycles`), asserts NO
  `detail-city-police` mesh exists (label only), and the traffic
  test asserts cluster frontages gain pedestrians while the bazaar
  disc stays market-dense.

## 12-point inspection

### 1. Geographic accuracy — PASS (data-limited)

Cluster identified and distinguished with evidence (satellite
17–19z, place listing + photos): District Admin compound (pin
28.9694946, 80.1841215), CDO Quarter, Traffic Office, Court,
Inland Revenue (28.9670139, 80.1870128), Survey, Ayurved, City
Police label-only, Public Health unassigned. Zones derived from
data (anchor extent + bounding roads; compound from Hospital Link
+ imagery offsets) — no hardcoded coordinates. Data-limited: the
bundled snapshot stops at north 28.9676 / east 80.1821, so the
cluster is live in the streamed world + demo only; real-ground
placement depends on streamed OSM/OpenFreeMap anchors carrying
the institution names (name-classified, like MAH-004's satellites).

### 2. Building coverage — PASS (data-limited)

Compound layout (wings + atrium + portico), CDO Quarter and
Traffic Office build parametrically from classified anchors;
east-of-Hospital-Link offices build only from real footprints
(civic detail), never invented. Demo: 66 buildings in the zone
(29 in the compound rectangle), 37 government structures.
Data-limited: heights heuristic unless tagged; hero dimensions
are imagery estimates (main building ~35–40 × 25–30 m scale-bar
read); satellite pins UNVERIFIED (labels only).

### 3. Government-office identification — PASS

Each institution classified separately by name; none assumed to
belong to the District Administration Office (user directive).
City Police classified for the record only — no building modelled
(test-asserted). Public Health not classified (building assignment
UNVERIFIED). No invented seals, logos, sign text, functions or
employee identities anywhere (plain boards; fictional background
people only).

### 4. Road connectivity — PASS

NH01, Hospital Link, City Hall Road and the junction road carry
the cluster road-wear branch; zebras at the compound gate flank
the driveway junction; footpaths/kerbs/manholes come from the
existing road systems; dense poles/wires on frontages via
powerDetails; benches/bins/bike rows denser in zone via
streetDetails. No road geometry changed; connectivity untouched.

### 5. Human realism — PASS (engine-limited, standing rule applied)

People kept as real humans as far as the engine allows: adult
proportions, two skin tones, everyday-clothing palette on cluster
frontages, ×1.8 pedestrian want, 5 rigged idlers (gate, portico,
forecourt, CDO gate, Traffic yard), cluster routes at tier 0.125.
Fictional background characters only — no invented identities.
Engine-limited: no facial detail at this stylized fidelity.

### 6. Vehicle realism — PASS (engine-limited)

Forecourt parking: 7 cars in marked nose-in bays + 10 motorcycles
(demo layout; caps 16/20), plain everyday liveries, no operator
text. Moving traffic on frontages gets the +0.24 office-hour
boost. Engine-limited: low-poly vehicle geometry shared with the
rest of the map.

### 7. Vegetation / terrain — PASS (data-limited)

Real OSM trees in the zone get the mature-specimen boost
(after MAH-004's, tapering at the zone edge); compound forecourt
stone scatter outside all earlier bands; southern lawn plane
(imagery-evidenced). No invented gardens or water features; the
west tree belt is recorded, not planted (no data anchor).
Data-limited: tree species are canopy inferences.

### 8. Materials / lighting — PASS (engine-limited)

Swept institutional ground (dust, gravel, damp, vehicle polish,
edge weeds) + kept-frontage road wear in stylised modes;
`DA_ASPHALT`/`DA_SOIL` in Realistic mode; all 4 colour modes
compile (headless check, 0 errors). Engine-limited: shader
suggestion only; the atrium interior (railings, counters) is not
modelled — exterior translucent roof only. Realistic-mode branches
paint over earlier ones in overlaps (the established realistic
precedent); the stylised masks carry the strict yield semantics.

### 9. Animation — PASS (engine-limited)

Walkers/riders/drivers on cluster frontages; idlers stand at
gate/portico/forecourt/CDO/Traffic spots; crown sway applies to
zone trees via the shared patch. No new animation systems added.

### 10. Aerial + ground views — PASS

Compound reads from above (wings around the pale-blue atrium
roof, trapezoidal forecourt, wall ring minus west) and from the
ground (portico, flagpole, zebras, sentry hut). Waypoints
MAH005-CAM-01…06 recorded in the reference (§10).

### 11. Neighbouring-area continuity — PASS

MAH-001/002/003/004 + AREA-004 untouched: all MAH-005 systems
zone-gated; shader masks yield to lanes/hospital/station/municipal
masks; civic detail + paint jitter exclude lanes/hospital/
municipal; tree boost runs after MAH-004's; people cast appended
last (rnd stream for existing people unchanged); traffic zone
param appended last. 314/314 tests incl. all earlier-area suites.
City Hall Road/canal shared boundary with MAH-004 recorded; no
MAH-004 object duplicated (MAH-004 built no District Admin
structures). Hospital Link continuity S to AREA-004 and the
MAH-001/002 grid preserved; NH01 link NW to MAH-003 preserved.

### 12. Save / backup — PASS (process)

All work in the agent clone working tree (uncommitted, per the
standing flow); deliverables on disk: `MAH-005-GEOGRAPHIC-
REFERENCE.md`, `MAH-005-QC-REPORT.md`, `tools/mah005-inventory.ts`,
`tests/districtAdmin.test.ts`, AREA-PROGRESS.md row. No git
operations performed by this round.

## Code changes (this round)

- **New:** `src/scene/districtAdmin.ts` (anchors, cluster +
  compound zone derivation, predicates, yaw, 3 layouts),
  `tests/districtAdmin.test.ts` (16 tests),
  `tools/mah005-inventory.ts`, `MAH-005-GEOGRAPHIC-REFERENCE.md`,
  `MAH-005-QC-REPORT.md`.
- **poiDetails.ts:** 11 new geometry builders (3-storey wing,
  atrium roof, white wall, gate, zebra, driveway, parking bay,
  lawn, CDO house, Traffic Office block, yard) + `government`
  spot branch + 7 meshes (caps 16 cars / 20 motos).
- **buildCity.ts:** anchors/zone computed; passed to roads,
  street details, POI details, power details, buildings;
  `government` added to POI_DETAIL_KINDS + frontage yaw.
- **demo.ts:** 8 demo government POIs (District Admin, CDO
  Quarter, Traffic Office, Court, Inland Revenue, Survey,
  Ayurved, City Police label) in the real arrangement.
- **visualPatches.ts / roads.ts / serialize.ts / realistic.ts:**
  DA ground + road-wear branches (numeric userData, worker-safe
  re-apply, realistic DA_ASPHALT/DA_SOIL, cache keys `Da`).
- **landscape.ts:** zone wiring + mature-tree boost after
  MAH-004.
- **groundDetails.ts:** inBand + forecourt stones outside all
  earlier bands.
- **streetDetails.ts / powerDetails.ts:** inDa density/poles.
- **buildings.ts:** paint jitter + civic detail for the cluster
  (excluding lanes/hospital/municipal).
- **traffic.ts:** zone param (appended last) + boost/walkers/
  palette.
- **people.ts:** route tier 0.125 + 5-person idle cast appended
  last.
- **CityScene.ts:** Traffic param + SMALL_DETAILS entries.
- **Untouched (by design):** `municipal.ts`, `busStation.ts`,
  `hospital.ts`, `bazaar.ts`, `marketLanes.ts`, controls
  (`explore.ts`/`lookMath.ts`/`carPhysics.ts`), hand pumps.

## Remaining gaps (why FULLY COMPLETED is not claimed)

- Snapshot non-coverage: the cluster lives in the streamed world
  + demo only; bundled-snapshot users see nothing of MAH-005
  until streamed tiles load.
- Real-ground hero placement depends on streamed data carrying
  the institution names; if OSM/OpenFreeMap lack a name-matched
  POI/building, the zone (and hero geometry) stays null — honest,
  but coverage is data-dependent.
- Imagery estimates: main-building size (scale-bar ±), compound
  offsets (N 80 m / S 60 m / depth 120 m), satellite footprints.
- UNVERIFIED and unmodelled: west wall line, gate leaf/barrier,
  second gate, outdoor benches/notice boards, Public Health
  building, generic government buildings' identities, atrium
  interior, exact satellite pins, satellite capture date.
- Engine ceiling: stylized low-poly map — no photo-true facades,
  no readable signage (by rule), no facial detail.
