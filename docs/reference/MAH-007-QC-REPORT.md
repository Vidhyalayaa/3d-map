# MAH-007 — Madann Chowk and Connecting Streets: QC Report

Quality inspection of the MAH-007 deep reconstruction (the
bazaar NW junction: Airport Road × Campus Road / Street
Number 5, with the island, the Khula Manch field corner and
the connecting streets) against the 2026-11-30 imagery
study. Geographic coverage and detailing are tracked
separately, per the user's status sequence.

## Status sequence (honest)

- **Geographic verification:** COMPLETE — the two-junction
  name confusion resolved with evidence (see
  MAH-007-GEOGRAPHIC-REFERENCE.md §1.1): Madann Chowk
  (double-n, bazaar NW junction) is the MAH-007 target; the
  NH01 "Madan Chowk" (single-n, ~1.23 km NW) is documented
  separately (§7 of the reference) and never built or merged.
- **Build:** COMPLETE (agent clone working tree, uncommitted —
  MAH-007 lands in the user's VS Code via the parent's laptop
  sync/push flow; this report makes no push claim).
- **Quality inspection:** COMPLETE (this report).
- **Fully completed:** NOT CLAIMED — the island diameter is a
  scale-bar estimate, the Khula Manch field wall/goalposts
  build only where the grass polygon survives clipping
  (streamed world + demo; the bundled snapshot keeps only the
  island), building heights stay heuristic, and several
  features remain UNVERIFIED (§9 of the reference). See
  "Remaining gaps".

## Verification (all run 2026-11-30, agent clone working tree)

- `npm run typecheck` — **clean**.
- `npm test` — **348/348 pass** (333 pre-existing + 15 new in
  `tests/madannChowk.test.ts`; MAH-001/002/003/004/005/006 +
  AREA-002 park + hospital + controls tests all still pass —
  no earlier area's geometry counts changed).
- `npm run build` — **clean**.
- `npm run bench` (demo) — **29 draw calls / 194,401
  triangles** (before: 29 / 195,839; budget ≤40 / ≤300,000).
  buildMs 3355 + mainThreadMaxMs 102 exceed their timing
  budgets — the pre-existing SwiftShader-CPU overage on this
  VM, not a regression signal.
- Headless GLSL check (Playwright + SwiftShader, preview
  server): demo in Colour (+ Pixel toggle) / Monochrome /
  Realistic — **0 shader errors, 0 page errors** (two
  pre-existing benign warnings only: PCFSoftShadowMap
  removed in this Three.js version, ReadPixels performance).
  All 4 colour modes compile.
- `npx tsx tools/mah007-inventory.ts` — runs clean; snapshot
  pass derives the real zone (junction 80.179703/28.967415,
  island 15.1 m NW at the POI, 4 arms, Khula Manch not
  classified — clipped remnant ~808 m² < 5,000 m² gate);
  counts within 150 m of the POI: 96 buildings, 24 roads,
  20 trees, 1 POI, 1 area; boundary ownership: 44 buildings
  in the chowk disc, 36 also in the MAH-002 lanes rectangle,
  0 in the MAH-001 disc. Demo pass derives the grid-crossing
  junction + classified field, 7 structures, 6 waypoints.
- Demo-build test asserts the `detail-madann-chowk` mesh
  exists; the anchor tests assert the single-n "Madan Chowk"
  never classifies and a junction-less pin yields no zone;
  the traffic test asserts junction frontages gain
  pedestrians while the bazaar disc stays market-dense; zone
  derivation verified across demo extents 0.006–0.01°.

## 12-point inspection

### 1. Geographic accuracy — PASS (data-limited)

The junction node, arms and island are derived from the
snapshot's real road graph + POI (junction 80.179703/
28.967415; island 15.1 m NW at the curve apex, matching
imagery). No hardcoded coordinates anywhere. Data limits:
the snapshot clips the Campus Rd N arm ~9 m north of the
junction and the Khula Manch polygon to ~808 m² (the full
road + field are live in the streamed world); arm widths
come from the data (6.6 m) while imagery reads Airport Rd
at ~12–15 m (recorded discrepancy, same class as MAH-002's
spine note).

### 2. Building coverage — PASS (data-limited)

