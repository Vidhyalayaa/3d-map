# AREA-009 — Residential South, Stage 3 AAA test area: Geographic Reference

Date: 2026-12-12 (+0545). Method: geographic reference FIRST, then
build, then QC — same MAH method as MAH-001..016. Sources actually
used in this task: the MAH-013 geographic reference +
verification notes (2026-11-30 imagery study: OSM + Google
satellite/Earth + Street View at 3 points, Sep 2024), the bundled
Bhimdatta snapshot + offline demo dataset, and the data-derived
`src/scene/residentialBlocks.ts` zone. **No live Google Earth
access was used in this task** — nothing here claims a fresh
Earth/Map browse; every real-world fact below is carried over
from the MAH-013 study or derived from the bundled data, and
anything the data cannot establish is labelled UNVERIFIED.
Nothing is invented: no invented locations, dimensions, names,
businesses, or signs.

## 1. What MAH-013 already covers — and what it does not

MAH-013 (Central Residential Blocks, 420/420 tests) already
covers the residential south at area scale, verified with
evidence in `MAH-013-GEOGRAPHIC-REFERENCE.md`:

- WEST block (Janaki Tol side, W of Sadak 5/Campus Rd) and
  SOUTH block (S of Eye Hospital Marg, Campus/Science Campus
  Rd → Shalghadi Rd, S to fields EST lat 28.9585–28.9595):
  regular unnamed E–W lanes, detached walled houses with
  courtyards, rooftop water tanks, plot walls + metal gates,
  corner shops only on main roads, one unfinished frame,
  vacant plots, dense power band, mature-tree boost, 3 idler
  spots. Snapshot derivation: south block 35 lanes / 3,467 m,
  centre 28.961392, 80.180052; 27 plots; 24 junctions.
- The roadmap's Stage 3 list — one walled house, one
  resident, one bike, one mango tree, late-afternoon sun —
  is therefore **already covered at area scale**: the house
  (plot walls/gates/tanks), the resident (MAH-013 idler
  spots, people.ts), the bike (parked-bike rows in the
  south lanes), the mango tree (landscape mango crowns,
  ~35% of non-slim trees), and late-afternoon sun (real
  sun position, `sunState`, dusk colour ramp). None of
  those is rebuilt here.

What MAH-013 did **not** build — the genuinely missing
slice, and the whole of this round — is a **close-up
courtyard**: one single south-block plot detailed at
inspection distance (2 m), i.e. courtyard ground detail
(small stones, clay pots, a bucket at the hand-pump side),
gate hinge/handle hardware, and one individual mango tree
in the plot, validated under late-afternoon sun. No
residential courtyard close-up exists anywhere in the
world: `groundDetails.ts` has courtyard stones only at
the hospital and temple bands, never in a residential
plot; plot gates have no hinges/handles; mango trees
exist only as pooled landscape crowns, never as one
named individual in a plot. That is the test slice.

## 2. Test-slice boundary

- **Anchor plot (A09-PLOT-01):** the south-block plot
  nearest the south-block lane centroid — derived from
  data by `residentialSouthTest.ts` (`residentialSouthTestAnchor`):
  the south block's plots from `residentialBlockZone`, the
  one whose centroid is closest to the south-block centre
  (28.961392, 80.180052 in the snapshot; demo centre
  28.961600, 80.178000). No coordinate is hardcoded in
  the code; the anchor is recomputed from whatever
  dataset is loaded. The plot's own footprint ring,
  dominant-axis frame, gate side (nearest lane) and
  courtyard are all derived from that footprint.
- **Ground-truth anchor point (A09-CAM-01):** the
  verified Street View junction 28.9610073, 80.1807271
  (MAH-013 §3.6, CAM-01) — the only south-block point
  where storeys were verified (1-storey pink, 2-storey
  yellow, 3-storey red). The test camera path starts
  at this junction and walks the lane to the anchor
  plot's gate. Storeys are NOT generalised from it.
- **Bounds:** the anchor plot only — its footprint
  frame + 3.5 m plot margin (the MAH-013 wall line).
  Everything outside that frame is MAH-013's, untouched.
  The south block's southern continuation below the
  snapshot bbox (to fields EST 28.9585) and the
  fields-edge fringe where AREA-010 begins are NOT in
  this slice: they have no snapshot coverage and no
  verified plot to anchor a close-up on, so nothing is
  built there and nothing is invented for them.

