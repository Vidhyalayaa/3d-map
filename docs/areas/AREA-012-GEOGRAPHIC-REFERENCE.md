# AREA-012 — Remaining Outskirts: Geographic Reference

Date: 2026-12-12 (+0545), Round 74. Method: geographic
reference FIRST, then build, then QC — same MAH method as
MAH-001..016 / AREA-007/009/010/011. Sources actually used
in this task: `AREA-PROGRESS.md` (AREA-012 roadmap line
"Remaining outskirts — everything not covered above"),
`../DETAIL-PLAN.md` tail (Rounds 71–73), the MAH-013/014 and
AREA-007/010/011 geographic references,
`GOOGLE-EARTH-CATALOGUE-2026-11-29.md` (2026-11-29 imagery
study: rectangular paddy/wheat plots with earthen bunds
outside the bazaar, field tracks along bunds, scrub/weeds
at drains, road-edge gravel, plot/field trees, hand pumps
NOT observed — do not invent), the bundled Bhimdatta
snapshot + its 8 surrounding tiles, the offline demo
dataset, and the data pipelines in `src/data/osm.ts` /
`overtureBase.ts`. **No live Google Earth / Google Maps
access was used in this task** — nothing here claims a
fresh Earth browse; real-world facts are carried from the
catalogue / MAH studies or derived from bundled data, and
anything the data cannot establish is labelled UNVERIFIED.
Nothing is invented: no village/settlement names, no
buildings, no sign texts, no hand pumps.

## 1. What is already covered — and the genuinely missing slice

AREA-012 is the residual roadmap area, so the boundary is
defined by exclusion from data, never by an invented
settlement polygon:

- **Completed areas stay unmodified and unduplicated:**
  MAH-001..016 / AREA-001..011 own the bazaar, lanes, bus
  park, hospital/temple/campus/municipal/district-admin,
  parks, both chowks, eye hospital, NH01 corridor
  (AREA-007), riverfront (AREA-008/MAH-016), residential
  south (AREA-009/MAH-013), fields/ponds rural south
  (AREA-010), airstrip west (AREA-011), and every named
  corridor (Airport / Hospital / Eye Marg / University /
  Science Campus / Mahendra). Generic systems own road
  decks, mapped walls/fences + transmission
  (`infrastructure.ts`), plot walls/gates/hand pumps
  (`groundDetails.ts` — existing pumps kept, none added:
  catalogue says hand pumps were NOT observed), data
  trees/buildings, direction signs at through-road
  junctions, and the landscape flat bund ribbons/water.
- **Genuinely missing slice (this round, missing only):**
  verge micro-detail where the built town thins into open
  land — unnamed low-density roads that adjoin data open
  land (farmland / orchard / vineyard / forest / scrub /
  meadow / wetland polygons). No completed round dresses
  that settlement-edge interface: AREA-010 dresses only
  south-half field/pond edges and their adjoining
  tracks/channels; AREA-007 only the named NH01 corridor;
  AREA-011 only a wide dirt runway centreline.

## 2. Boundary (WGS84, derived from data — no hardcoded coordinates)

- **Real-world extent:** the fringe around the built core,
  inside the streamed Kanchanpur world
  (`WORLD_BBOX` S 28.5507237 / W 80.0570812 /
  N 29.1373657 / E 80.5572489). The bundled evidence
  window is the snapshot bbox **S 28.9604 / W 80.1739 /
  N 28.9676 / E 80.1821** plus its 8 tiles, union
  **S 28.9532 / W 80.1657 / N 28.9748 / E 80.1903**.
  No village name or settlement boundary is claimed —
  the data carries none for this fringe (UNVERIFIED).
- **Derivation in code (per built section, append-last):**
  a road sample qualifies only if ALL hold —
  (a) road is **unnamed** (named = a MAH corridor),
  class residential/service/path, width ≤ 9 m (a wide
  dirt path is the AREA-011 runway, never grabbed), not
  bridge/tunnel (bridges are MAH-015/016);
  (b) the sample lies within **35 m of a data open-land
  polygon** (field incl. orchard/vineyard, forest, or
  grass with sub scrub/meadow/wetland; park/pitch/plaza/
  parking/water/sand and satellite cover-* tints never
  qualify — parks/campus/ponds/river are owned);
  (c) it is **low-density fringe**: ≤ 8 data building
  centroids within 60 m (dense town fabric is MAH-owned);
  (d) it is not AREA-010's slice: samples adjoining only
  a south-half farmland polygon (centroid z > 0, the
  AREA-010 gate) are skipped — south field/pond edges
  stay AREA-010's. North/east/west field edges and
  forest/scrub/meadow/wetland edges anywhere are the
  missing slice.
