# AREA-010 — Fields / Rural South + Fish Ponds: Geographic Reference

Date: 2026-12-12 (+0545), Round 72. Method: geographic reference
FIRST, then build, then QC — same MAH method as MAH-001..016 /
AREA-007/009. Sources actually used in this task:
`AREA-PROGRESS.md`, `../DETAIL-PLAN.md` tail, the MAH-013/014
geographic references (south block to fields EST lat
28.9585–28.9595; Kiran Tol / Harit Tole rural farmstead fringe in
paddy), `GOOGLE-EARTH-CATALOGUE-2026-11-29.md` (2026-11-29
imagery study: rectangular paddy/wheat plots with earthen bunds
outside the bazaar, field tracks along bunds, rectangular fish
ponds SW / dark pond rectangles south, irrigation distributaries,
hand pumps NOT observed — do not invent), the bundled Bhimdatta
snapshot, the offline demo dataset, and the data pipelines in
`src/data/osm.ts` / `overtureBase.ts` / `src/scene/landscape.ts`.
**No live Google Earth / Google Maps access was used in this
task** — nothing here claims a fresh Earth browse; real-world
facts are carried from the catalogue / MAH studies or derived
from bundled data, and anything the data cannot establish is
labelled UNVERIFIED. Nothing is invented: no crop names, farm
names, sign texts, or hand pumps.

## 1. What is already covered — and the genuinely missing slice

AREA-010's roadmap line ("Paddy bunds, fish ponds, field
tracks") is partly **already built**, and completed areas stay
unmodified and unduplicated:

- **Landscape base layer** (`landscape.ts`): farmland polygons
  (kind `field`, no sub) already get a per-polygon parametric
  season tint and a **flat** 0.5 m bund ribbon on the polygon
  edge; orchards/vineyards/satellite crop cover correctly get
  no bunds. Water areas already render as still-water polygons
  with damp-field darkening; narrow waterways already get water
  ribbons + moisture-bank ribbons; wide waterways get sand
  banks. Data trees are untouched.
- **MAH-013** owns the residential south block north of the
  fields (walled plots, AREA-009 courtyard); **MAH-014** owns
  the Gobralya-18 frontage + its ≤6 paddy ground patches west
  of the diagonal; **MAH-012** owns the demo-field football
  markings; **MAH-015/016** own canal/river banks. Generic
  systems own road decks (field tracks are data `path` roads,
  already drawn), plot hand pumps (`groundDetails.ts` — kept,
  none added: catalogue says hand pumps were NOT observed in
  imagery), and shop/road signboards.

What none of them built — the genuinely missing slice, and the
whole of this round — is **raised field/pond edge micro-detail
on data polygons in the rural south**: a raised earthen bund
crest profile on data farmland edges (the existing ribbon is
flat), raised pond-bank crests + water-edge stones/reeds on
data water-area polygons (fish-pond type evidenced SW/south;
individual pond identity UNVERIFIED unless the source tags
`landuse=aquaculture`, whose sub this round now preserves),
bank stones/reeds/grass along narrow data waterways only where
they adjoin a qualifying field/pond (irrigation/drainage
channels exist only where the data carries the line — no
channel is invented), edge stones/grass along data `path`
field tracks only where they adjoin a qualifying field/pond,
plus bund-side stones, shrubs, grass tufts and a few corner
trees. No signboards (none evidenced at field/pond scale —
plain-board rule therefore adds none), no hand pumps, no crop
rows/names, no farm buildings, no fences/gates.

## 2. Boundary (WGS84)

- **Real-world extent:** the agricultural south/SW outside the
  bazaar — south of the MAH-013 south block (fields from EST
  lat 28.9585–28.9595, MAH-013), the Kiran Tol / Harit Tole
  paddy fringe west/south-west (MAH-014), rectangular fish
  ponds SW and dark pond rectangles south (catalogue; exact
  pond coordinates UNVERIFIED — none are hardcoded).
