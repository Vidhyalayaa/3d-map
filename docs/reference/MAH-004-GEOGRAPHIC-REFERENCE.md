# MAH-004 — Municipal Town Hall and Institutional Surroundings: Geographic Reference

Area 4 of the Mahendranagar reconstruction. This document records the
verified geography of Bhimdatta Municipality's buildings, how the code
derives the MAH-004 zone from data (no hardcoded coordinates), the
compound and satellite layout records, and the asset inventories with
MAH004 IDs.

**Identification finding up front:** there is **no single town hall** —
the 2026-11-30 imagery study (Google Maps search/satellite 17–19z,
Google Earth 17 Jan 2025, Street View Sep 2024, place photos,
bheemdattamun.gov.np, RSS news) found **three distinct municipal
buildings**, all documented in §1.1 and all modelled: (1) the
administrative seat — "Bheemdatta Municipality, Office of Municipal
Executive", (2) the literal "City Hall" auditorium, and (3) the
"Multipurpose Building, Bheemdatt Municipality" donor hall. The
District Administration Office east of City Hall is **MAH-005
territory** (user directive 2026-11-30): it is recorded here as a
neighbouring area and deliberately **not** built in MAH-004.

**Coverage honesty:** the bundled Bhimdatta snapshot (bbox east edge
80.1821, north edge 28.9676) carries **no municipal POIs and no
government-kind buildings** — `tools/mah004-inventory.ts` confirms:
over the snapshot, `municipalAnchors` returns all-null and no zone can
be derived. The executive compound sits at/beyond the snapshot's east
edge; City Hall and the Multipurpose Building are outside it. MAH-004
is therefore live in the **streamed world + demo city only** (like
MAH-003). The inventories in §3–§7 are generated from the demo city
through the exact app pipeline (the streamed world feeds the same
shapes); the real-ground layout facts come from the imagery study.
Demo-derived counts scale with the derived zone and are labelled as
such wherever they appear.

**Standing user rules applied:** no official seals, government logos,
sign text, or institutional functions are invented (user directive
2026-11-30) — the gateway board, the portico board and the flag are
plain, with no readable lettering or emblem detail; scene people are
fictional background characters, never modelled on real people.

## 1. Boundary definition

### 1.1 Identification record — three municipal buildings (evidence)

**1. ADMINISTRATIVE SEAT (the governing town hall)** — "Bheemdatta
Municipality, Office of Municipal Executive", Maps pin **28.9647744,
80.1825477**. A walled compound bounded N = Airport Rd, W = Street-1
(सडक १), E = N–S lane against the Red Cross/NRCS parcel, S = E–W lane
to Shalghadi Rd. Evidence: Maps pin + satellite 17–19z + Street View
Sep 2024 (north wall, guard hut, unfinished block face) + place photos
(west block portico, white/red block, flagpole, arched gateway) +
municipality website. This is where the municipal executive sits; it
is the "town hall" in the governing sense.

**2. "City Hall" (literal name)** — barrel-roofed auditorium/conference
hall, Maps pin **28.9697565, 80.1830356**, ~555 m NNE of (1), south of
Mahendra Rajmarg NH01, west of the District Administration Office.
Municipality-managed, largely unused, houses a Land Commission unit.
Evidence: Maps pin + satellite (curved roof read) + news photos
(glazed foyer, columned portico, stairs) + RSS news (capacity and
underground-parking claims — both UNVERIFIED, §12).

**3. "Multipurpose Building, Bheemdatt Municipality"** — small donor
hall on Hospital Link, Maps pin **28.9664622, 80.1854133**, ~335 m NE
of (1). Evidence: Maps pin + place photos (yellow/cream walls, blue
trim, red gabled roof, verandah, paved forecourt, metal gate;
JFPR/ADB gable lettering recorded as a label only — no readable text
is modelled).

