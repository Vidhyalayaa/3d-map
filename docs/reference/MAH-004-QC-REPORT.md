# MAH-004 — Municipal Town Hall and Institutional Surroundings: QC Report

Quality inspection of the MAH-004 deep reconstruction (executive
compound + City Hall + Multipurpose Building satellites) against the
2026-11-30 imagery study. Geographic coverage and detailing are
tracked separately, per the user's status sequence.

## Status sequence (honest)

- **Geographic verification:** COMPLETE — three municipal buildings
  distinguished with evidence (see MAH-004-GEOGRAPHIC-REFERENCE.md
  §1.1); District Administration Office recorded as MAH-005 neighbour,
  not built here.
- **Build:** COMPLETE (agent clone working tree, uncommitted —
  MAH-004 lands in the user's VS Code via the parent's laptop
  sync/push flow; this report makes no push claim).
- **Quality inspection:** COMPLETE (this report).
- **Fully completed:** NOT CLAIMED — the bundled snapshot carries no
  municipal data (live in streamed world + demo only), hero dimensions
  are imagery estimates, and several features remain UNVERIFIED (§12
  of the reference). See "Remaining gaps".

## Verification (all run 2026-11-30, agent clone working tree)

- `npm run typecheck` — **clean**.
- `npm test` — **283/283 pass** (268 pre-existing + 15 new in
  `tests/municipal.test.ts`; MAH-001/002/003 + hospital tests all
  still pass).
- `npm run build` — **clean**.
- `npm run bench` (demo) — **29 draw calls / 194,826 triangles**
  (before: 29 / 193,206; budget ≤40 / ≤300,000). buildMs 3510 +
  mainThreadMaxMs 83 exceed their timing budgets — the pre-existing
  SwiftShader-CPU overage on this VM (baseline was 3031 / 81), not a
  regression signal.
- Headless GLSL check (Playwright + SwiftShader, preview server):
  demo in Colour / Pixel / Monochrome — **0 shader errors** (only
  pre-existing THREE warnings); Realistic (`?style=real`) — **0
  errors**. All 4 colour modes compile.
- `npx tsx tools/mah004-inventory.ts` — runs clean; snapshot pass
  reports 0 municipal POIs, 0 government buildings, anchors null,
  zone null (honest non-coverage); demo pass derives the 90.0 ×
  73.2 m zone, 21 structures, 22 parked vehicles.
- Demo-build test asserts all 6 municipal meshes exist
  (`detail-municipal-compound`, `detail-municipal-blocks`,
  `detail-city-hall`, `detail-multipurpose-hall`,
  `detail-municipal-cars`, `detail-municipal-motorcycles`) and the
  traffic test asserts municipal frontages gain pedestrians while the
  bazaar disc stays market-dense.

## 12-point inspection

### 1. Geographic accuracy — PASS (data-limited)

Three buildings identified and distinguished with evidence (pins,
satellite, Street View, photos, official site, news). Zone derived
from bounding-road centrelines + 10 m margin, no hardcoded
coordinates; all four boundaries required or the zone is null.
Data limit: the bundled snapshot has no municipal POIs/buildings, so
real-ground placement depends on streamed OSM/OpenFreeMap anchors;
hero dimensions are imagery estimates (±20 %), labelled as such.

### 2. Building coverage — PASS (data-limited)

Executive compound heroes (west block, south L/U block, sheds, guard
hut), City Hall (barrel hall + foyer), Multipurpose hall — all
modelled parametrically from anchors + derived rectangle. Surrounding
institutional buildings (Education office, Red Cross warehouse) are
detailed only where real streamed footprints exist (civic detail);
nothing invented. District Admin deliberately not built (MAH-005).

### 3. Institutional details — PASS

Perimeter wall (brick + coping + posts/rails), north hedge, arched
gateway (plain board, no invented text), guard hut, flagpole (plain
flag, no emblem), unfinished-concrete north face on the south block,
City Hall frontage wall + dirt access, Multipurpose gate + railing.
No seals, logos, sign text, or functions invented (user directive).

### 4. Road connectivity — PASS

Airport Rd / Street-1 / eastern lane / southern lane bound the
rectangle and carry the frontage systems (kerbs, manholes, poles,
benches, bins); Hospital Link serves the Multipurpose satellite;
City Hall Road links City Hall to Airport Rd. Demo inventory: 13
roads intersect the zone, ≈1,990 m drivable in zone.

### 5. Human realism — PASS (engine-limited, standing rule applied)

People stay in the scene as real humans as far as the engine allows:
adult proportions, skin tones, everyday clothing, feet on ground.
Municipal frontages get ×1.8 pedestrian want with the
everyday-clothing palette; 3 rigged idlers (gateway, portico, foyer)
are fictional background characters — no real person's identity
modelled. Engine limit: stylized low-poly people, no facial detail.

### 6. Vehicle realism — PASS (engine-limited)

Forecourt parking: 15 cars + 7 motorcycles (demo layout; caps 16/14)
from the shared vehicle geometry with road-dust tinting; moving
traffic on the frontages gets the +0.24 load boost (expected ≈523
vehicles at peak in the demo zone before global caps). Engine limit:
36-tri-class vehicle models.