- **Derivation (no hardcoded coordinates in code):** a polygon
  qualifies only if (a) it is data farmland (`kind=field`, no
  sub — orchard/vineyard/cover-crop excluded, as bunds are) or
  a data water area of pond scale (100–30,000 m²; lakes/river
  polygons excluded), and (b) its centroid lies in the
  **southern half of the built bbox** (projected z > 0; the
  projection origin is the bbox centre, z = south). Narrow
  waterways (width ≤ 6 m, not intermittent-dry dressing beyond
  the existing dry bed) and `path`-class roads qualify only
  within 30 m of a qualifying field/pond polygon.
- **Snapshot:** bbox S 28.9604 / W 80.1739 / N 28.9676 /
  E 80.1821. One field qualifies — the large SW field polygon
  `overture/lu/9ffae30b-…` (lat 28.959488–28.96144,
  lng 80.170798–80.174736, 41 verts; centroid south of bbox
  centre). The north field (lat 28.969175–28.970086) is
  excluded by the south gate. Snapshot carries **no water
  areas** (0 ponds) and its 3 narrow waterways are the east
  Salghadi stream, >30 m from the qualifying field (0
  channels); one data `path` track adjoins the field and is
  dressed. Pond / channel dressing is streamed-world +
  test-fixture only, recorded honestly.
- **Demo:** `demo/field` (160×100 m, SW) qualifies; the demo
  river (34 m) is not a pond/channel; no demo pond/path.
  Demo geometry ≠ real geometry, recorded as usual.

## 3. Inventory (unique IDs, source / confidence)

All placements parametric on the data polygons/lines (exact
spots estimated — imagery/data pin the types and the edges,
not individual stones/plants); caps keep the merged mesh
inside the bench budget.

| ID | Item | Cap | Source / confidence |
|----|------|-----|---------------------|
| A10-BUND-01.. | Raised earthen bund crest segments (~0.35 m high trapezoid) along data farmland edges, ~18 m spacing | 160 | Bunds VERIFIED (catalogue + landscape ribbon); profile height parametric, UNVERIFIED per field |
| A10-POND-01.. | Raised pond-bank crest segments along data water-area edges (pond scale, south) | 120 | Fish ponds VERIFIED as type SW/south (catalogue); per-pond identity UNVERIFIED unless `sub=aquaculture` |
| A10-REED-01.. | Reed clumps at pond water edge + adjoining narrow-channel banks | 48 | Bank vegetation type from catalogue scrub/weeds at drains; species/presence per pond UNVERIFIED |
| A10-STONE-01.. | Small stones 0.1–0.35 m on bunds, pond banks, channel/track edges | 48 | Field-bund earth / road-edge gravel VERIFIED (catalogue); individual stones parametric |
| A10-SHRUB-01.. | Bund/pond-bank shrubs | 32 | Hedges/scrub VERIFIED as type; species UNVERIFIED |
| A10-GRASS-01.. | Grass tufts on bunds/banks/track edges | 32 | As shrubs |
| A10-TREE-01.. | Corner trees at field/pond polygon corners (alternate corners) | 6 | Plot/field trees VERIFIED as type (mango etc. in plots); species/positions UNVERIFIED; data trees untouched |

Not built (UNVERIFIED / owned elsewhere): crop identity/rows
(no invented crops), irrigation channels where no data line
exists, signboards (none evidenced at this scale), hand pumps
(not observed — existing plot pumps stay), farm buildings/
fences/gates, fish/farm names, MAH-014 paddy patches,
MAH-012 pitch, landscape flat bund ribbons/water surfaces
(deepened, never duplicated).

## 4. Build contract

- Pure layout module `src/scene/fieldsPonds.ts` (no THREE),
  deterministic per seed, own rng stream (append-last; no
  earlier system's stream touched).
- `src/data/osm.ts` + `overtureBase.ts`: preserve
  `sub='aquaculture'` on water areas (was dropped) so fish
  ponds are distinguishable from natural water where tagged.
- Geometry merged into the existing `detail-residential-blocks`
  mesh in `poiDetails.ts` (append-last optional layout param;
  reuses MAH-015 stone/shrub/grass/tree builders) — **no new
  draw call**.
- Skip-guards: south-half gate; field no-sub only; pond area
  window; channel/track adjacency ≤30 m; empty without
  qualifying polygons (snapshot tree hash 167c4fb intact).
- Bench gate ≤40 calls / 300k tris; tests +new; GLSL 3 modes.
