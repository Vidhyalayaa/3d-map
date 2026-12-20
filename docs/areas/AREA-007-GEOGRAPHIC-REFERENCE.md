# AREA-007 — NH01 Highway Corridor (North): Geographic Reference

Date: 2026-12-12 (+0545), Round 71 / Stage 9. Method: geographic
reference FIRST, then build, then QC — same MAH method as
MAH-001..016 / AREA-009. Sources actually used in this task: the
MAH-009 geographic reference + verification notes (2026-11-30
imagery study), MAH-015 reference (2026-12-08 imagery cross-check),
MAH-003/005/016 references for overlaps, `AREA-PROGRESS.md`,
`../DETAIL-PLAN.md` tail, the bundled Bhimdatta snapshot, the offline
demo dataset, and the data-derived zones in
`src/scene/highwayFrontage.ts` / `madanChowk.ts`. **No live Google
Earth / Google Maps access was used in this task** — nothing here
claims a fresh Earth browse; every real-world fact is carried over
from the MAH-009/015 studies or derived from bundled data, and
anything the data cannot establish is labelled UNVERIFIED.
Nothing is invented: no invented locations, dimensions, names,
businesses, sign texts, or hand pumps.

## 1. What is already covered — and the genuinely missing slice

AREA-007's roadmap line ("Petrol pump, EV chargers, milestones,
canal crossings") is largely **already built** by completed areas,
which stay unmodified and unduplicated:

- **MAH-009 Mahendra Highway Commercial Frontage** owns the
  corridor band itself: zone derivation (Mahendra-named
  motorway/primary/secondary, 60 m half-width, junctions from the
  road graph), formal bus shelter E of Baramdev, speed-20 sign at
  Hospital Link (plain board), dirt apron opposite the Bus Park
  (ground only), tempu stand Campus–City Hall N, dense power band
  (poles/wires/junction transformers), bench/bin/bike density,
  mature-tree boost, traffic/idlers. Petrol pumps (Seti Mahakali
  Oil Store dark canopy, Bipin Oil Store rusty canopy — green
  canopy NOT VERIFIED, never used) and EV chargers (1 per POI,
  physical count UNVERIFIED) are built by `poiDetails.ts` inside
  this corridor.
- **MAH-015 Madan Chowk (single-n) + NH01 canal bridge** owns the
  NW terminus disc (r = 130 m on the bridge centre): post-and-rail
  parapets, wing walls, 16 B/W approach kerb blocks, plain green
  direction sign, 2 plain NH01 route markers, floodlight, NW dirt
  apron + timber piles, canal-bank stones, bank/verge planting,
  corner trees.
- **MAH-016 riverfront** owns the Mahakali crossings west; its
  12 m-canal gate keeps it separate from this corridor.
- **Generic systems** already in the corridor: kilometre
  milestones + manhole covers on primary roads
  (`streetDetails.ts`), road decks/markings/kerbs/drains
  (`roads.ts`), shopfront signboards + hoardings (buildings /
  details), data trees (landscape, untouched), hand pumps
  (`groundDetails.ts` — none observed on NH01 shoulders; none
  added here, existing ones stay).
- **MAH-003** owns the Bus Park block + spillover buses;
  **MAH-004/005** own City Hall / District Admin blocks south;
  **MAH-001/002/007** own the bazaar grid / Madann Chowk (double-n,
  never conflated with Madan Chowk).

What none of them built — the genuinely missing slice, and the
whole of this round — is **junction-approach and shoulder verge
micro-detail along the corridor between the MAH-015 disc and the
eastern junctions**: plain NH01 route-marker signboards at
junction approaches (sign type evidenced MAH-009/015, lettering
illegible — plain boards only), B/W kerb blocks at junction
corners (type evidenced MAH-007/015), small verge stones, and
shrub/grass planting + a few corner trees on the dirt shoulders
(2–5 m, MAH-009) away from frontage plots. No new bridges or
culverts: the only evidenced canal crossing is MAH-015's; any
other crossing structure is UNVERIFIED and not modelled. No new
gates/walls/hand pumps: none evidenced at corridor scale beyond
the compound interfaces MAH-004/005 own.

