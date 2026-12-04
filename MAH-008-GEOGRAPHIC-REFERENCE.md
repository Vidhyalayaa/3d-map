# MAH-008 — Eye Hospital and Surrounding Urban Blocks: Geographic Reference

Generated 2026-11-30 from the bundled Bhimdatta snapshot (`public/snapshots/bhimdatta.json`,
clipped to its bbox) and the demo city via `tools/mah008-inventory.ts`, plus the 2026-11-30
imagery verification study (`MAH-008-verification-notes.md`, Google Maps satellite 17–20z,
Google Earth 1/17/2025, Street View Sep 2024, place photos Jan 2025). Real-world facts below
come from that study; data-derived facts come from the inventory run. Nothing is invented:
features the imagery or the data cannot establish are labelled UNVERIFIED and are not
reconstructed as fact.

## 1. Boundary definition

### 1.1 Identification record — the real Eye Hospital (evidence)

- **"Mahendranagar Eye Hospital"** (Maps label, अस्पताल/Hospital), pin **28.9631052,
  80.1835771**, Plus Code X57M+6CW. "Aakha Aspatal" (28.9631016, 80.1835905) is a
  DUPLICATE listing of the same site. **"Mahakali Eye Hospital" does NOT exist in Maps** —
  the name is an error wherever it appears and is never used.
- Main signboard (readable, place photo Jan 2025), 5 lines: नेपाल नेत्रज्योति संघ /
  गेटा आँखा अस्पताल / महेन्द्रनगर आँखा अस्पताल / महेन्द्रनगर, कञ्चनपुर / स्थापित-२०६२
  (Nepal Netrajyoti Sangh / Geta Eye Hospital / Mahendranagar Eye Hospital /
  Mahendranagar, Kanchanpur / Est. 2062 BS). Recorded as evidence only — **no lettering
  is modelled in 3D** (user directive 2026-11-30); the signboard geometry carries a plain
  pale board.
- The pin sits ON the E–W road/gate area, not on a roof; the buildings are south of the road.
- Location: east of the Shalghadi Rd junction (28.963636, 80.182057 ≈ the MAH-002 grid SE
  corner), on the E–W road that continues the bazaar grid's southern lane.
  **Mahakali Provincial Hospital (28.9639684, 80.1847956) is ~152 m NE — a DIFFERENT
  hospital** (AREA-004, untouched; MAH-008 yields to AREA-004 masks).

### 1.2 The compound (imagery reads)

- **Building B (front, road-fronting) — VERIFIED** (satellite + Street View + photos):
  single storey, white walls, long veranda on the north (road) side with benches; roof
  bright blue corrugated metal over a flat concrete slab with a weathered red coping
  strip; glass sliding doors/windows at the east end, counter window mid-facade. Footprint
  ~44–48 m (ENE–WSW, parallel to road) × ~12–14 m incl. veranda (±5 m; NW roof corner
  28.963000, 80.183805; SE corner 28.962786, 80.184259; centre 28.962906, 80.184040).
  Blue board "← चश्मा घर" (Chasma Ghar) on the facade — recorded, not lettered in 3D;
  black board above illegible (UNVERIFIED). Veranda reached directly from the footpath
  (no wall in front); west end concrete steps/ramp with metal handrail.
- **Building A (main rear block) — existence VERIFIED, footprint UNVERIFIED**: 3 upper
  floors over ground (exact count UNVERIFIED; ground obscured), light blue-grey walls,
  flat roof with red-brown coping, white balcony railings on the east facade, rooftop
  stair bulkhead. South of Building B behind trees/lawn, setback ~30–50 m (UNVERIFIED
  precise), long axis approx N–S. Roof NOT separable in nadir imagery (dense sal canopy +
  shadow). **No precise footprint is invented**: the layout models it as a parametric
  massing block (16 × 28 m, 4 levels) from ground-photo proportions, flagged estimated.
- Secondary (visible/labelled only): gatehouse/small outbuilding behind the sign wall
  (blue metal roof + rusted flat roof, roller shutter); small white shed with blue gable
  roof and gable text "WARD" (function beyond the label UNVERIFIED — no function is
  invented from it); 2 open-sided shelters (dark metal roof on posts — function
  UNVERIFIED); small grey-roof shed ~6×4 m SW of Building B (function UNVERIFIED).
  Interior photos prove eye-exam + operating-theatre activity but departments are NOT
  labelled — **no department names are invented or assigned to buildings**.