Distinguishing them matters: modelling any one as "the" town hall
would misplace the municipality. The code classifies anchors from data
by name first (`/city\s*hall/i`, `/multipurpose/i`), then by the
executive pick (most buildings within 150 m), then satellites by
distance — matching the real 555 m / 335 m geometry (§1.3).

### 1.2 Imagery corners — executive compound (Google Maps reads, ±15–25 m)

| Corner | Lat, Lon (imagery read) | Bounded by |
|---|---|---|
| NW | 28.965002, 80.182306 | Airport Rd × Street-1 |
| SW | 28.963786, 80.182215 | Street-1 × southern E–W lane |
| NE | ≈28.9650, 80.1843 (exact UNVERIFIED) | Airport Rd × eastern N–S lane |
| SE | UNVERIFIED | eastern lane × southern lane |

Extent ≈200 m E–W × ≈135 m N–S. The north wall (low brick +
chain-link + hedge, white guard hut inside) is confirmed by Street
View Sep 2024; the west wall and the exact SE corner are UNVERIFIED
(§12).

**Satellites:** City Hall — open grass plot (5.5 bigha per news,
UNVERIFIED by survey), no compound wall except an entrance frontage
wall; W = canal + City Hall Road, E = tree belt / District Admin
(MAH-005), N open to NH01, S open to Hotel Opera Rd. Multipurpose
Building — small plot on Hospital Link, metal gate + railing, trees
east, Public Toilet lot north.

### 1.3 How the code derives the zone (no hardcoded coordinates)

`src/scene/municipal.ts` → `municipalAnchors(data, proj)` +
`municipalZone(data, proj, anchors)`:

1. **Anchors.** Candidates are real POIs of kind `townhall` (OSM
   `amenity=townhall`) / `town_hall` (OpenFreeMap class). When a
   dataset carries none, the fallback is buildings of kind
   `government`/`public`/`civic`/`townhall` (centroids) — keyed on
   building **kind**, not archetype, so the snapshot's Central Park
   monument/memorial (kind `monument`/`memorial`) can never become a
   false municipal anchor. Named satellites are matched by name
   regex; the executive is the remaining candidate with the most
   buildings within 150 m (the seat sits in built-up ground); unnamed
   satellites within 900 m of the executive fill the roles by
   distance (farthest = City Hall, nearest = Multipurpose; a single
   unnamed satellite ≥450 m away reads as City Hall, else
   Multipurpose — the real 555 m / 335 m split).
2. **Zone rectangle.** Around the executive anchor, per-segment
   closest points: **north** = closest E–W non-path road north
   (Airport Rd), **south** = closest E–W non-path road south (the
   Shalghadi lane), **west** = closest N–S non-path road west
   (Street-1), **east** = closest N–S road of any class east (the
   Red Cross lane may be mapped as path/service). Rectangle = the
   four centrelines + 10 m margin. **All four boundaries are
   required** — the real compound is walled on every side, so a
   missing boundary means the data cannot establish the compound and
   the zone is null (nothing invented). Sanity gates: width
   80–380 m, depth 60–300 m, anchor inside, rectangle centre within
   160 m of the anchor.
3. **Satellite discs.** City Hall radius 110 m, Multipurpose radius
   80 m around their anchors. `inMunicipal` = rectangle OR discs.
   When the zone is null (no executive anchor/boundary), satellite
   hero geometry still renders from its own anchor, just without the
   zone-gated systems (shaders, density, detail bands).

Demo-city derivation (inventory tool): executive anchor (183.8, 33.2)
local; zone minX 116.9, maxX 206.9, minZ −10.0, maxZ 63.2 → 90.0 ×
73.2 m (the demo grid is smaller than the real ~200 × 135 m compound;
the layout is parametric on the rectangle). City Hall anchor (32.8,
−252.2), Multipurpose anchor (275.6, −66.4).

### 1.4 Relationship to MAH-001 / MAH-002 / MAH-003 / AREA-004