## 2. Boundary (WGS84)

- **Corridor:** NH01 (Mahendra Rajmarg) core segment, Madan Chowk
  canal bridge centre **28.975246 N, 80.171375 E** → Baramdev Rd
  junction **~28.967976 N, 80.193071 E**, ~2.26 km (MAH-009 study;
  extended urban frontage to ~28.965179, 80.201736 is outside this
  slice — name UNVERIFIED there). Carriageway 7.5–9.0 m ±1.5 m,
  2 lanes, NO median, dirt/gravel shoulders 2–5 m, Mahakali Canal
  parallel 80–120 m north.
- **Band:** the MAH-009 zone band (60 m half-width from the
  data centreline); this slice builds only on the shoulders
  (width/2 + 1.2…3.4 m) and junction corners inside it.
- **Exclusion:** the MAH-015 disc (r = 130 m) — every item is
  skip-guarded out of it (append-last; MAH-015 geometry/counts
  unchanged). Junctions inside the disc get nothing here.
- **Derivation:** no hardcoded coordinates in code. The slice
  derives from the MAH-009 `HighwayZone` (Mahendra-named roads,
  ≥200 m gate, graph junctions with data names) plus the optional
  MAH-015 exclusion disc. Snapshot: **null** (bbox north 28.9676
  stops south of NH01; 0 Mahendra-named primary roads — MAH-009
  inventory). Live in the streamed world (OSM NH01, subject to
  the recorded name-activation risk) and the demo ("Demo Mahendra
  Highway", width 20.8 m ≠ real 7.5–9.0 m, recorded).

## 3. Inventory (unique IDs, source / confidence)

All placements parametric on the derived zone (chainage/side
estimated — imagery pins the types and relative arrangement, not
exact spots); caps keep the merged mesh inside the bench budget.

| ID | Item | Cap | Source / confidence |
|----|------|-----|---------------------|
| A07-SIGN-01.. | Plain NH01 route markers, 2 per junction approach (both shoulders, ~14 m before the junction) | 12 | Sign type VERIFIED (MAH-009/015); text illegible → plain board, no numerals; exact chainage UNVERIFIED |
| A07-KERB-01.. | B/W kerb blocks, 4 per junction (both shoulders, ±6 m) | 24 | Type VERIFIED (MAH-007 B/W kerbs, MAH-015 approach blocks); per-junction presence UNVERIFIED |
| A07-STONE-01.. | Small verge stones 0.1–0.35 m scattered on both dirt shoulders between junctions | 48 | Shoulder material VERIFIED dirt/gravel (MAH-009); individual stones parametric |
| A07-SHRUB-01.. | Shoulder shrubs (planting palettes shared with MAH-015) | 32 | Verge planting type VERIFIED (MAH-015 extension); species UNVERIFIED |
| A07-GRASS-01.. | Grass tufts on shoulders | 32 | As shrubs |
| A07-TREE-01.. | Corner trees at alternate junctions, north shoulder set back ~9 m | 4 | Mature corridor trees VERIFIED (MAH-009 boost); species/positions UNVERIFIED; data trees untouched |

Not built (UNVERIFIED / owned elsewhere): further canal
crossings/culverts, milestones (generic system owns), petrol/EV
(poiDetails owns), direction-sign lettering, shop boards
(shopfront systems own), gates/walls/hand pumps on shoulders
(none evidenced), drainage structures beyond `roads.ts`.

## 4. Build contract

- Pure layout module `src/scene/nh01Corridor.ts` (no THREE),
  deterministic per seed, rng stream independent of every earlier
  system (append-last).
- Geometry merged into the existing `detail-mahendra-highway`
  mesh in `poiDetails.ts` reusing MAH-015 geometry builders —
  **no new draw call**.
- Skip-guards: MAH-015 disc exclusion; items only at derived
  junctions / on derived shoulders; empty without a highway zone
  (snapshot unchanged, hash 167c4fb intact).
- Bench gate ≤40 calls / 300k tris; tests +new; GLSL 3 modes.
