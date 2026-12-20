# AREA-011 — Airstrip Area (West): Geographic Reference

Date: 2026-12-12 (+0545), Round 73. Method: geographic
reference FIRST, then build, then QC — same MAH method as
MAH-001..016 / AREA-007/009/010. Sources actually used in
this task: `AREA-PROGRESS.md` (AREA-011 roadmap line "Dirt
runway (catalogue)"), `../DETAIL-PLAN.md` tail,
`docs/AIRPORT-SPAWN.md` (verified 2026-11-29 against the
live OSM map API), `src/world/airport.ts`, the bundled
Bhimdatta snapshot, the offline demo dataset, and the data
pipelines in `src/data/osm.ts` / `src/scene/explore.ts`.
**No live Google Earth / Google Maps access was used in
this task** — nothing here claims a fresh Earth browse;
real-world facts are carried from the 2026-11-29 OSM/CAAN
verification or derived from bundled data, and anything
the data cannot establish is labelled UNVERIFIED. Nothing
is invented: no terminal/buildings, aircraft, taxiway
layout, runway numbers as lettering, or sign texts.

## 1. Verification: the airstrip IS evidenced — but west of the built bbox

- **Runway (evidenced):** OSM way 27281293,
  `aeroway=runway`, `surface=ground`, `width=30`, endpoints
  **28.9568024 N, 80.1475412 E** and **28.9646475 N,
  80.1456200 E** (WGS84), midpoint 28.96072495 N,
  80.1465806 E, true bearing 347.906° (geometry-derived,
  not the published designation). CAAN profile (edited
  2020-02-12): Mahendranagar Airport VNMN/XMG, runway
  **17/35, 884 m × 30 m**. Aerodrome way 256826445 maps
  the surrounding airport area; the midpoint lies inside
  it. Nearest OSM building vertex ≈83 m from midpoint
  (2026-11-29 response) — no building identity claimed.
- **Outside the current built extent:** the bundled
  snapshot bbox is south 28.9604 / west **80.1739** /
  north 28.9676 / east 80.1821, so the runway
  (80.1456–80.1475 E, ≈2.7 km west of the bbox edge) is
  **not in the snapshot** (0 roads/areas near it; snapshot
  paths are all width-2 tracks) and **not in the demo
  dataset** (no runway path; "Airport Road" there is the
  MAH-010 road, a different feature). It enters the scene
  only when streamed/live data covers the west — the OSM
  pipeline already converts an `aeroway` centreline to a
  `path` road, width clamped 8–60 m, `surface=dirt`, and
  an aerodrome polygon to a `plaza` area.
- **Already covered (unmodified, unduplicated):** the
  runway strip deck itself (roads layer from the data
  centreline), the helicopter gameplay spawn + generic
  strip/centreline marks in `explore.ts` (explicitly "not
  surveyed infrastructure"), MAH-010 Airport Road (the
  road, not the airstrip), generic barriers/power lines
  where data carries them, data trees/buildings.

## 2. The genuinely missing slice (this round, missing only)

Perimeter/approach micro-detail anchored **only** on a
data runway centreline — a road with `cls=path`,
width 15–60 m, length ≥300 m, surface dirt/ground (the
exact shape the OSM aeroway pipeline emits; snapshot/demo
width-2 paths can never qualify). Built:

- plain pale **edge-marker blocks** just outside both
  runway edges + plain **threshold bars** at both ends
  (generic plain markings only — the dirt/ground surface
  carries no evidenced painted centreline, and 17/35 is
  NOT rendered as lettering);
- a parametric **perimeter fence** (posts + two rails)
  offset outside the strip with one **plain gate**
  (posts + barrier arm) at the midpoint side — fence
  line/gate position UNVERIFIED, no surveyed claim;
- plain **perimeter poles** (pole + crossarm, no lamp/
  light claim), one **plain signboard** by the gate (no
  lettering — board text UNVERIFIED), and fence-line
  **stones, shrubs, grass tufts, corner trees**.
- No hand pumps (none evidenced here; existing plot hand
  pumps elsewhere are kept, none added), no buildings,
  aircraft, windsock, taxiway or apron invented.

In the bundled snapshot and demo the layout is therefore
**empty** (bench unchanged); it activates on streamed/
live west data carrying the real centreline, and is
proven in tests on synthetic runway data and on a road
built from the evidenced OSM endpoints above.

## 3. Inventory (A11-* IDs, source / confidence)

| ID | Feature | Source | Confidence |
|----|---------|--------|------------|
| A11-RWY-001 | Runway centreline 28.9568024,80.1475412 → 28.9646475,80.1456200, 30 m, ground | OSM way 27281293 via docs/AIRPORT-SPAWN.md; CAAN 17/35 884×30 | Evidenced (2026-11-29) |
| A11-AER-001 | Aerodrome area (Mahendranagar Airport / VNMN / XMG) | OSM way 256826445 | Evidenced; boundary not re-derived here |
| A11-MRK-* | Edge markers + threshold bars (plain) | Generic plain marking class | Parametric placement; exact markers UNVERIFIED |
| A11-FEN-* | Perimeter fence segments + 1 plain gate | Generic aerodrome perimeter class | Parametric; line/gate UNVERIFIED |
| A11-POL-* | Perimeter poles | Generic plain pole class | Parametric; UNVERIFIED |
| A11-SGN-001 | Plain signboard at gate, no lettering | Standing signboard rule (evidenced/plain) | Text UNVERIFIED — none rendered |
| A11-VEG-* | Fence-line stones/shrubs/grass/trees | Catalogue rural-west vegetation class | Parametric; species UNVERIFIED |

## 4. Boundary (WGS84)

Real extent: the runway strip and its immediate perimeter
around 28.9568–28.9646 N, 80.1456–80.1475 E. Derivation
in code: no hardcoded coordinates — detail derives from
whatever qualifying data centreline is present, offsets
relative to its mapped width; completed areas are never
modified and the layout appends last into the existing
`detail-residential-blocks` merged mesh (no new draw
call).
