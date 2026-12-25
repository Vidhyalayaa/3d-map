# MAH-002 — Planned Market Lanes: QC Report

**Date:** 2026-11-30. **Scope:** MAH-002 only (grid rectangle minus the
MAH-001 disc). MAH-001 behaviour, AREA-002…012, and everything outside
the rectangle are untouched by design and by guard (see §11).
**Reference:** `MAH-002-GEOGRAPHIC-REFERENCE.md` (boundary, inventories
MAH002-RD/BLD/JN/TR, boundary-ownership record, waypoints).
**Inventory tool:** `tools/mah002-inventory.ts`.

## Status sequence (honest)

- [x] Geographic identification from imagery (2026-11-30 study)
- [x] Zone derivation from data (no hardcoded coordinates)
- [x] Inventory generated (77 roads, 199 buildings, 24 junctions, 17 trees)
- [x] Boundary-ownership record vs MAH-001 (11 roads, 33 buildings)
- [x] Code implemented (zone-gated, disc-excluded)
- [x] Tests added (11 new; 259/259 total pass)
- [x] Verification run (typecheck / tests / build / bench)
- [x] QUALITY INSPECTION (this report)
- [ ] FULLY COMPLETED — **not claimed** (data/engine limits below)

## Verification (all run 2026-11-30, agent clone working tree)

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | **259/259 pass** (248 before + 11 new `tests/marketLanes.test.ts`; all `tests/bazaar.test.ts` MAH-001 tests still pass) |
| `npm run build` | clean |
| Bench (demo, before) | 29 draw calls / 187,836 triangles (single run) |
| Bench (demo, after) | **29 draw calls** / 188,556 and 188,616 triangles (two runs) — budget ≤40 / ≤300,000 ✓ |
| Bench timing | buildMs ~3,000 / mainThreadMaxMs ~104 over budget — **pre-existing** SwiftShader-on-VM issue, unchanged by this round |

Bench note: the demo city has no bazaar anchor, so the lanes zone is
null there and MAH-002 code is inert; the ±800-triangle run-to-run
variance is the bench's FPS-dependent traffic density, not a geometry
change (draw calls identical at 29).

Snapshot-build instance counts (headless `buildCity` over
bhimdatta.json, instances classified by position):

| Mesh | Total | Disc (MAH-001) | Lanes (MAH-002) | Outside |
|---|---|---|---|---|
| detail-walls-lanes (new) | 498 | 0 | 498 | 0 |
| detail-walls-bazaar | 766 | 636 | 0 | 130 |
| detail-gates-bazaar | 134 | 71 | 52 | 11 |
| detail-power-poles-bazaar | 179 | 64 | 76 | 39 |
| detail-power-poles | 234 | 8 | 15 | 211 |
| detail-transformers | 84 | 24 | 22 | 38 |
| detail-vendor-carts | 200 (cap) | 176 | 22 | 2 |
| detail-parked-bikes | 617 | 385 | 217 | 15 |
| detail-kerb-stones | 127 | 48 | 59 | 20 |
| detail-leaf-litter | 165 | 42 | 52 | 71 |

Walkers by position (Traffic with zone, as the app constructs it):
disc 70, **lanes 90**, outside 145 (total 478); vehicles 734. Before
this round: lanes 48 walkers, 685 vehicles. Snapshot-build triangles:
633,874 → 672,934 (+39,060, the lanes detailing; the bench budget is
measured on the demo city and is unaffected).

## 12-point inspection

### 1. Geographic accuracy — PASS (within data limits)
Zone derived from the real bounding roads (Airport Rd north, Eye
Hospital Marg south, सडक ५ west, सडक १ east) with medians + 15 m
margin; imagery corners recorded in the reference. The derived
rectangle runs ~25–50 m larger than the imagery corner reads (margin +
medians + lane lean + read error) — documented, and shader masks fade
at the edge. No coordinates invented.

### 2. Building coverage — PASS
All 199 zone buildings inventoried (MAH002-BLD-001…199) with footprint,
position, height, derived levels, archetype, roof, shopfront signal.
150 carry the shopfront signal and get deep treatment. Heights are
heuristic (data limit, recorded).