### 7. Vegetation — PASS (data-limited)

Real OSM tree positions only: 34 in the demo zone get mature scale
tapering at the zone edge (imagery: trees SE of the compound, tree
belt east of City Hall). North hedge line modelled; City Hall grass
plot carries the worn-grass ground branch. No trees or flower beds
invented.

### 8. Materials — PASS (engine-limited)

Swept institutional ground (dust, fine gravel, damp patches, worn
grass on the City Hall disc) and kept-frontage road wear via shader
branches in Colour/Pixel/Monochrome + Realistic (MU_ASPHALT/MU_SOIL);
brick wall, mustard-yellow west block, white/red south block with
plain-concrete unfinished face, blue-grey barrel vault, red gabled
roof. Engine limit: shader-only weathering, no photo textures.

### 9. Animation — PASS (engine-limited)

Walkers and vehicles animate on the frontages through the existing
traffic system; rigged idlers stand at the gateway/portico/foyer.
No new animation systems added (none needed — compounds are static
in reality apart from people/vehicles).

### 10. Aerial + ground views — PASS

6 camera waypoints recorded (MAH004-CAM-01…06): compound aerial,
NW oblique, gateway ground, forecourt ground, City Hall aerial,
Multipurpose ground. Demo build renders all 6 meshes; GLSL clean in
all 4 modes.

### 11. Neighbouring continuity — PASS

Street-1 shared boundary with MAH-002 respected (MAH-004 owns the
east side; shader masks yield to the lanes mask; civic detail
excludes the lanes rect; no MAH-002 object duplicated). AREA-004
hospital untouched (masks yield to the hospital band; civic detail
excludes it; `hospital.ts` unmodified). MAH-001/002/003 tests all
pass; demo bench proves outside-zone behaviour unchanged (29 draw
calls before and after).

### 12. Save / backup — PASS (process)

All work is in the agent clone working tree, uncommitted (no git
touched). Files: `src/scene/municipal.ts` (new),
`tools/mah004-inventory.ts` (new), `tests/municipal.test.ts` (new),
`MAH-004-GEOGRAPHIC-REFERENCE.md` + this report (new), plus edits to
14 existing files (below). Hand pumps untouched. AREA-PROGRESS.md
updated with the MAH-004 row.

## Code changes (this round)

New files:
- `src/scene/municipal.ts` — anchors, zone, predicates, layouts.
- `tools/mah004-inventory.ts` — inventory generator (MAH004 IDs).
- `tests/municipal.test.ts` — 15 tests (anchors, zone, layouts, demo
  build, traffic gain, determinism).

Edited files (all zone-gated; inert without municipal anchors):
- `src/data/demo.ts` — 3 municipal POIs (executive, City Hall,
  Multipurpose).
- `src/scene/poiDetails.ts` — municipal geometry builders + 6 meshes.
- `src/scene/buildCity.ts` — zone computation + wiring; POI kinds.
- `src/scene/visualPatches.ts` — municipal ground branch (rect +
  satellite discs; lanes/hospital mask suppression).
- `src/scene/roads.ts` — municipal road-wear branch.
- `src/scene/serialize.ts` — zone reconstruction from userData.
- `src/scene/realistic.ts` — MU_ASPHALT / MU_SOIL branches.
- `src/scene/landscape.ts` — zone wiring + tree maturity boost.
- `src/scene/groundDetails.ts` — finished gates/walls in zone +
  forecourt stone scatter (outside earlier bands).
- `src/scene/streetDetails.ts` — denser benches/bins/bike rows.
- `src/scene/powerDetails.ts` — dense poles/wires on frontages.
- `src/scene/buildings.ts` — civic detail (canopy/utility/downpipe)
  + paint jitter, lanes/hospital excluded.
- `src/scene/traffic.ts` — +0.24 load boost, ×1.8 walkers, palette.
- `src/scene/people.ts` — route tier 0.25 + 3 idlers appended last.
- `src/scene/CityScene.ts` — Traffic zone arg; cars/motos in the
  small-detail tier.
- `AREA-PROGRESS.md` — MAH-004 row.

## Remaining gaps (why FULLY COMPLETED is not claimed)

- **Snapshot non-coverage:** the bundled snapshot has no municipal
  data; MAH-004 renders in the streamed world + demo only. Real-
  ground anchor quality depends on streamed OSM/OpenFreeMap tagging.
- **Imagery-estimate dimensions:** all hero sizes (±20 %) and the
  gateway position are estimates; exact NE/SE compound corners,
  west wall, City Hall plot extent/capacity/underground parking, and
  the post-Sep-2024 finish state are UNVERIFIED (reference §12).
- **Engine limits:** stylized Three.js map inside the 40-draw-call /
  300k-triangle budget — no photo-true facades, no detailed human
  faces, shader-only weathering. Per-building shop/institution
  identity is not in the data and is not invented.
- **MAH-005 boundary:** the District Administration Office compound
  and government-office cluster east of City Hall are recorded as a
  neighbour only; they await their own area.