- **Snapshot evidence (measured 2026-12-12):** 5 open-land
  polygons (3 forest, 2 field — the south field is
  AREA-010's, the north field at lat ≈28.969–28.970 is
  not); **36 qualifying 18 m samples on 10 unnamed
  roads**. Surrounding tiles (same rule): e 32/6 roads,
  n 0/0, ne 8/2, nw 49/7, s 1/1, se 27/3, sw 59/8,
  w 17/3 — the fringe is real in the streamed data and
  thins exactly where the town is dense (north tile: 0).
- **Demo:** the demo field is south-half (AREA-010's) and
  its grass areas are pitch/park/cricket (excluded), so
  the demo layout is **empty** (measured) — demo geometry
  ≠ real geometry, recorded as usual; bench/pins are
  re-measured, not assumed.

## 3. Inventory (A12-* IDs, source / confidence)

All placements parametric on the data road/open-land
edges (exact spots estimated — data pin the roads, the
open land and the low density, not individual stones);
caps keep the merged mesh inside the bench budget.

| ID | Item | Cap | Source / confidence |
|----|------|-----|---------------------|
| A12-KERB-01.. | Plain verge kerb blocks at the road edge (open-land side) | 40 | Road-edge gravel/kerbs VERIFIED as type (catalogue); individual blocks parametric, UNVERIFIED |
| A12-MRK-01.. | Plain verge marker posts (no lettering/numbers) | 24 | Generic plain marker class; placement parametric, UNVERIFIED |
| A12-SGN-01.. | Plain signboards at fringe road/open-land junctions (no lettering) | 4 | Standing signboard rule (evidenced/plain); text UNVERIFIED — none rendered |
| A12-WALL-01.. | Short plain wall stubs ONLY where a data barrier line ends near a qualifying sample | 12 | Data barrier endpoint = evidenced wall/fence end; stub profile parametric. Mapped barriers themselves stay infrastructure.ts |
| A12-GATE-01.. | Plain gate posts ONLY at those same data barrier endpoints | 12 | As walls; no gate invented without a data barrier |
| A12-STONE-01.. | Small verge stones 0.1–0.35 m | 48 | Road-edge gravel VERIFIED (catalogue); individual stones parametric |
| A12-SHRUB-01.. | Verge shrubs (open-land side) | 32 | Scrub/hedges VERIFIED as type; species UNVERIFIED |
| A12-GRASS-01.. | Grass tufts on the verge | 32 | As shrubs |
| A12-TREE-01.. | Sparse verge trees (open-land side, away from data trees) | 6 | Plot/field trees VERIFIED as type; species/positions UNVERIFIED; data trees untouched |

Not built (UNVERIFIED / owned elsewhere): village or
settlement names/boundaries, buildings/houses, hand
pumps (not observed — existing plot pumps stay, none
added; no data POI kind evidences a pump), signboard
lettering, crops/crop rows, field/pond bund crests
(AREA-010), NH01 markers/kerbs (AREA-007), runway
markers/fence (AREA-011), mapped walls/fences
(infrastructure.ts), named-corridor frontage (MAH-009..
014).

## 4. Build contract

- Pure layout module `src/scene/outskirts.ts` (no THREE),
  deterministic per seed, own rng stream (append-last; no
  earlier system's stream touched).
- Geometry merged into the existing
  `detail-residential-blocks` mesh in `poiDetails.ts`
  (append-last optional layout param; reuses MAH-015
  stone/shrub/grass/tree builders + plain kerb/marker/
  sign/wall/gate profiles) — **no new draw call**.
- Skip-guards: unnamed + width/class/bridge/tunnel gate;
  open-land adjacency ≤ 35 m; density ≤ 8 buildings/60 m;
  AREA-010 south-field exclusion; empty without
  qualifying samples (snapshot tree hash 167c4fb intact).
- Bench gate ≤ 40 calls / 300k tris; tests +new; GLSL
  3 modes. Agent clone only — queued after rounds 61–73,
  one commit; nothing pushed this round.