- Compound: N boundary = the E–W road. West of Building B a wall runs along the road's
  south side — two differing observations (Street View Sep 2024: low weathered concrete
  ~1.2 m + barbed wire; photo Jan 2025: taller whitewashed masonry ~1.8–2 m with pillars
  + coping + blue signboard) — may vary by segment; the model uses one plain masonry
  segment (~1.6 m) and flags the discrepancy. Main entrance = gap + dirt/concrete ramp
  west of Building B; **gate leaf UNVERIFIED** (not modelled). Parking: informal
  motorcycles on the footpath/verge + dirt forecourt west; no marked car bays — **car
  parking UNVERIFIED** (no car park modelled; cars appear on the road only, as in
  imagery). **South/west/east wall lines UNVERIFIED** (forest edge S, canopy W/E) — not
  modelled.

### 1.3 How the code derives the zone (no hardcoded coordinates)

`src/scene/eyeHospital.ts`:

- **Anchor**: POIs of kind `hospital` whose name matches the eye pattern
  (`eye hospital` / आँखा अस्पताल / `aakha aspatal`). The pattern deliberately excludes
  "eye care", "eye clinic", "optical" and every generic hospital name, so the
  Provincial/Zonal hospital and the Veterinary Hospital can never be classified as the
  eye hospital. Among duplicate listings the one with the most buildings within 150 m
  wins. **No fallback** to generic hospital POIs or hospital buildings — without an
  eye-named POI there is no anchor, and AREA-004's anchor choice in `hospital.ts`
  (density pick among all hospital POIs) is never influenced (test-asserted).
- **Provincial anchor (record-only)**: hospital POIs matching `provincial hospital` /
  `zonal hospital` / प्रादेशिक अस्पताल, nearest to the eye anchor within 700 m. Classified
  so the inventory and tests can prove the two hospitals stay distinct; **nothing is
  built there** and `hospital.ts` is untouched.
- **Fronting road**: nearest road segment within 80 m of the anchor; must be E–W-ish
  (|ux| ≥ |uz| after east-normalisation — the real fronting road runs ENE–WSW; a N–S
  fronting road is a different arrangement and is not built, documented gate).
- **Compound side**: the anchor's offset from the road line; when the pin sits on the
  road (|offset| < 3 m), the side with more buildings within 70 m of the road point.
- **Compound rectangle** (axis-aligned): front edge at the road edge, depth the imagery
  estimate (95 m, parametric); W/E edges from the first N–S roads crossing the anchor's
  z within 300 m (Shalghadi Rd west, Sunil St east in the real place), else parametric
  offsets (anchor −70/+90 m). Sanity gates: width 60–450 m, depth 50–200 m, anchor
  within the rectangle expanded by 30 m (the pin is on the road). The rectangle is a
  derivation for predicates/inventory — the real S/W/E compound lines stay UNVERIFIED.
- **Disc**: centre = anchor, radius 110 m (compound + fronting road + near blocks). The
  Provincial POI is ~152 m away in the real place, so the discs touch; yields are handled
  by the boost chains (see §1.4).
- **Snapshot pass**: the bundled snapshot carries the fronting road (8 segments, name
  आँखा अस्पताल मार्ग — UNVERIFIED in Google sources, recorded as data evidence; width
  6.6 m in data vs ~7 m carriageway + footpaths in imagery, corridor ~10–11 m) but **no
  hospital POI** (the hospital is east of the snapshot bbox 80.1821), so the zone is
  null in the snapshot and the compound builds only in the streamed world (OSM
  `amenity=hospital`) and the demo — honest non-coverage, same pattern as MAH-003/004/005.

### 1.4 Boundary ownership vs MAH-001…007 / AREA-004

- **MAH-002** owns the market-lanes grid interior west of Shalghadi Rd (the compound's
  west edge). The fronting road crosses the grid's SE corner: 12 of its 17 snapshot
  vertices lie inside the MAH-002 lanes rectangle (inventory run).
- **AREA-004** owns the Provincial hospital compound ~152 m NE. `hospital.ts` is
  untouched; its band follows `hospitalCentre`'s density rule. Known interaction: in a
  dataset where the Eye Hospital area had more buildings within 130 m than the
  Provincial cluster, the AREA-004 band would centre on the Eye Hospital POI —
  pre-existing behaviour, not changed by MAH-008; every MAH-008 system yields to the
  AREA-004 band wherever it is (boost-chain order, skip guards).