## 3. Feature inventory

| ID | Feature | Evidence / rule |
|---|---|---|
| A09-PLOT-01 | Anchor plot (south block, data-derived) | Footprint ring + centroid from `residentialBlockZone` south plots; walls/gates already MAH-013's — never rebuilt |
| A09-CAM-01 | Test camera start, SV junction | 28.9610073, 80.1807271 VERIFIED (Street View, Sep 2024) |
| A09-STN-01..24 | Courtyard small stones (24) | Verified character: courtyard ground is packed earth with scattered small stones (MAH-013 ground character; hospital/temple courtyards already scatter stones this way). Positions deterministic (plot-seeded rng), inside the courtyard, clear of the footprint and the gate path; sizes 0.08–0.22 m EST — parametric, flagged |
| A09-POT-01..03 | Clay pots at the wall base (3) | Verified character: pots at courtyard walls are everyday in Mahendranagar housing (ground-furniture class, same family as MAH-013's verified plot furniture). Exact pots per plot UNVERIFIED — parametric, flagged |
| A09-BKT-01 | Bucket at the hand-pump side | Hand pumps are a verified, kept feature (`groundDetails.ts`, MAX_PUMPS 150, placed at 0.88 of the way to the gate side); a bucket beside the pump is everyday courtyard equipment. Whether THIS plot has a pump is groundDetails' own hash gate (r < 0.3) — the bucket sits at that same pump-side point, so it reads as pump equipment when a pump is there and as a courtyard bucket when it is not; flagged estimated |
| A09-HNG-01/02 | Gate hinges + handle | Verified character: metal gates (MAH-013) have hinges/handles; MAH-013 modelled the leaf only. Hinge positions are the gate leaf's own frame — parametric, flagged |
| A09-MNG-01 | One individual mango tree in the plot | Mango is a verified residential-plot tree (landscape mango crowns, MAH-013 "plot trees"; mango is the commonest courtyard fruit tree in the Terai housing in the MAH-013 study area). Position: the plot corner farthest from the gate, inside the wall line. Species per plot UNVERIFIED — the tree uses the existing mango crown palette; flagged |
| A09-RES-01 | One resident at the courtyard | Provided by the existing MAH-013 south idler (people.ts, residentialBlockLayout idlerSpots) — no new person is added and no identity is invented. The test asserts an existing idler spot within 80 m of the anchor plot |
| A09-BKE-01 | One parked motorcycle at the lane | Provided by the existing parked-bike rows in the south lanes — no new vehicle is added. The test asserts a parked bike exists in the south block in the demo scene |
| A09-SUN-01 | Late-afternoon sun, 17:00 local | Real sun position (`sunState`) at the test plot's lat/lon, 2026-12-12 17:00 +0545: altitude must be above the horizon and below 25°, warm low-sun colour. No time is faked |

## 4. Sources and confidence

- MAH-013 geographic reference + verification notes
  (2026-11-30): block extents, plot character, roofs,
  lanes, the 3 Street View points — MEDIUM-HIGH as
  recorded there; storeys verified ONLY at those points.
- Bundled snapshot + demo dataset: derivation inputs
  only. Snapshot south block: 35 lanes / 3,467 m, centre
  28.961392, 80.180052, 27 plots. Demo south block:
  3 lanes / 2,398 m, centre 28.961600, 80.178000.
- `residentialBlocks.ts` zone/layout: the anchor plot
  is derived, never hardcoded.

## 5. UNVERIFIED list

- Exact courtyard contents per plot (stones/pots/bucket
  counts and positions are parametric, seeded from the
  plot — never claimed as surveyed).
- Whether the anchor plot itself has a hand pump
  (groundDetails hash gate), its exact species of
  courtyard tree, gate hardware detail beyond the leaf.
- Storeys beyond the 3 Street View points; roof
  pitch/material beyond colour; building ages/counts/
  occupancy/household details (never collected, never
  modelled).
- The south block's southern continuation below the
  snapshot bbox and the fields-edge fringe (AREA-010
  territory) — no close-up built there in this round.
- South-block local name — none verified; none invented.
