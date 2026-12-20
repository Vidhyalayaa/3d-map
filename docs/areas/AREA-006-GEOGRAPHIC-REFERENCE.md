# AREA-006 — Campus / Maidan: Geographic Reference

Date: 2026-12-12 (+0545), Round 75 (final Stage 9 area).
Method: geographic reference FIRST, then build, then QC —
same MAH method as MAH-001..016 / AREA-007/009/010/011/012.
Sources actually used in this task: `AREA-PROGRESS.md`
(AREA-006 line "Siddhanath Science Campus / maidan — Grass
maidan, dirt cricket pitch (catalogue)", NOT STARTED),
`../DETAIL-PLAN.md` tail (Rounds 71–74), the MAH-012 study
(`MAH-012-GEOGRAPHIC-REFERENCE.md` + `universityRoad.ts`
header), `GOOGLE-EARTH-CATALOGUE-2026-11-29.md`, the bundled
Bhimdatta snapshot + its 8 surrounding tiles, the offline
demo dataset, and the data pipelines in `src/data/osm.ts` /
`overtureBase.ts`. **No live Google Earth / Google Maps
access was used in this task** — nothing here claims a fresh
Earth browse; real-world facts are carried from the
catalogue / MAH-012 study or derived from bundled data, and
anything the data cannot establish is labelled UNVERIFIED.
Nothing is invented: no building names, no institutions
beyond data POIs, no sign texts, no hand pumps.

## 1. What is already covered — and the genuinely missing slice

The AREA-006 roadmap line predates the MAH-012 imagery
study, which corrected it: the huge maidan (~300×200 m,
football pitch ~100×60 m EST) between Campus Rd (west) and
Science Campus Road (east) is **Far-Western University /
Siddhanath Multiple Campus ground — NOT Siddhanath Science
Campus** (east, verified pin 28.9541508, 80.1824361, fronts
Science Campus Road). The catalogue's "dirt cricket pitch"
was NOT observed in 1/17/2025 imagery and is never modelled
as fact. Pradip's FWU work exists on `main`, not in this
branch — it is **not duplicated or re-invented here**: FWU /
Multiple Campus POIs never anchor this round, and the FWU
pitch polygons in the south tile are never grabbed (see §2).

Already built in this branch, unmodified and unduplicated:

- `campus.ts` (AREA-006 band): campus centre/yaw from data
  POIs; worn maidan grass shader, dense poles/wires
  (`powerDetails.ts`), student benches/bike rows
  (`streetDetails.ts`), mature shade trees (`landscape.ts`),
  maidan stones (`groundDetails.ts`), cricket pitch +
  pavilion at the band anchor (`poiDetails.ts`, catalogue
  class, untouched this round).
- MAH-012: both corridors, Pusplal apron, **football pitch
  markings** on a qualifying data maidan, Sunrise compound,
  school frontages, stream parapets, idlers, traffic/people
  density. Goalposts/markings on the FWU maidan are
  MAH-012's (markings) / Pradip-on-main's (FWU) — not
  rebuilt here.
- Generic systems: data buildings/trees, mapped
  walls/fences (`infrastructure.ts`), plot walls/gates/hand
  pumps (`groundDetails.ts` — existing pumps kept, none
  added), road decks.

**Genuinely missing slice (this round, missing only):**
campus/maidan **edge micro-detail** at the Science Campus
anchor itself — the interface where data campus paths meet
the anchor ground, and, where the data carries a qualifying
grass/pitch maidan near that anchor, its perimeter:
plain edge kerbs, benches facing the ground, ≤2 plain
signboards (no lettering), path-verge stones/shrubs/grass,
sparse edge trees, wall stubs + plain gates **only** at
data barrier endpoints, and plain goalposts **only** when
the qualifying maidan is data-classed `sub: 'pitch'`
(never on plain grass, never the FWU pitch). No
completed round dresses that edge: MAH-012 dresses the
corridor frontages and the pitch markings, `campus.ts`
dresses the band systems, neither dresses the anchor's
path/maidan perimeter.

## 2. Boundary (WGS84, derived from data — no hardcoded coordinates)

- **Real-world extent:** Siddhanath Science Campus, east of
  Science Campus Road, south of the snapshot bbox. Bundled
  evidence: SE tile (S 28.9532 / W 80.1821 / N 28.9604 /
  E 80.1903) carries the data POI **"Siddanath Science
  Campus"** [sic], kind `university`, at
  **80.182557, 28.954226** (cf. MAH-012 verified pin
  28.9541508, 80.1824361 — same institution, data spelling
  kept, never renamed). South tile (S 28.9532 / W 80.1739 /
  N 28.9604 / E 80.1821) carries the FWU POIs
  ("Far Western University (Central Campus)" 80.177252,
  28.954724; "FarWestern University(FWU)" 80.177187,
  28.955231) and two `grass/pitch` polygons (8,316 m² ring
  83 m from the FWU anchor; second pitch ring 219 m) — that
  is the FWU maidan, excluded here. The bundled snapshot
  (S 28.9604 / W 80.1739 / N 28.9676 / E 80.1821) carries
  5 school POIs, **no Science Campus POI, no pitch** — this
  round is empty there. Campus boundaries (FWU, Science
  Campus) are UNVERIFIED (MAH-012: no continuous walls
  observed) — no boundary wall is invented.
- **Derivation in code (per built section, append-last):**
  (a) **Anchor:** an education POI (kind school / college /
  university / kindergarten / education) whose data name
  matches the Science Campus pattern (`science campus`,
  incl. the Siddanath/Siddhanath spellings) and never
  Multiple Campus / Far-Western / FWU — those names are
  excluded even if combined. Generic schools never anchor
  (that is `campus.ts`'s band fallback, untouched). No
  anchor → empty layout, nothing invented.
  (b) **Campus paths:** data roads class `path`/`service`,
  width ≤ 9 m, not bridge/tunnel, sampled every 18 m
  within **140 m** (CAMPUS_RADIUS) of the anchor. Named
  corridor carriageways (MAH-012) and residential lanes
  (MAH-013) never qualify. SE-tile evidence: a 2 m data
  path 26 m from the anchor qualifies; the 6.6 m
  residential road 26 m away does not.
  (c) **Maidan:** the largest data `grass` area (`field` is farmland, AREA-010's — never a maidan)
  ≥ 4,000 m² (MAH-012 pitch minimum) whose ring lies
  within **200 m** of the Science anchor; `park` (MAH-006),
  water/sand/plaza/parking and satellite cover-* tints
  never qualify. The 200 m gate is what keeps the FWU
  pitch (≈500 m west of the Science anchor) out even in a
  merged streamed section carrying both. SE tile carries
  no qualifying maidan (nearest area: forest, 279 m) — the
  path-edge slice still builds there; the perimeter slice
  activates only where streamed data carries the ground.
  (d) **Goalposts** only when that maidan is data-classed
  `sub: 'pitch'`; plain grass gets edge detail only.
- **Demo:** "Demo Science Campus" (kind `education`) is the
  anchor; the demo pitch (70×45 m) and demo paths are
  measured, not assumed — layout counts recorded in QC;
  demo geometry ≠ real geometry, as usual.

## 3. Inventory (A06-* IDs, source / confidence)

All placements parametric on the data anchor / path /
maidan edges (exact spots estimated — data pin the anchor,
paths and ground, not individual stones); caps keep the
merged mesh inside the bench budget.

| ID | Item | Cap | Source / confidence |
|----|------|-----|---------------------|
| A06-KERB-01.. | Plain edge kerb blocks along maidan ring / campus-path verge | 32 | Road/ground-edge gravel+kerbs VERIFIED as type (catalogue); individual blocks parametric, UNVERIFIED |
| A06-BENCH-01.. | Plain benches facing the maidan / path | 8 | Student benches VERIFIED as type (campus band); spots parametric, UNVERIFIED |
| A06-SGN-01.. | Plain signboards near anchor path samples (no lettering) | 2 | Standing signboard rule (evidenced/plain); text UNVERIFIED — none rendered |
| A06-GOAL-01..02 | Plain goalpost frames at pitch ends, ONLY on data `sub:'pitch'` maidan | 2 | Football pitch VERIFIED (MAH-012 imagery); frames parametric; never on plain grass, never FWU pitch |
| A06-WALL-01.. | Short plain wall stubs ONLY where a data barrier line ends within 140 m of anchor | 8 | Data barrier endpoint = evidenced wall/fence end; stub profile parametric. Mapped barriers stay infrastructure.ts |
| A06-GATE-01.. | Plain gate posts ONLY at those same data barrier endpoints | 8 | As walls; campus boundary UNVERIFIED — no gate invented without a data barrier |
| A06-STONE-01.. | Small edge/path-verge stones | 36 | Maidan/road-edge gravel VERIFIED (catalogue); individual stones parametric |
| A06-SHRUB-01.. | Edge shrubs | 24 | Campus planting VERIFIED as type; species UNVERIFIED |
| A06-GRASS-01.. | Grass tufts at the edge | 24 | As shrubs |
| A06-TREE-01.. | Sparse edge trees (clear of data trees) | 6 | Campus shade trees VERIFIED as type; species/positions UNVERIFIED; data trees untouched |

Not built (UNVERIFIED / owned elsewhere): FWU / Multiple
Campus anything (Pradip on main; MAH-012 markings),
institution or building names beyond data POIs, campus
boundary walls/gates without data barriers, poles (campus
band powerDetails owns them; no pole data), hand pumps
(not observed — existing plot pumps stay, none added; no
data POI kind evidences a pump), signboard lettering,
cricket pitch claims (catalogue superseded by MAH-012),
park interior (MAH-006), corridor frontages (MAH-012).

## 4. Build contract

- Pure layout module `src/scene/campusMaidan.ts` (no
  THREE), deterministic per seed, own rng stream
  (append-last; no earlier system's stream touched).
- Geometry merged into the existing
  `detail-residential-blocks` mesh in `poiDetails.ts`
  (append-last optional layout param; reuses plain
  kerb/sign/wall/gate + stone/shrub/grass/tree builders,
  adds plain bench + goalpost profiles) — **no new draw
  call**.
- Skip-guards: Science-Campus-named edu anchor only
  (Multiple/FWU excluded); path/service ≤ 9 m within
  140 m; maidan ≥ 4,000 m² ring within 200 m; goalposts
  pitch-only; walls/gates barrier-endpoint-only; empty
  without anchor+path/maidan (snapshot tree hash 167c4fb
  intact).
- Bench gate ≤ 40 calls / 300k tris; tests +new; GLSL
  3 modes. Agent clone only — queued after rounds 61–74,
  one commit; nothing pushed this round.
