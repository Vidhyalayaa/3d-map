# MAH-009 — Mahendra Highway Commercial Frontage: Geographic Reference

Generated 2026-11-30 from the bundled Bhimdatta snapshot (`public/snapshots/bhimdatta.json`,
clipped to its bbox) and the demo city via `tools/mah009-inventory.ts`, plus the 2026-11-30
imagery verification study (`MAH-009-verification-notes.md`, Google Maps satellite 16–20z,
Google Earth 1/17/2025 (historical latest Mar 7 2025), Street View Sep 2024 at 5 sampled
points, place-listing photos). Real-world facts below come from that study; data-derived
facts come from the inventory run. Nothing is invented: features the imagery or the data
cannot establish are labelled UNVERIFIED and are not reconstructed as fact.

## 1. Boundary definition

### 1.1 Segment identification (evidence)

- **Core commercial frontage (recommended):** Madan Chowk canal bridge
  (**28.975246, 80.171375**, right-click bridge centre; the MAH-007 study pin 28.9754402,
  80.1710071 is the NW approach / Brahmdev market, ~45 m NW) → Baramdev Rd junction
  (**~28.967976, 80.193071**, ±30 m). Length **~2.26 km ±0.10 km**.
- Extended urban frontage to the Bhasi-area N–S road (28.965179, 80.201736, name
  UNVERIFIED) ~3.16 km; beyond that scattered houses/fields.
- Alignment: one essentially straight NW–SE diagonal north of the bazaar grid; slight
  kink (~10–15°) at the canal bridge. The Mahakali Canal crosses once (western bridge),
  then runs parallel **80–120 m NORTH** of NH01.
- Cross-section (scale-bar estimates): paved carriageway **7.5–9.0 m ±1.5 m**, 2 lanes,
  white edge lines, centre line worn/absent in samples; **NO median anywhere**. Dirt/
  gravel shoulders 2–5 m (8–12 m parking aprons at Campus–City Hall north, Bus Park
  south); total corridor 13–20 m; bridge deck ~7 m ±1 m. Kerbs only at bridge approaches
  + short sections at the Campus Rd south arm; no continuous sidewalk (short paved/tree
  verge S of Campus Rd). Drainage: canal north; open nala south from NH01 just E of City
  Hall Rd (culvert UNVERIFIED); formal drains/manholes UNVERIFIED.
- **Madan Chowk (single-n, NH01 canal bridge) is this corridor's NW terminus** — a
  different junction from Madann Chowk (double-n, MAH-007, bazaar NW corner ~1.23 km SE).
  The two are never conflated (MAH-007's name pattern requires double-n; MAH-009's anchor
  is the highway road itself, not a chowk POI).

### 1.2 Junctions (W→E, imagery reads)

| Junction | Coordinates | Form | Notes |
|---|---|---|---|
| Madan Chowk / canal bridge | 28.975246, 80.171375 | skewed Y / staggered T | Skewed bridge, white concrete post-and-rail parapet; north-bank canal road joins at acute angle (Brahmdev market); no signals/zebra; green direction sign (text illegible) |
| Campus Rd × NH01 | 28.972258, 80.180088 | skewed cross (~80°) | South arm wide paved (Bus Park east side + bazaar), north arm narrow lane (no through canal crossing); zebra/white X marking south side; KJS Inn (28.972879, 80.1790912) + Hotel Laxmi (pin UNVERIFIED) north side opposite Bus Park |
| City Hall Road × NH01 | 28.971469, 80.182391 | T | Narrow north lane; wider south arm to City Hall/DAO compound. No zebra/signals observed |
| Hospital Link × NH01 | 28.970509, 80.185187 | T (south arm only) | Zebra across NH01; **speed-limit 20 sign**; H-pole transformer NW corner. **Hotel Opera Rd does NOT join NH01** (E–W road ~300 m south, City Hall Rd ↔ Hospital Link) |
| Baramdev Rd × NH01 | ~28.967976, 80.193071 | skewed cross | Wide flared junction |
| Bhasi N–S road × NH01 | 28.965179, 80.201736 | cross | Outer urban limit; road name UNVERIFIED |