- **Street-1 is the shared boundary with MAH-002.** MAH-002 owns the
  planned-lane grid west of Street-1; MAH-004 owns the east side.
  Boundary-ownership rule: MAH-004 geometry is placed inside the
  derived rectangle (walls sit 2 m inside its edges) and zone-gated
  systems exclude the MAH-002 lanes rectangle where they could
  collide (ground/road shader masks are suppressed by the lanes mask;
  civic-building detail excludes the lanes rect). MAH-002 objects are
  not duplicated.
- **Mahakali Provincial Hospital (AREA-004)** sits ~237 m ESE of the
  executive office across the Red Cross parcel. It is already
  detailed (`src/scene/hospital.ts`) and is **not modified**; the
  MAH-004 shader masks are suppressed inside the hospital band, and
  civic detail excludes it, so AREA-004 keeps its established reads.
- **MAH-003 bus station** is ~600 m north, no shared boundary;
  continuity is via Campus Rd / Hospital Link. No MAH-003 behaviour
  is touched.
- **District Administration Office (28.9694946, 80.1841215)** ~110 m
  east of City Hall = **MAH-005 territory**. Recorded here only; no
  District Admin structures are built in MAH-004, so MAH-005 will not
  duplicate anything.

## 2. Compound and satellite layout record (imagery, 2025 unless noted)

### 2.1 Executive compound

- **Perimeter:** north wall = low brick wall + chain-link fence +
  hedge line (Street View Sep 2024); white guard hut inside the north
  wall; a red/white gatehouse is probable (UNVERIFIED); a photo shows
  a **red/white arched gateway** (exact position UNVERIFIED — the
  model places it centre-east on the north wall as best evidence and
  records the uncertainty). West wall + SE corner UNVERIFIED.
- **West block:** 2-storey **mustard-yellow**, flat roof, portico,
  ≈28 × 12 m, N–S axis, entrance east to the courtyard (inferred).
  Portico board reads "भीमदत्त नगरपालिका" (second line UNVERIFIED —
  the model carries a plain board, no invented text).
- **South block:** L/U plan ≈55 × 35 m, 2-storey **white/red** in
  photos, but its **north face was unfinished exposed concrete** in
  Street View Sep 2024 — modelled partly unfinished (plain concrete
  tone + formwork lines on the north face). Finish state after
  Sep 2024 UNVERIFIED.