96 real buildings within 150 m of the POI keep their real
footprints/positions/floors-from-data; the 36 that also fall
in the MAH-002 rectangle keep their MAH-002 treatment
(boundary ownership recorded). Heights remain heuristic and
the snapshot carries no shop identities — no business names
or sign text are modelled (imagery labels are evidence only,
recorded in the reference).

### 3. Junction identification — PASS

The two-junction resolution is test-asserted: the double-n
name pattern classifies the bazaar junction and can never
match the NH01 single-n pin; the NH01 junction is documented
in the reference §7 only. The junction is modelled as the
verified staggered/curved 4-way cross — NOT a roundabout.
The island's central feature identity is UNVERIFIED and
modelled as a plain pole (no invented statue name).

### 4. Road connectivity — PASS

All four arms derive from the road graph with their real
names where the data carries them (एअरपोर्ट सडक W, सडक ५ S;
E/N arms unnamed in the snapshot — recorded, never
invented). The curved Campus Rd segment merges with the N
arm as in the data. Connecting streets (Airport Rd E/W,
Campus Rd N to NH01, Street 5 S into the grid) are the real
data roads; traffic flows through the actual junction
geometry. Zebra crossings come from the existing roads.ts
junction system (the verified Street-5 zebra is covered;
Airport Rd arm markings are UNVERIFIED in imagery and remain
the engine's generic treatment — pre-existing behaviour).

### 5. Human realism — PASS (engine-limited, standing rule applied)

People stay in the scene as real humans as far as the
engine allows: the disc gets ×1.8 pedestrian want with the
everyday-clothing palette, adult proportions, two skin
tones, natural walking, feet on ground, riders on vehicles;
3 rigged idlers stand at the island edge, the field corner
and the SE shopfront corner. Fictional background characters
only — no real person's identity is modelled. Photo-true
human faces remain beyond this stylized engine (stated
plainly, as in every MAH round).

### 6. Vehicle realism — PASS (engine-limited)

The disc gets the shared +0.24 vehicle-load boost (OR'd —
no double boost where MAH-001/002/006 already apply). The
vehicle mix is the engine's existing local set
(motorcycles, scooters, cars, bicycles, buses, tempu)
flowing through the real junction arms; parked-bike rows
line the arm kerbs (imagery: motorbikes/bicycles on
footpaths). No new vehicle types invented.

### 7. Vegetation / terrain — PASS (data-limited)

20 real OSM trees within 150 m keep their positions; trees
in the disc get mature scale tapering to the disc edge
(appended after MAH-006's boost — earlier areas keep
theirs). No trees invented. The Khula Manch field is the
mapped grass polygon (identity MEDIUM confidence — no name
in the data); its wall + goalposts build only where the
polygon classifies (streamed world + demo). Ground
treatment is the existing road-wear/lanes shader work — no
new shader branches (zero worker-boundary risk).

### 8. Materials / lighting — PASS (engine-limited)

The island is plain concrete with the verified B/W kerb
ring; the field wall is plain low concrete (construction
detail UNVERIFIED). One merged Lambert mesh
(`detail-madann-chowk`) — bench stays at 29 draw calls.
Existing sun/lighting/shadow systems untouched; all 4
colour modes compile with 0 shader errors.

### 9. Animation — PASS (engine-limited)

Traffic and pedestrians animate through the junction with
the existing systems (collision sliding, walk cycles,
riders); idlers stand with the rigged cast's idle motion.
Deterministic spawn is test-asserted. No new animation
systems added.

### 10. Aerial + ground views — PASS

The junction reads correctly from the air (4-arm cross,
island at the curve apex, field NW) and at ground level
(island + B/W kerbs, shopfront corners, bike rows, benches/
bins at raised density). Six camera waypoints are recorded
(reference §8). No screenshots sent (standing user rule —
text reports only).

### 11. Neighbouring-area continuity — PASS

Boundary ownership is recorded and enforced by
construction: MAH-002 owns the grid interior, MAH-007 the
junction/island/field corner/N arm/corner frontages; the
`skipEarlier` guard keeps MAH-001/002 kerb sample points
byte-identical; traffic boosts OR once; people tier ranks
below MAH-006; landscape boost runs after MAH-006's.
park.ts / municipal.ts / busStation.ts / hospital.ts /
districtAdmin.ts / mahendraParks.ts and the controls code
are untouched; hand pumps untouched. All 348 tests pass,
including every earlier area's suite.

### 12. Save / backup — PASS (process)

All work is in the agent clone working tree
(`~/workspace/3d-map`), uncommitted, for the parent's
laptop sync/commit/push flow (one-by-one, PR to main with
Pradip as reviewer). AREA-PROGRESS.md carries the MAH-007
row. No git operations were performed by this build.

## Code changes (this round)

- **New `src/scene/madannChowk.ts`** — anchors (double-n
  name pattern + junction proximity gate; Khula Manch grass
  classification), junction derivation (shared vertex degree
  ≥3, geometric-crossing fallback), zone + arms, predicates,
  frontage yaw, parametric layout (island, field wall,
  goalposts, idler spots). No hardcoded coordinates.
- **`src/scene/poiDetails.ts`** — `chowkIslandGeometry`
  (two-tier platform + B/W kerb ring + plain pole),
  `fieldWallGeometry`; `attraction` spot branch building
  only at the classified anchor, at most once; merged mesh
  `detail-madann-chowk`. Params appended last.
- **`src/scene/buildCity.ts`** — zone computation; `attraction`
  added to POI_DETAIL_KINDS with `madannChowkYaw`; zone
  passed to streetDetails + poiDetails.
- **`src/scene/streetDetails.ts`** — zone param appended
  last; `inMc` OR'd into bench (0.8) / dustbin (0.65)
  densities; bike-row/kerb-stone block extended to
  chowk-qualified roads with the `skipEarlier` guard
  (MAH-001/002 sample points unchanged).
- **`src/scene/traffic.ts`** — zone param appended last;
  `inChowkBand` OR'd into the +0.24 vehicle boost and the
  ×1.8 pedestrian want + everyday palette.
- **`src/scene/people.ts`** — route tier 0.03125 for routes
  touching the disc (below MAH-006), filter exemption, 3
  idlers appended last.
- **`src/scene/landscape.ts`** — mature-tree boost for real
  OSM trees in the disc, appended after MAH-006's boost.
- **`src/scene/CityScene.ts`** — Traffic zone param appended
  last (only change).
- **`src/data/demo.ts`** — demo Madann Chowk POI (kind
  `attraction`) on a grid junction + NW grass field.
- **`tests/madannChowk.test.ts`** — 15 tests (anchors incl.
  single-n rejection, zone derivation incl. crossing
  fallback + island gate, layout, predicates, demo build,
  traffic density + determinism).
- **`tools/mah007-inventory.ts`** — snapshot + demo passes
  (zone, arms, counts, boundary ownership, structures,
  waypoints).
- **Docs** — `MAH-007-GEOGRAPHIC-REFERENCE.md`,
  `MAH-007-QC-REPORT.md` (this file), AREA-PROGRESS.md
  MAH-007 row.

## Remaining gaps (why FULLY COMPLETED is not claimed)

- **Island dimensions** are a scale-bar estimate (8–12 m
  diameter ±30%); the model uses r 5 m parametrically.
  Central feature identity UNVERIFIED (plain pole; no
  statue name). The NW garden-edge statue/plinth (Street
  View) is UNVERIFIED and unmodelled.
- **Khula Manch field features** (wall, goalposts) build
  only where the grass polygon survives clipping — streamed
  world + demo; the bundled snapshot keeps only the island
  (polygon clipped to ~808 m² < 5,000 m² gate). Field
  identity is MEDIUM confidence (no name in the data).
- **Campus Rd N arm** is clipped ~9 m north of the junction
  in the snapshot; the full road to NH01 is live in the
  streamed world only.
- **Road widths** come from the data (6.6 m); imagery reads
  Airport Rd at ~12–15 m (recorded discrepancy — the data
  governs, nothing invented).
- **Building heights heuristic; no shop identities** (the
  snapshot carries no retail tags) — per-building floors
  beyond the 2–4 range are UNVERIFIED.
- **Airport Rd arm zebra markings** UNVERIFIED in imagery;
  the engine's generic junction zebras remain (pre-existing
  behaviour, not MAH-007's).
- **Drainage, streetlight type, exact pole positions**
  UNVERIFIED — existing generic systems apply.
- **NH01 "Madan Chowk"** documented only (reference §7) —
  its local name is UNVERIFIED; it belongs to a future
  NH01-corridor area, not MAH-007.