Bus parking: Bus Park S side W of Campus Rd (MAH-003); verified spillover — buses on the
**north dirt apron opposite the Bus Park**, auto-rickshaw stands Campus–City Hall north,
formal concrete bus shelter on the north shoulder E of Baramdev. No marked bays.

### 1.3 How the code derives the zone (no hardcoded coordinates)

`src/scene/highwayFrontage.ts`:

- **Anchor**: roads of class `motorway` / `primary` / `secondary` whose name matches the
  Mahendra pattern (`mahendra` not followed by a letter — so "Mahendranagar …" never
  matches — or महेन्द्र not followed by नगर). OSM `trunk` maps to `motorway` in this
  engine (`src/data/osm.ts`), and NH01 is trunk/primary in OSM, so all three classes are
  accepted. **No fallback** to unnamed or generically-named arterials — without a
  Mahendra-named highway road there is no anchor.
- **Zone**: the anchor polylines + a **60 m corridor band** (carriageway + shoulders +
  frontage plots; notes: N 15–35 m from the centreline, S built frontage first ~30 m).
  Sanity gate: total length ≥ 200 m (a named stub is not the corridor). The dataset
  defines the extent — streamed tiles clip the highway to their bbox, so the code treats
  whatever part of the named highway is present; the verified core segment above is the
  real-world extent this corresponds to.
- **Junctions**: shared vertices of degree ≥ 3 on the highway (endpoint counting as in
  streetDetails) + geometric segment crossings (datasets like the demo grid carry no
  shared vertices), deduped within 15 m, capped at 48, sorted W→E. Crossing road names
  come from the data, never invented; the highway's own name never appears as a junction
  name.
- **Snapshot pass**: the bundled snapshot's bbox stops at **28.9676**, south of NH01
  (~28.9705 at Hospital Link, 28.9752 at the canal bridge), and carries **no
  motorway/primary/secondary roads at all** (clipped classes: residential 159, path 21,
  service 2) — so the zone is null in the snapshot and the corridor builds only in the
  streamed world (OSM NH01) and the demo — honest non-coverage, same pattern as
  MAH-003/004/005/008. **Activation risk (recorded):** if the streamed dataset carries
  NH01 ways without a Mahendra name (some OSM ways are unnamed or carry only `ref=NH01`,
  which this engine does not keep), the zone stays null there too. No unnamed-road
  fallback is invented.

### 1.4 Boundary ownership vs MAH-001…008

- **MAH-003** owns the Bus Park block south of NH01 west of Campus Rd (interface at the
  Campus Rd south arm + Adarsh road). Its station layout already parks spillover buses on
  the north apron (`busStation.ts`: "Highway-shoulder spillover", up to 6 parallel-parked)
  — **MAH-009 adds only the apron ground beneath them, never duplicate buses**
  (test-asserted: the MAH-009 layout carries no bus list; demo `detail-parked-buses`
  count unchanged in kind).