- **Blue sheds** NE + south (south sheds' ownership UNVERIFIED).
- **Circular feature** W-central (function UNVERIFIED — modelled as a
  plain ground disc only).
- **Dirt forecourt** parking (unmarked) before the south block;
  **Nepal flagpole** before the white/red block (modelled as a plain
  pole + simple flag, no emblem detail).
- **Trees** SE of the compound (real OSM tree positions only in the
  model; none invented).
- Deer statue + floodlight mast appear in photos (positions
  UNVERIFIED — recorded only, not modelled).

### 2.2 City Hall satellite

- **Barrel hall:** N–S axis, light blue-grey corrugated **curved
  roof**, ≈50 × 24 m (estimate).
- **Foyer:** north end, ≈18 m deep, 3-storey white/red-trim, full
  glazing, columned portico + stairs (news photo). Total building
  ≈65–70 m.
- **Plot:** open grass, no marked parking, dirt access N + W,
  entrance frontage wall only. Capacity 1000 (news) vs 2000 (review)
  UNVERIFIED; underground parking news-only UNVERIFIED; flagpole not
  observed (none modelled).

### 2.3 Multipurpose Building satellite

- 1-storey yellow/cream, blue trim, **red gabled roof + verandah**,
  ≈22 × 12 m, west-facing to Hospital Link, paved forecourt, metal
  gate + railing, trees east, Public Toilet lot north.

### 2.4 How the code builds it

`src/scene/municipal.ts` layouts (pure anchors, no THREE) feed
`src/scene/poiDetails.ts` geometry:

- `executiveLayout(zone, seed)` — axis-aligned to the derived
  rectangle (u = +x east along Airport Rd, v = +z south): perimeter
  wall segments (brick + coping + posts/rails suggesting chain-link)
  with a gateway gap at 55 % width, hedge inside the north wall,
  arched gateway, guard hut, west block (28 × 12 m at full size,
  portico east), south wing (≈55 m) + return (L/U), 2 blue sheds,
  circular disc, flagpole, forecourt cars (occupancy 0.62, cap 16) +
  motorcycles (cap 14), 3 positional idler spots. Sizes scale
  parametrically on smaller rectangles (demo 90 × 73 m).
- `cityHallLayout(centre, yaw)` — hall 50 × 24 m (barrel vault from a
  half-cylinder segment, half-disc end caps) + foyer 18 m (3-storey,
  glazing on the entrance face, portico + stairs), 16 m frontage
  wall, 14 × 8 m dirt access, 2 idler spots. Yaw from the nearest
  road ≤80 m (City Hall Road in reality → hall axis N–S).
- `multipurposeLayout(centre, yaw)` — hall 22 × 12 m (gabled prism,
  verandah, paved forecourt, blue metal gate + railing), 1 idler
  spot.
- Merged/instanced meshes: `detail-municipal-compound` (walls +
  hedge + gateway + hut + sheds + circle), `detail-municipal-blocks`
  (west + south wings + flagpole), `detail-city-hall` (hall + foyer +
  wall + access), `detail-municipal-cars`, `detail-municipal-motorcycles`,
  `detail-multipurpose-hall` — 6 draw calls worst case.
- Zone-gated systems (all inert outside the zone): swept
  institutional ground shader + road-wear branch (rect + satellite
  discs, suppressed inside the MAH-002 lanes rect and AREA-004
  hospital band), civic-building detail (canopy + utility box +
  downpipe + paint jitter on real civic footprints, lanes/hospital
  excluded), dense poles/wires on the frontages, denser
  benches/bins/bike rows, forecourt stone scatter (outside every
  earlier band), mature scale for real trees in the zone, traffic
  +0.24 load boost and ×1.8 pedestrian want on municipal frontages,
  rigged idlers at the gateway/portico/foyer (fictional background
  characters).

## 3. Road inventory (demo-derived, MAH004-RD-001 … MAH004-RD-013)

13 roads intersect the demo zone (rectangle + satellite discs);
lengths are 5 m-sampled inside the zone. Real-world frontages:
Airport Rd (N), Street-1 (W, shared with MAH-002), eastern N–S lane
(E), southern E–W lane to Shalghadi Rd (S), Hospital Link (Multipurpose
frontage), City Hall Road (City Hall frontage), NH01 (north of City
Hall).

| ID | Demo road | Class | In zone (m) | Total (m) |
|---|---|---|---|---|
| MAH004-RD-001 | demo/road/0 | primary | 175.3 | 656.3 |
| MAH004-RD-002 | demo/road/2 | motorway | 144.3 | 308.4 |
| MAH004-RD-003 | demo/road/7 | residential | 179.6 | 663.7 |
| MAH004-RD-004 | demo/road/8 | residential | 184.6 | 663.7 |
| MAH004-RD-005 | demo/road/9 | residential | 184.6 | 663.7 |
| MAH004-RD-006 | demo/road/10 | residential | 104.8 | 663.7 |
| MAH004-RD-007 | demo/road/11 | residential | 159.7 | 663.7 |
| MAH004-RD-008 | demo/road/12 | residential | 200.4 | 656.3 |
| MAH004-RD-009 | demo/road/13 | residential | 210.4 | 656.3 |
| MAH004-RD-010 | demo/road/14 | residential | 110.2 | 656.3 |
| MAH004-RD-011 | demo/road/15 | residential | 130.3 | 656.3 |
| MAH004-RD-012 | demo/road/16 | residential | 115.2 | 656.3 |
| MAH004-RD-013 | demo/road/17 | residential | 90.2 | 656.3 |

## 4. Building inventory (demo-derived)

101 buildings have centroids inside the demo zone (rectangle +
satellite discs); only 4 sit inside the compound rectangle itself
(MAH004-BLD-059…062, all tube houses in the demo's synthetic grid —
the real compound's blocks are the layout heroes in §5, and the
streamed world supplies the real surrounding footprints, which get
civic detail where kind = government/public/civic/townhall). Full
per-building records (floors, height, roof, footprint, front-to-road,
WGS84) are in the inventory tool output.

## 5. Institutional structures (MAH004-INS-001 … MAH004-INS-021, demo layout)

| ID | Kind | Size (m) |
|---|---|---|
| MAH004-INS-001…005 | perimeter-wall-segment ×5 | 43.8 / 35.2 / 69.2 / 69.2 / 86.0 long |
| MAH004-INS-006…007 | hedge-segment ×2 | 41.8 / 33.2 long |
| MAH004-INS-008 | arched-gateway | — |
| MAH004-INS-009 | guard-hut | — |
| MAH004-INS-010 | west-block | 28.0 × 12.0 |
| MAH004-INS-011 | south-wing | 47.3 × 13.8 (demo-scaled; 55 m at full size) |
| MAH004-INS-012 | south-return | 31.1 × 13.8 |
| MAH004-INS-013…014 | blue-shed ×2 | — |
| MAH004-INS-015 | circular-feature | r 6.9 |
| MAH004-INS-016 | flagpole | — |
| MAH004-INS-017 | city-hall-hall | 50.0 × 24.0 |
| MAH004-INS-018 | city-hall-foyer | 18.0 × 19.2 |
| MAH004-INS-019 | city-hall-frontage-wall | 16.0 long |
| MAH004-INS-020 | city-hall-dirt-access | 14.0 × 8.0 |
| MAH004-INS-021 | multipurpose-hall | 22.0 × 12.0 |

## 6. Parked vehicle inventory (demo layout, MAH004-VEH-001 … MAH004-VEH-022)

22 parked vehicles on the dirt forecourt: **15 cars + 7 motorcycles**
(caps 16 / 14; occupancy-seeded, deterministic). Real compound:
unmarked dirt parking, count varies by time of day (no fixed imagery
count claimed).

## 7. Junctions, trees, POIs (demo-derived)

- **Junctions:** 0 shared-vertex junctions inside the demo zone (the
  demo grid's vertices fall outside the sampled rectangle/discs).
- **Trees:** 34 real tree positions inside the zone (MAH004-TR-001…034)
  — mature-scale boost applies; no trees invented.
- **POIs:** 3 — MAH004-POI-001 `demo/municipal/0` (executive),
  MAH004-POI-002 `demo/municipal/1` (City Hall), MAH004-POI-003
  `demo/municipal/2` (Multipurpose).

## 8. Adjacent institutions (Maps labels only, real area)

Recorded as labels; built only where real footprints/anchors exist in
the streamed data (civic detail), never invented:

- **Education Development and Coordination Unit** (28.9654647,
  80.1832346), north side of Airport Rd ~100 m NE of the executive
  pin — yellow/red + white blocks, field east.
- **Nepal Red Cross + NRCS Warehouse** (orange roof), immediately
  east of the executive compound.
- **Mahakali Provincial Hospital** (28.9639684, 80.1847956) ~237 m
  ESE — **AREA-004, already detailed, not modified**.
- **District Administration Office** (28.9694946, 80.1841215) ~110 m
  east of City Hall, walled, gate east to Hospital Link — **MAH-005
  territory, recorded only**.
- **Inland Revenue Office** (28.9670139, 80.1870128); **Election
  office** (28.964861, 80.18811) — labels only.
- **Ward offices** (Wards 2/6/12/17/18) are scattered across town —
  **out of scope** for MAH-004 (duplicate pins UNVERIFIED).
- Schools nearby — labels only.

## 9. Neighbouring-area continuity

- **West (Street-1):** shared boundary with MAH-002 — MAH-004 owns
  the east side only; wall sits inside the rectangle; shader masks
  yield to the lanes mask on the strip; no MAH-002 object duplicated.
- **East:** Red Cross parcel, then AREA-004 hospital — shader masks
  yield to the hospital mask; civic detail excludes the hospital
  band; hospital behaviour untouched.
- **North (Airport Rd):** the bazaar grid's northern edge road; poles,
  kerbs, manholes, benches and bins continue along the frontage via
  the existing street systems.
- **City Hall satellite:** City Hall Road runs N–S from NH01 past
  City Hall to Airport Rd, linking the satellite to the compound;
  District Admin (MAH-005) adjoins to the east — the boundary is
  recorded, nothing built across it.
- **Multipurpose satellite:** Hospital Link runs N–S past the hall to
  the hospital area, linking it to AREA-004 ground.

## 10. Camera waypoints (demo-derived; real-ground equivalents in §1.2)

| ID | Kind | Lon, Lat (demo) | Height (m) | View |
|---|---|---|---|---|
| MAH004-CAM-01 | aerial | 106.65448, 10.75276 | 200 | Compound centre, looking down |
| MAH004-CAM-02 | aerial | 106.654297, 10.752864 | 80 | NW corner oblique looking SE |
| MAH004-CAM-03 | ground | 106.654519, 10.753127 | 1.7 | Outside the arched gateway, looking in |
| MAH004-CAM-04 | ground | 106.654496, 10.752762 | 1.7 | Forecourt, flagpole + south block |
| MAH004-CAM-05 | aerial | 106.6533, 10.75528 | 150 | City Hall satellite |
| MAH004-CAM-06 | ground | 106.65552, 10.7536 | 1.7 | Multipurpose Building frontage |

Real-ground equivalents: executive pin 28.9647744, 80.1825477; City
Hall pin 28.9697565, 80.1830356; Multipurpose pin 28.9664622,
80.1854133.

## 11. People and vehicles in the zone (engine evidence)

From the inventory tool (traffic.ts formulas, municipal boost +0.24
cap 1.5, pedestrian want ×1.8, peak hours 7.6/17.8, demo zone):
walkable length in zone ≈1,845 m → **≈112 expected walkers**;
drivable length ≈1,990 m → ≈523 expected moving vehicles (moto
≈328, tempu ≈99, car ≈50, bicycle ≈26, truck ≈13, bus ≈7; global
caps scale these down in large cities). Parked: 15 cars + 7
motorcycles on the forecourt (demo layout). Rigged idlers: 3
fictional background visitors (gateway, west-block portico, City Hall
foyer). People keep real-human proportions, skin tones and everyday
clothing (standing rule); municipal frontage walkers use the
everyday-clothing palette at normal sidewalk offset.

## 12. Sources, confidence, unresolved uncertainty

**Sources:** Google Maps search + satellite 17–19z; Google Earth
17 Jan 2025; Street View Sep 2024; place photos; bheemdattamun.gov.np;
RSS news (City Hall). Study date 2026-11-30.

**Confidence:** three-building identification — high (pins + photos +
official site). Compound boundary roads — high; exact NE/SE corners —
medium/UNVERIFIED. Block sizes — imagery estimates (±20 %). City Hall
hall/foyer sizes — imagery estimates. Demo-derived inventories —
exact for the demo dataset, indicative only for the real ground.

**UNVERIFIED (recorded, not invented):** executive primary gate
position (modelled centre-east as best evidence) + SE corner + west
wall + south sheds ownership; red/white gatehouse; executive block
finish state after Sep 2024; deer statue + floodlight mast positions;
City Hall capacity (1000 vs 2000), underground parking, plot extent
(5.5 bigha), wall extent/gate/flagpole; City Police building;
signboard second lines (no text modelled); interiors/benches/
footpaths inside compounds; ward-office duplicate pins; exact
dimensions of all hero buildings (labelled estimates); one-way rules
on surrounding lanes.