- **MAH-008** owns the Eye Hospital compound + the surrounding blocks between Shalghadi
  Rd (W), the north E–W road (N), the Provincial diagonal / farmland edge (E) and the
  Eco Park forest edge (S). Every MAH-008 system yields to all earlier zone masks
  (MAH-001 disc, MAH-002 lanes, AREA-004 band, MAH-003 station, MAH-004 municipal,
  MAH-005 district admin, MAH-006 parks, MAH-007 chowk) — see the wiring in
  `traffic.ts` / `streetDetails.ts` / `people.ts` / `landscape.ts`. MAH-001–007 geometry
  and counts are untouched (full suite green; the demo AREA-004 centre still picks the
  Provincial POI — verified by inventory run).
- One deliberate behaviour change at the eye POI only: the classified Eye Hospital spot
  builds its own verified compound instead of the generic hospital torana gate +
  circular garden (those belong to AREA-004's Provincial anchor; a torana was never
  verified at the Eye Hospital). The spot still counts toward `MAX_HOSPITALS`, so every
  other hospital's treatment is unchanged (test-asserted: demo torana/garden counts
  stay 1).

## 2. Fronting road + bounding streets (imagery record)

- **E–W road (front)**: paved 2-lane asphalt ~7 m carriageway + concrete footpaths
  ~1.5–2 m with yellow tactile strips, B/W kerbs, zebra crossings at the Galli No. 3 +
  Shalghadi junctions; corridor ~10–11 m (±1 m). Runs Campus Rd (W) → bazaar lanes →
  Shalghadi Rd → past the hospital → Sunil N–S road → curves SE to farmland/Bhagatpur.
  **Name "आँखा अस्पताल मार्ग" UNVERIFIED in Google sources** (geometry verified; the name
  appears only in our snapshot + a Jyoti Community Center address text "Eye hospital
  road"). Data width 6.6 m governs the model; the imagery corridor is recorded here.
- **Shalghadi Rd** (labelled): N–S paved road west of the hospital; junction with the
  E–W road at 28.963636, 80.182057 ("BLLEN CHOCK" label at zoom 20). North into the
  bazaar to Airport Rd; south past Shalgadi Eco Park.
- **Sunil N–S road** (unnamed; Sunil bakery on it): dirt/gravel ~5–6 m, T-junction with
  the E–W road ~28.96315, 80.18422 (estimated), north to the Provincial compound/NRCS.
- **North E–W road** (unnamed): paved, ~200 m N of the eye road; Hospital Link meets it
  at Shaubhagya Medico (28.964958, 80.184879). Veterinary Hospital, Election office,
  Mahakali Optical along it.
- Poles: concrete electricity poles (single + double, crossarms/transformers) along the
  south side of the E–W road + junctions, overhead wires, solar street lights. Exact
  positions UNVERIFIED (the engine's generic pole system covers the frontages).

## 3. Road / building / tree / POI inventory (snapshot, within 150 m of the fronting road's clipped east end)

From `tools/mah008-inventory.ts` (snapshot pass; the road's east end clips to the bbox
edge 80.1821/28.963558):

| Feature | Count |
|---|---|
| Buildings | 118 |
| Roads | 15 |
| Trees | 28 |
| POIs | 0 |
| Areas | 1 |
| Hospital POIs in snapshot | 0 (zone null — honest non-coverage) |
| Fronting-road segments | 8 (width 6.6 m in data) |
| Fronting-road vertices inside MAH-002 lanes | 12 / 17 |

Demo pass (pipeline exercise, not real Mahendranagar): zone derives (compound
70 × 95 m), 88 buildings / 9 roads / 135 trees / 5 POIs / 3 areas within 150 m of the
anchor; eye↔Provincial separation 446.9 m at demo scale (real place ~152 m); 52 buildings
in the eye disc, 0 also in the demo AREA-004 band.

## 4. Structures (MAH008-BLD/GTH/SGN/SHD/SHL/WAL/FCT, demo layout; streamed world + demo only)

| ID | Structure | Basis |
|---|---|---|
| MAH008-BLD-01 | Building B front block, 46 × 13 m, blue corrugated roof, red coping, road-side veranda with benches, glass east end, counter window, west steps/ramp | VERIFIED dims (imagery 44–48 × 12–14 m) |
| MAH008-BLD-02 | Building A main block, 16 × 28 m, 4 levels, blue-grey, red-brown coping, east balcony railings, stair bulkhead | MASSING ONLY — footprint UNVERIFIED, ground-photo proportions |
| MAH008-GTH-01 | Gatehouse at the entrance (blue metal roof + rusted flat section, roller shutter) | VERIFIED existence; position estimated |
| MAH008-SGN-01 | Footpath signboard (plain board, NO lettering) | VERIFIED existence; text recorded §1.1 only |
| MAH008-SHD-01 | "WARD" shed east of B (white, blue gable roof) | Identity MEDIUM; position estimated; no function invented |
| MAH008-SHL-01/02 | Two open shelters (posts + dark metal roof) between B and A | VERIFIED existence; positions estimated |
| MAH008-SHD-02 | Grey-roofed shed SW of B | VERIFIED relative position |
| MAH008-WAL-01 | Roadside wall segment west of B (plain masonry ~1.6 m, entrance gap) | VERIFIED segment; two height observations flagged; S/W/E lines UNVERIFIED |
| MAH008-FCT-01 | Dirt forecourt west (motorcycle parking ground) | VERIFIED |
| — | 12 parked motorcycles along the forecourt/footpath edge | Imagery rows; cap `MAX_EYE_MOTOS` |
| — | 3 idler spots (veranda, entrance, footpath) | Ordinary public activity only |

Not modelled (UNVERIFIED): Building A footprint/orientation/roof/setback/floor count
beyond the massing block; compound S/W/E wall lines; gate leaf; car parking; internal
paths; departments/functions beyond the exam+OT photos and the चश्मा घर / WARD labels;
signboard chainage; black-board text; NRCS gate arch text; per-building floors in the
surrounding grid beyond labels.

## 5. Nearby medical buildings that are NOT the Eye Hospital (exclusion list — do not merge)

With pins (imagery study): Mahakali Provincial Hospital (28.9639684, 80.1847956) and
Mahakali Zonal Hospital (28.963888, 80.1850654, same cluster — AREA-004); Government
Veterinary Hospital (28.9646719, 80.1857172, animal); Mahakali Optical And Care Center
(28.9650476, 80.1843255); Shaubhagya Medico pharmacy (28.964958, 80.184879); Prakash
Chasma Ghar (28.9680277, 80.1798727, optical shop); Bhatt eye clinic (28.9664746,
80.1629099, ~2 km W, private). Plus-Code-only (coords UNVERIFIED, not plotted): Mahakali
Hospital govt office X5GC+5CC, Mahakali Ayurved Ausadhalya X59Q+24P, Mahakali Dental
Hospital (5 Galli), Sital/Dirghayu/Sanjeevani/Mantra (no addresses), Kanjal Chasma
Center, Saujanya Medical Hall X58J+495, Saubhagya Hospital, Dirghayu Clinic, Sahara
Clinic. "Mahakali Eye Care" (Street 4) UNVERIFIED, likely not local — not modelled.
"Mahakali Eye Clinic" pin is ~400 km east (Gorkha) — ignored. The name pattern in
`eyeHospital.ts` is built so none of these can classify as the eye hospital
(test-asserted for Provincial/Zonal/Veterinary/clinic/eye-care).

Surrounding blocks (labels only as shown, imagery): north across the E–W road — vacant
walled grass plot with gate arch (text illegible; NRCS/Provincial western approach, NOT
eye hospital), Aram Cafe (28.9632048, 80.1835103) + Jyoti Community Center (28.9630625,
80.1835625, likely the same cafe/coop complex, NOT hospital), two orange-roof small
buildings W of Aram (names UNVERIFIED), large blue-roof warehouse + grey-roof building +
large unfinished concrete building (4–5 storeys) S of the Bhimdatta Municipality office,
NRCS Regional Warehouse (28.9639652, 80.1840092), Sunil Bakery (28.9634167, 80.1842207),
Provincial/Zonal cluster NE. East — Sunil dirt road → Provincial wall → farmland +
scattered orange-roof houses; white circular water-tower-like structure at the forest
edge E of Building B (function UNVERIFIED — not modelled). South — Shalgadi Eco Park sal
forest (pin 28.9617939, 80.1826416; rehab centre construction, Quarantine office,
gymnasium labels — NOT eye hospital); Asmit Khadyanna Bhandar rice shop pin 28.9628153,
80.1826203 (building hidden under canopy, form UNVERIFIED). West — dense 2–4 storey
mixed houses/shops (MAH-002 territory, untouched).

## 6. People and vehicles in the zone (engine evidence)

- **Traffic** (`traffic.ts`): paths whose midpoint lies in the eye disc get the +0.24
  load boost (ORed with earlier bands — already-boosted paths unchanged) and the
  everyday-clothing palette at 1.8× walker density. Test-asserted: walkers on the eye
  frontages increase; total walkers increase; spawn deterministic.
- **PeopleManager** (`people.ts`): routes touching the disc rank eighth (0.015625, below
  every earlier tier) and are exempt from the 320 m park-centre filter; 3 idlers
  (veranda, entrance, footpath) appended after the MAH-007 idlers so the `rnd()` stream
  for every existing person is unchanged. Fictional background characters in ordinary
  public activities only — **no patients, no medical activity, no emergencies**.
- **Street details** (`streetDetails.ts`): bench/bin density ORs `inEh`; the bike/kerb
  block qualifies eye-disc roads with a `skipEarlier008` guard that skips sample points
  inside any earlier zone (MAH-001 disc, MAH-002 lanes, AREA-004 band, MAH-003/004/005/
  006/007 masks) on eye-only-qualified roads.
- **Landscape** (`landscape.ts`): real OSM trees in the disc get mature scale, running
  after the MAH-007 boost and before the campus boost — AREA-004's hospital boost
  (earlier in the chain) keeps its own where the discs touch. No trees invented.
- **Vehicles**: parked motorcycles only (imagery rows; cap 12). Cars appear on the road
  via the generic traffic system. **No emergency vehicles** — none verified inside the
  compound, so none invented. Hand pumps untouched (standing user instruction).

## 7. Camera waypoints (demo-derived; real-ground equivalents from §1–2)

| ID | View | Real-ground equivalent |
|---|---|---|
| MAH008-CAM-01 | Compound overview from the fronting road (NW) | From the Shalghadi junction looking SE |
| MAH008-CAM-02 | Building B veranda from the footpath | Footpath at 28.9630, 80.1840 looking south |
| MAH008-CAM-03 | Entrance, gatehouse and signboard from the road | Road at the entrance gap west of B |
| MAH008-CAM-04 | Dirt forecourt and motorcycle rows looking east | Forecourt west of B |
| MAH008-CAM-05 | Building A massing block from the shelters | Between B and A (canopy-obscured in imagery) |
| MAH008-CAM-06 | Surrounding blocks from the compound SE corner | Toward Sunil St + farmland edge |

## 8. Sources, confidence, unresolved uncertainty

- **Sources**: MAH-008 verification notes (2026-11-30 imagery study: Google Maps
  search/satellite 17–20z, Google Earth 1/17/2025, Street View Sep 2024, place photos
  Jan 2025); bundled Bhimdatta snapshot (fronting road geometry + 6.6 m width);
  `tools/mah008-inventory.ts` runs (snapshot + demo); GOOGLE-EARTH-CATALOGUE-2026-11-29
  (hospital streets treatment).
- **Confidence**: Building B HIGH (satellite + Street View + photos agree); compound
  layout MEDIUM (relative positions from photos/satellite); Building A LOW (massing
  only); surrounding-block labels MEDIUM (Maps labels, not field-verified); road name
  LOW (UNVERIFIED in Google sources).
- **Unresolved / UNVERIFIED**: road name in Google sources; Building A footprint,
  orientation, roof, setback, floor count; compound S/W/E wall lines, gate leaf, car
  parking, internal paths; departments/functions beyond exam+OT photos and the
  चश्मा घर / WARD labels; signboard chainage; black-board text; NRCS gate arch text;
  per-building floors in the grid beyond labels; triangular ground formal park status;
  Plus-Code-only pins' coordinates; oblique heights (no 3D in Maps/Earth); imagery
  ~Jan 2025 (Street View Sep 2024) — current state may differ.
- **Engine honesty**: the app is a stylized Three.js map inside a fixed performance
  budget (≤40 draw calls / ≤300k tris). Photo-true facades and realistic human faces are
  beyond reach; every structure here is parametric on data-derived anchors with
  individually placed detail, and people stay as real humans as far as the engine allows
  (proportions, skin tones, varied everyday clothing, natural walking, feet on ground).