### 3. Road connectivity incl. MAH-001 boundary — PASS
The 5 lanes and E–W roads are continuous across the disc boundary
(same underlying road geometry; ownership splits are recorded, not
cut). 2,355 m of road length is MAH-002-owned. The spine's centre
dashes/zebra already render via the existing markings system
(verified present in the snapshot build's `markings` mesh).

### 4. Architectural detail — PASS (engine-limited)
Deep shopfronts reused from MAH-001 for zone shops: per-building
id-seeded paint variation, awnings, display windows, threshold strips,
shop light fixtures, roller-shutter variation. Walls in the zone get
weathered plaster + concrete coping in their own mesh
(`detail-walls-lanes`, own cap so the disc's wall budget is untouched);
52 detailed gates. **Engine limit:** rooftop deep detail (clotheslines)
stays bazaar-only — its shared cap (300) is already saturated with 0
instances in disc/lanes, so extending it could steal slots from
outside buildings. Documented, not hidden.

### 5. Human realism — PASS (engine-limited, standing rule applied)
Lanes walkers 48 → 90 in the snapshot build; expected ≈133 at peak
profile (app formulas). Zone paths use the bazaar clothing palette,
tight footpath line (3.6–4.2 m on 6.6 m lanes), adult proportions, two
skin tones — the existing real-human system, extended, not replaced.
PeopleManager cast routes now rank bazaar > lanes > other (bazaar
routes keep absolute priority). Nobody removed or abstracted.

### 6. Vehicle realism — PASS (engine-limited)
Lanes paths carry the market traffic boost (+0.24, same as disc):
expected moto ≈211, tempu ≈95, bicycle ≈28, car ≈14 in the zone.
Correct scale, wheels on ground, riders on motos/tempos/bicycles —
existing system.

### 7. Vegetation / terrain — PASS (data-limited)
17 real OSM trees in the zone get the mature street-tree scale (tapering
at the grid edge) + bark tint variation; fallen-leaf litter under
mature zone trees (52 discs). Ground shader adds damp soil, dust
drift, two-scale gravel speckle, weed flecks across the zone. No trees
invented; the grid is densely built and the data carries few.

### 8. Materials / lighting — PASS (engine-limited)
Bazaar-grade road wear in the zone (cracks, potholes, repairs, edge
crumble, kerb weeds, wet drains, dusty tracks) and matching ground
micro-detail, via the visualPatches pattern (numeric userData,
re-applied in serialize.ts). All 4 colour modes covered: Realistic
mode gained LANES_ASPHALT / LANES_SOIL branches. Night lighting uses
the existing lamp system (zone lamps already placed by streetDetails).

### 9. Animation — PASS (engine-limited)
Walkers and vehicles animate on lanes paths; crown sway (existing
patch) applies to the boosted zone trees. No new animation system.

### 10. Aerial + ground views — PASS
6 camera waypoints recorded with WGS84 (3 aerial, 3 street). From the
air the zone reads as one continuous grid with the disc (same fabric,
same detailing language); at street level the lanes carry shopfronts,
poles/wires, bikes, carts and people like the disc's gallis.

### 11. Boundary continuity / ownership — PASS
Full record in the reference §7: 11 roads cross the disc boundary
(owner runs at 1 m sampling), 33 buildings straddle it (centroid
ownership: 15 MAH-002, 18 MAH-001). Predicates are disjoint by
construction and swept by test. Disc-geometry guards, added after
measurement showed leaks:
- **Poles:** roads whose midpoint is in the lanes but which cross the
  disc (4 roads: सडक २/४/५ segments + 1 unnamed) keep pre-MAH-002
  pole spacing/heads whole — disc pole positions unchanged (per-road
  rng makes this exact). Tradeoff: those roads' lanes portions keep
  standard 35 m spacing.
- **Kerb stones / bike rows:** lanes-qualified roads skip sample
  points inside the disc.
- **Vendor carts:** lanes anchors keep 9 m clear of the disc boundary
  (cart/bike offsets ≤8.5 m), so no lanes cart lands in the disc —
  disc cart count back to exactly 176, as before.
- **Shaders:** lanes masks are multiplied by a disc-exclusion fade
  (0 inside the disc), so the disc never gets double treatment.
- **Traffic (simulation-level, documented):** Traffic spawns from one
  shared rng stream, so populating the lanes shifts exact walker/
  vehicle counts city-wide (disc walkers 63 → 70 in the snapshot
  build; disc boost/want/clothing unchanged, disc stays
  market-dense). This is the same effect as loading a new streamed
  tile and is unavoidable without restructuring the spawn system.

### 12. Save / backup — PASS (process)
Working tree only — nothing committed or pushed. Inventory is
re-runnable from the checked-in tool; reference + this report live in
the repo root beside the MAH-001 docs. AREA-PROGRESS.md updated.

## Code changes (this round)

- **NEW `src/scene/marketLanes.ts`** — zone derivation + predicates
  (`marketLanesZone`, `inMarketLanes`, `inMarketLanesRect`,
  `laneNumber`).
- `src/scene/buildCity.ts` — compute zone once; pass to roads/street/
  power/buildings; vendor pass 1b (lanes anchors, sub-cap 120,
  appended last, 9 m disc margin).
- `src/scene/buildings.ts` — `inLanes` paint jitter, `inLanesShop`,
  deep shopfronts for zone shops (rooftop deep stays bazaar-only).
- `src/scene/streetDetails.ts` — dustbin density + kerb/bike rows in
  zone; disc-skip guard on lanes-qualified roads.
- `src/scene/powerDetails.ts` — bazaar-density poles/heads/
  transformers in zone; disc-crossing guard.
- `src/scene/groundDetails.ts` — `detail-walls-lanes` (own cap 1500),
  detailed gates in zone, leaf litter on own rng stream.
- `src/scene/landscape.ts` — zone compute; ground-tone lanes branch;
  mature tree boost + bark tints (own rng stream) in zone.
- `src/scene/visualPatches.ts` — lanes ground micro-detail branch
  (rect mask × disc exclusion), cache key `Ml`.
- `src/scene/roads.ts` — lanes road-wear branch; `buildRoads` param.
- `src/scene/serialize.ts` — re-apply lanes patches from userData.
- `src/scene/realistic.ts` — LANES_ASPHALT / LANES_SOIL for Realistic
  mode, cache key `Ml`.
- `src/scene/traffic.ts` — zone param, `inLanesBand`, market boost +
  walker want/clothes for lanes paths.
- `src/scene/people.ts` — cast-route score bazaar 2 / lanes 1 / else 0.
- `src/scene/CityScene.ts` — pass zone to Traffic.
- **NEW `tests/marketLanes.test.ts`** — 11 tests (derivation, null
  cases, laneNumber, predicate disjointness sweep, disc-split
  ownership, traffic population + determinism).
- **NEW `tools/mah002-inventory.ts`** — inventory generator.
- `MAH-002-GEOGRAPHIC-REFERENCE.md`, this report, AREA-PROGRESS.md note.

## Remaining gaps (why FULLY COMPLETED is not claimed)

1. **Heights/floors are heuristic** for all 199 buildings (no measured
   data); shop/business identities unknown (snapshot untagged).
2. **Spine width:** RAM SHAH PATH-2 is ~9–11 m in reality; the snapshot
   carries 6.6 m for every road, so the rendered spine is narrower
   than reality. Its identification with अस्पताल रोड is probable,
   unverified.
3. **Street-1's northern half** is absent from the snapshot (bbox/data
   edge); it renders in the streamed world only.
4. **Rooftop clotheslines** not extended to the zone (shared cap
   saturated — engine limit, §4).
5. **4 disc-crossing roads** keep standard pole spacing on their lanes
   portions (disc-preservation guard, §11).
6. **Traffic counts shift city-wide** by rng-stream position when the
   zone exists (simulation-level, §11); disc detailing itself is
   unchanged.
7. UNVERIFIED list in the reference §11 (road names, one-way rules,
   exact widths, MINI MARKET form, post-imagery changes).