- **MAH-004/005** own the City Hall / District Admin blocks south via City Hall Rd
  (compound wall is the interface; NH01 is the MAH-005 cluster's north boundary).
  `municipal.ts` / `districtAdmin.ts` untouched.
- **MAH-001/002** own the bazaar grid further south, reached via the Campus / City Hall /
  Hospital Link / Baramdev south arms; Adarsh road + Hotel Opera Rd are the E–W seams.
- **MAH-009** owns the carriageway + shoulders + frontage plots (N: 1 plot deep to the
  rear plot line / canal bank; S: to the Bus Park block / compound wall / 1–2 plots east
  of Hospital Link). Every MAH-009 system yields to all earlier zone masks (MAH-001 disc,
  MAH-002 lanes, AREA-004 hospital band, MAH-003 station, MAH-004 municipal, MAH-005
  district admin, MAH-006 parks, MAH-007 chowk, MAH-008 eye disc) — see the wiring in
  `traffic.ts` / `streetDetails.ts` / `people.ts` / `landscape.ts` / `powerDetails.ts`.
  MAH-001–008 geometry and counts are untouched (full suite green; the demo AREA-004
  torana/garden counts stay 1 — test-asserted).

## 2. Commercial frontage (imagery record — NOT continuous, three characters)

- **Madan–Campus north:** scattered/semi-continuous 1–2 storey workshops, schools, cafes
  with gaps/fields. South same stretch: tree-covered institutional (Road Division, Armed
  Police) + Bus Park dirt lot — no shopfronts.
- **Campus–Hospital Link north:** most continuous — 3–4 storey (some 5) mixed-use, flat
  concrete roofs, painted facades, balconies, ground shops (shutters/open fronts),
  signboards/billboards (legible: Asian Paints, Burger Paints, Bharosha Care, Yamaha,
  TVS — evidence only, no sign text in 3D). South Campus–City Hall: hotel row (labels
  only), then open grass/tree compound to City Hall/DAO (MAH-004/005 — untouched).
- **Hospital Link–Baramdev:** north large modern hotel ("MANTRA" vertical sign legible,
  listing name UNVERIFIED, ~28.9708, 80.1855, 5-storey glass), Hotel Elite (blue roof),
  unfinished brick building, small shops; south open plots/houses. East of Baramdev:
  1–2 storey workshops/showrooms/warehouses (Hero/Honda/Bajaj labels), tiles workshops
  with materials on forecourts, Sital Hospital, Hotel Chetan.
- General form: flat concrete roofs centre; blue/grey/rusty corrugated tin workshops W/E;
  setback 5–15 m dirt apron (not on the carriageway edge); compound walls/gates at
  institutional/hotel plots; unfinished concrete buildings at Brahmdev + NW of Campus.
  Frontage buildings keep their data footprints/heights (heuristic heights — engine
  limit); per-building floors UNVERIFIED.
- **Petrol pumps (verified listings, on NH01 core):** Seti Mahakali Oil Store
  (28.9718984, 80.1822017, north side — tall **DARK** metal canopy, NOT green); Bipin Oil
  Store (28.9704376, 80.1859045, north side — **RUSTY** corrugated canopy, NOT green).
  **Green-canopy pump NOT VERIFIED** — the 2026-11-29 catalogue's "petrol pump green
  canopy (Bipin, NH01)" line is superseded by this study; the generic green canopy in
  `poiDetails.ts` is never used inside the corridor (dark/rusty variants instead).
- **EV charging listings (duplicates — physical count UNVERIFIED):** Blue Sagarmatha
  (28.9712493, 80.1815857, south side); Bhimdatta-04 (28.9737245, 80.1775595, north
  west); Campus cluster (3 duplicate listings, likely 1–2 sites); eastern label-only
  (pin UNVERIFIED). Modelled conservatively: one charger per POI inside the corridor.
- Furniture: streetlights tall single-arm poles sporadic, ~40–60 m where present
  (estimate; type UNVERIFIED — roads.ts places lamps every 32 m on primary-class roads
  generically); concrete poles both sides (denser north east segment), dense wire
  bundles, H-pole transformer at Hospital Link (powerDetails band treatment: detailed
  heads + junction-anchored transformers); signs: NH01 route markers, speed 20 at
  Hospital Link, yellow direction board E of Campus (illegible), green sign at bridge
  (illegible), black-yellow striped poles at Campus east; no traffic signals at sampled
  junctions; barriers: bridge parapet only; trees: mature broadleaf continuous along the
  south verge Campus–City Hall, scattered elsewhere (species UNVERIFIED).

## 3. Inventory (snapshot + demo, from `tools/mah009-inventory.ts`)

Snapshot pass: zone **null** (0 Mahendra-named highway roads; no motorway/primary/
secondary roads in the clipped snapshot — honest non-coverage, §1.3).

Demo pass (pipeline exercise, not real Mahendranagar): zone derives from the demo
arterial (renamed `Demo Mahendra Highway`): length 656.3 m, data width 20.8 m (6 lanes —
the demo arterial, NOT the real 7.5–9.0 m carriageway; data governs, discrepancy
recorded), 9 derived junctions (grid crossings; only the diagonal arterial carries a
name), corridor counts: **73 buildings / 135 trees / 10 POIs / 1 area**; fuel POIs in
corridor 2, EV POIs 2; bridge-flagged roads on the highway 0.

## 4. Structures (MAH009-SHL/SGN/APR/TMP + fuel/EV intercepts; streamed world + demo only)

| ID | Structure | Basis |
|---|---|---|
| MAH009-SHL-01 | Formal concrete bus shelter, north shoulder 50 m E of the easternmost derived junction | VERIFIED existence (E of Baramdev); chainage estimated |
| MAH009-SGN-01 | Speed-limit sign at the Hospital-named junction (plain round board, red rim, NO numerals) | VERIFIED (speed 20); lettering not modelled |
| MAH009-APR-01 | Dirt parking apron opposite the Bus Park (60 × 10 m ground patch) | VERIFIED apron; extent parametric; MAH-003 spillover buses already park here |
| MAH009-TMP-01…04 | Parked auto-rickshaws, north side between the Campus + City Hall junctions | VERIFIED stand; count/spots estimated; only when both junctions are name-derived |
| — | Fuel POIs in corridor → dark (Seti-type) / rusty (Bipin-type) canopy variants, seed-picked, still count toward `MAX_FUEL` | VERIFIED canopy colours; green NOT VERIFIED |
| — | EV POIs in corridor → 1 charger each (generic pair elsewhere) | Conservative — physical count UNVERIFIED |
| — | 3 idler spots (shelter, apron, Hospital Link corner) | Ordinary public activity only |

Covered generically by existing systems (recorded, not duplicated): edge lines + centre
dashes + zebra crossings at junction arms + bridge parapet on bridge-flagged segments
(`roads.ts`); streetlights every 32 m on primary-class roads (`roads.ts` lamp spots);
poles/wires/transformers (`powerDetails.ts`, corridor gets the dense band treatment);
bus-stop shelters every ~250 m, milestones, manholes, billboards, direction signs
(`streetDetails.ts` primary-road systems); vehicles via the traffic system (per-class
mixes already include buses/trucks/tempus on primary roads — no routes or volumes
invented).

Not modelled (UNVERIFIED): exact width at any chainage; bridge deck width/structure;
sign texts (except the legible ones quoted in §2); per-building floors; junction control
beyond "no signals observed"; streetlight spacing/type; drainage/culvert/manholes (the
open nala E of City Hall Rd is covered only where the data carries a waterway/drain —
roads.ts' generic drain ribbons; no channel invented); tree species; Hotel Laxmi /
MANTRA listing names+pins; eastern EV pin; Bhasi road name; green-canopy pump (not
found); EV physical count; Hotel Opera Rd end junction forms.

## 5. People and vehicles in the zone (engine evidence)

- **Traffic** (`traffic.ts`): paths whose midpoint lies in the corridor get the +0.24
  load boost (ORed with earlier bands — already-boosted paths unchanged) and the
  everyday-clothing palette at 1.8× walker density. Test-asserted: walkers on corridor
  paths increase; total walkers increase; spawn deterministic. Vehicles use the existing
  per-class mixes (primary: buses, trucks, cars, motos, tempus, bicycles) on the real
  highway geometry — **no traffic volumes or routes invented**.
- **PeopleManager** (`people.ts`): routes touching the corridor rank ninth (0.0078125,
  below every earlier tier) and are exempt from the 320 m park-centre filter; 3 idlers
  (shelter, apron, Hospital Link corner) appended after the MAH-008 idlers so the `rnd()`
  stream for every existing person is unchanged. Fictional background characters in
  ordinary public activities only.
- **Street details** (`streetDetails.ts`): bench/bin density ORs `inHw`; the bike/kerb
  block qualifies corridor roads with a `skipEarlier009` guard that skips sample points
  inside any earlier zone on highway-only-qualified roads. Note: `streetDetails` skips
  `motorway`-class paths entirely (pre-existing engine behaviour) — if the streamed NH01
  arrives as `motorway` (OSM trunk), its kerbs get no benches/bins/bikes there (recorded
  as data-limited; the demo arterial is `primary` and is covered).
- **Power** (`powerDetails.ts`): corridor roads join the dense band (24 m spacing,
  detailed heads, telecom wire, junction-anchored transformers — the verified H-pole
  transformer treatment). Yields via the shared `inBand` OR (already-banded roads
  unchanged).
- **Landscape** (`landscape.ts`): real OSM trees in the corridor get mature scale,
  running after the MAH-008 boost and before the campus boost. No trees invented.
- Hand pumps untouched (standing user instruction). Controls untouched.

## 6. Camera waypoints (demo-derived; real-ground equivalents from §1–2)

| ID | View | Real-ground equivalent |
|---|---|---|
| MAH009-CAM-01 | Aerial flythrough along the highway (W→E, points every ~150 m) | Madan Chowk bridge → Baramdev junction |
| MAH009-CAM-02 | Street-level at the westernmost junction looking east | Canal bridge / Brahmdev market looking SE |
| MAH009-CAM-03 | Vehicle-following shot along the corridor (same path, road level) | Driving NH01 Madan Chowk → Baramdev |
| MAH009-CAM-04 | Bus shelter + north apron from the carriageway | North shoulder E of Baramdev |
| MAH009-CAM-05 | Spillover apron opposite the Bus Park looking south | North apron opposite Bus Park (28.9719, 80.1790) |
| MAH009-CAM-06 | Easternmost junction + frontage looking west | Baramdev junction looking NW |

## 7. Sources, confidence, unresolved uncertainty

- **Sources**: MAH-009 verification notes (2026-11-30 imagery study: Google Maps
  satellite 16–20z, Google Earth 1/17/2025 + Mar 7 2025 historical, Street View Sep 2024
  at 5 sampled points, place-listing photos); bundled Bhimdatta snapshot (road classes +
  bbox); `tools/mah009-inventory.ts` runs (snapshot + demo); GOOGLE-EARTH-CATALOGUE-
  2026-11-29 (NH01 corridor section — its green-canopy line superseded, §2).
- **Confidence**: segment + junctions HIGH (satellite + Street View agree); cross-section
  MEDIUM (scale-bar ±1.5 m); frontage character MEDIUM (labels + form, floors
  unverified); pump canopies HIGH (listing photos); EV count LOW (duplicated listings);
  shelter/sign/apron positions MEDIUM (verified existence, parametric chainage).
- **Unresolved / UNVERIFIED**: exact width at any chainage; bridge deck width/structure;
  sign texts beyond the legible ones; per-building floors; junction control beyond "no
  signals observed"; streetlight spacing/type; drainage/culvert/manholes; tree species;
  Hotel Laxmi / MANTRA listing names+pins; eastern EV pin; Bhasi road name; green-canopy
  pump (not found); EV physical count; Hotel Opera Rd end junction forms; whether the
  streamed dataset names NH01 ways with a Mahendra name (activation risk, §1.3); imagery
  ~Jan–Mar 2025 (Street View Sep 2024) — current state may differ.
- **Engine honesty**: the app is a stylized Three.js map inside a fixed performance
  budget (≤40 draw calls / ≤300k tris). Photo-true facades and realistic human faces are
  beyond reach; every structure here is parametric on data-derived anchors with
  individually placed detail, and people stay as real humans as far as the engine allows
  (proportions, skin tones, varied everyday clothing, natural walking, feet on ground).
