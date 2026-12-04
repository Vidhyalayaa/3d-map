# MAH-010 — Airport Road and Adjoining Built-Up Area: Geographic Reference

Generated 2026-11-30 from the bundled Bhimdatta snapshot (`public/snapshots/bhimdatta.json`,
clipped to its bbox) and the demo city via `tools/mah010-inventory.ts`, plus the 2026-11-30
imagery verification study (`MAH-010-verification-notes.md`, Google Maps satellite 16–20z,
Google Earth 1/17/2025, Street View Sep 2024 at Madann Chowk + Street-1, OSM 17–18z).
Real-world facts below come from that study; data-derived facts come from the inventory
run. Nothing is invented: features the imagery or the data cannot establish are labelled
UNVERIFIED and are not reconstructed as fact. **No airport buildings exist in the segment
and none are modelled.**

## 1. Boundary definition

### 1.1 Segment identification (evidence)

- **Recommended reconstruction segment:** Madann Chowk (**28.967465, 80.179715**) east to
  the Hospital Link crossroads (**28.966955, 80.185129**), **~0.53 km** by road — the
  bazaar's northern edge. Continuous bazaar shopfronts end at Street-1 (28.967431,
  80.182245); Street-1 → Hospital Link is institutional/scattered frontage with gaps.
- The same OSM way (240345730) continues east: to the Inland Revenue bend (28.966745,
  80.187111), then a ~45° SE diagonal merging with Hospital Road at 28.965070, 80.190042
  (west of Jhilke Chowk Bhagatpur 28.964990, 80.191533). Madann → merge ~1.04–1.05 km.
  Road name east of Hospital Link UNVERIFIED in Google labels. Westward the road
  continues past TVS Showroom (28.967711, 80.176211) toward the (temporarily closed)
  Majhgau airstrip; western terminus UNVERIFIED — no airport buildings described, none
  modelled.
- Cross-section (scale-bar estimates ±3 m; exact widths UNVERIFIED): kerb-to-kerb
  **14–18 m** Madann–Hospital Link, ~10–14 m on the SE diagonal; building-to-building
  22–30 m at north forecourts. **No median anywhere.** Paved asphalt throughout (OSM
  surface=asphalt). B/W striped kerb on the south side in the bazaar segment; narrow
  concrete footpath ~2–3 m south side; north side at Street-1 is the Governments
  Parking cobbled forecourt (benches/trees). Kerbside parking (motorbikes/e-rickshaws)
  both sides. Drainage: a khola (open channel) crosses UNDER the road east of Street-1
  near Nepal Telecom — culvert form UNVERIFIED; kerbside drains/manholes UNVERIFIED
  (none clearly observed).
- **Hotels correction:** KJS Inn + Hotel Laxmi are on NH01 (~450 m north), NOT on
  Airport Rd. Hotel Opera is on Campus Rd. Rara Hotel is the only hotel observed
  fronting/set back from Airport Rd in the bazaar segment.

### 1.2 Junctions (W→E, imagery pin reads)

| Junction | Coordinates | Form | Notes |
|---|---|---|---|
| Madann Chowk × Campus Rd (N) / Street Number 5 (S) | 28.967465, 80.179715 | staggered/curved 4-way | MAH-007 owns it (island at curve apex); zebra on Airport Rd arms UNVERIFIED |
| Street-4 T | 28.967406, 80.180375 | T (south) | bazaar galli |
| Galli No. 3 T | 28.967422, 80.180928 | T (south) | bazaar galli |
| City Hall Road / Street-2 | 28.967488, 80.181673 | staggered diagonal 4-way | City Hall Road north arm → NH01; south arm becomes Street-2 below Bhanu Path |
| Street-1 × Airport Rd | 28.967431, 80.182245 | T (south) | **Governments Parking** cobbled forecourt north side (benches/trees); not a through road to NH01 |
| Hospital Link × Airport Rd | 28.966955, 80.185129 | full 4-way | **zebras on all arms + small centre marker**; OSM names it दशरथ चन्द चौक (Dasharath Chand Chowk) |

NH01 connections (context, MAH-009 territory): Campus Rd × NH01 28.971944, 80.180055;
City Hall Road × NH01 28.971578, 80.182233; Hospital Link × NH01 28.970376, 80.185291.
Hotel Opera Rd does NOT join Airport Rd directly (via Campus Rd / City Hall Road).

### 1.3 How the code derives the zone (no hardcoded coordinates)

`src/scene/airportRoad.ts`:

- **Anchor**: non-path/service roads whose name matches the Airport pattern
  (`airport` / एअरपोर्ट — the same pattern `marketLanes.ts` uses for the grid's north
  edge). **No fallback** to unnamed continuations: the snapshot's unnamed east arm is
  never grabbed by continuity. Without an Airport-named road there is no anchor.
- **Zone**: the anchor polylines + a **50 m corridor band** (carriageway + kerbside
  parking + frontage: the south bazaar block runs ~40–50 m to Bhanu Path; the north
  first-row shops + compounds sit within ~50 m). Sanity gate: total length ≥ 200 m.
  The dataset defines the extent — streamed tiles clip the road to their bbox, so the
  code treats whatever part of the named road is present; the verified segment above
  is the real-world extent this corresponds to.
- **Junctions**: shared vertices of degree ≥ 3 on the anchor roads (endpoint counting
  as in streetDetails) + geometric segment crossings (datasets like the demo grid
  carry no shared vertices), deduped within 15 m, capped at 48, sorted W→E. Crossing
  road names come from the data, never invented; the road's own name never appears as
  a junction name.
- **Snapshot pass**: the bundled snapshot DOES carry the named road — एअरपोर्ट सडक,
  residential class, data width 6.6 m — but only the arm **west** of Madann Chowk
  (clipped at the bbox west edge 80.1739). The recommended Madann → Hospital Link
  segment is the **unnamed east arm** in the snapshot (MAH-007 recorded the junction
  arms as एअरपोर्ट सडक W / सडक ५ S / unnamed E / unnamed N) and the Hospital Link
  crossroads (80.185129) sits east of the bbox (80.1821). So the snapshot zone covers
  the named western arm + the Madann junction; the full named segment derives in the
  streamed world (OSM way 240345730, ref 72A003R — the ref is not kept by this engine).
  **Activation risk (recorded):** if the streamed dataset carries the road without an
  Airport name (some OSM ways are unnamed or carry only `ref=72A003R`), the zone stays
  null there too. No unnamed-road fallback is invented.

### 1.4 Boundary ownership vs MAH-001…009

- **MAH-007** owns Madann Chowk (junction apron/island at the segment's west end) —
  MAH-010 yields; `madannChowk.ts` untouched.
- **MAH-001/002** own the bazaar grid south of Bhanu Path / Ram Shah Path. The south
  frontage block (Airport Rd ↔ Bhanu Path, one block deep) is MAH-002 grid territory;
  MAH-010 takes the road corridor + frontage treatment only, yielding to the lanes
  masks (13 of the snapshot corridor's 61 buildings also fall in the MAH-002 rectangle
  and keep MAH-002 treatment; 18 fall in the MAH-007 disc).
- **MAH-004** owns the Municipality executive compound + Multipurpose Building south of
  the open field (Street-1 → Hospital Link south side); `municipal.ts` untouched.
- **MAH-005** owns the District Admin / District Court compound north; `districtAdmin.ts`
  untouched.
- **MAH-006** owns Mahendra Statue Park (south of Airport Rd at Bhanu Path; its prior
  pin 28.9674375, 80.1817179 sits ~5 m from the City Hall × Airport Rd junction pin —
  the park is not remodelled); `mahendraParks.ts` untouched.
- **MAH-010** owns the carriageway + kerbs/footpaths + frontage treatment (N: first-row
  plots to their rear lines; S: to Bhanu Path / the Municipality north wall). Every
  MAH-010 system yields to all earlier zone masks (MAH-001 disc, MAH-002 lanes,
  AREA-004 hospital band, MAH-003 station, MAH-004 municipal, MAH-005 district admin,
  MAH-006 parks, MAH-007 chowk, MAH-008 eye disc, MAH-009 highway corridor) — see the
  wiring in `traffic.ts` / `streetDetails.ts` / `people.ts` / `landscape.ts` /
  `powerDetails.ts`. MAH-001–009 geometry and counts are untouched (full suite green;
  the demo AREA-004 torana/garden counts stay 1 — test-asserted).

## 2. Adjoining built-up area (imagery record)

- **South, Madann→Street-1:** continuous bazaar shopfronts ONE block deep (Airport Rd ↔
  Bhanu Path/Ram Shah Path ~40–50 m south): 2–4 storeys, flat roofs/parapets, ground
  shops with roller shutters + signboards, upper residential/balconies. Two legible
  signs only (New Betal Collection; partial Shubh Lakshmi Fancy) — evidence only, no
  sign text in 3D. MAH-002 territory (boundary care, §1.4).
- **South, Street-1→Hospital Link:** frontage breaks — large open grass/earth field
  ~100 m deep (northern forecourt of the Municipality executive compound, MAH-004 —
  exact compound wall UNVERIFIED), unfinished concrete-frame building at its south
  edge. East of Hospital Link: Multipurpose Building (28.966407, 80.185458, MAH-004)
  set back ~50 m with earth forecourt; scattered houses/fields to Jhilke.
- **North, Madann→Street-1:** first-row shops facing the road (1–3 storeys; jewellers'
  row / Gold Street near Street-1), Khanepani/Water Supply compound (trees), Vegetable
  Market set back ~100 m. Depth ~80–150 m to Hotel Opera Rd.
- **North, Street-1→Hospital Link:** small shops, Nepal Telecom (28.967202, 80.183905,
  set back ~20 m), large green-roof warehouse ~80 m back (name/use UNVERIFIED), open
  plots, wooded District Administration / District Court compound (MAH-005 — court
  building set back north, stream along edges).
- **North, east of Hospital Link:** District Court compound, Inland Revenue (duplicate
  pins — correct building UNVERIFIED), Survey Office at the bend, Bhagatpur houses.
- **West of Madann:** Khula Manch (28.968786, 80.179022; ~90×175 m walled bare-earth
  ground — MAH-007 modelled the field where the grass polygon survives), TVS Showroom;
  south: District Police compound (pin UNVERIFIED), Asmi Iron Fabricators sheds, Mini
  Market open plot.
- Furniture: streetlights tall grey poles, spacing ESTIMATED 30–40 m in the bazaar
  segment (type UNVERIFIED — roads.ts places lamps generically); concrete utility
  poles both sides, dense wire bundles, transformers at Madann + Street-1
  (powerDetails band treatment: detailed heads + junction-anchored transformers);
  traffic signs/direction boards: none legible — UNVERIFIED, none invented; bus stops:
  none observed — UNVERIFIED; parking: Governments Parking (labelled, north at
  Street-1), Asmi yard, Multipurpose forecourt, informal kerbside; trees: scattered
  mature (Khula Manch walls, compounds, forecourt — species UNVERIFIED); zebras
  confirmed only at Hospital Link (all arms) + the Inland Revenue bend east arm; other
  Airport Rd zebras UNVERIFIED (roads.ts' generic junction treatment covers arms where
  the data carries junctions — recorded, not claimed as verified).

## 3. Inventory (snapshot + demo, from `tools/mah010-inventory.ts`)

Snapshot pass: zone **derives** (unlike MAH-009): 6 clipped एअरपोर्ट सडक segments,
length **633.2 m**, data width 6.6 m (residential class — the real carriageway is est.
14–18 m; data governs, discrepancy recorded), centre 80.177523 E / 28.967497 N,
direction ~E (0.999, 0.033). Junctions: 6 derived (MAH010-JN-01…06); JN-06 is the
Madann Chowk node (80.179703, 28.967415, crossing name सडक ५ — the same node MAH-007
derived); the other five are unnamed crossings west of Madann. Corridor counts:
**61 buildings / 27 trees / 1 POI / 1 area**; boundary ownership: 13 buildings also in
the MAH-002 rectangle, 18 also in the MAH-007 disc, 0 trees in the MAH-002 rectangle.
Layout in the snapshot: forecourt **absent** (no Street-1-named junction — Street-1's
north half is snapshot-absent), centre marker **absent** (Hospital Link outside the
bbox), 1 idler spot (south shopfront) — honest.

Demo pass (pipeline exercise, not real Mahendranagar): zone derives from the demo grid
road (named `Demo Airport Road`): length 656.3 m, data width 7.6 m (2 lanes — the demo
grid road, NOT the real est. 14–18 m carriageway; data governs, discrepancy recorded),
10 derived junctions (incl. `Demo Street 1` and `Lang Street`), corridor counts:
**79 buildings / 118 trees / 9 POIs / 1 area**; 8 buildings also in the MAH-007 disc.

## 4. Structures (MAH010-FCT/MRK + generic systems; streamed world + demo; snapshot keeps only the idler spot)

| ID | Structure | Basis |
|---|---|---|
| MAH010-FCT-01 | Governments Parking cobbled forecourt, north side at the Street-1 junction (20 × 10 m slab + 2 benches) | VERIFIED labelled parking + cobbled forecourt with benches/trees; extent parametric; name-gated (Street-1 junction) |
| MAH010-MRK-01 | Small centre marker at the Hospital Link crossroads (tapered concrete post) | VERIFIED small centre marker; form generic; name-gated (Hospital junction) |
| — | 3 idler spots (forecourt bench, Hospital Link corner, south shopfront mid-segment) | Ordinary public activity only |

Covered generically by existing systems (recorded, not duplicated): B/W kerb stripes +
south footpath ribbon + zebra crossings at junction arms + centre/edge markings
(`roads.ts`); streetlights (`roads.ts` lamp spots); poles/wires/junction transformers
(`powerDetails.ts`, corridor joins the dense band — the verified Madann/Street-1
transformer treatment); benches/bins/parked cars + motorbike rows + kerb stones
(`streetDetails.ts` band density — the verified kerbside parking both sides); vehicles
via the traffic system (per-class mixes already include cars/taxis/buses/trucks/tempus
— no routes or volumes invented).

Not modelled (UNVERIFIED): exact widths/lane markings; sidewalk widths; underground
drainage, manholes, the khola culvert form east of Street-1; streetlight type/spacing;
traffic sign texts/locations (none legible); bus stops (none observed); per-building
storeys/uses/signs (except the 2 legible, evidence only); Telecom/warehouse/court
internal form; Inland Revenue building identity; District Police precise pin; Statue
Park exact boundary; Municipality compound wall; road name/terminus west + east of
Hospital Link; tree species; **any airport buildings (none observed — do not invent)**.

## 5. People and vehicles in the zone (engine evidence)

- **Traffic** (`traffic.ts`): paths whose midpoint lies in the corridor get the +0.24
  load boost (ORed with earlier bands — already-boosted paths unchanged) and the
  everyday-clothing palette at 1.8× walker density. Test-asserted: walkers on corridor
  paths increase; total walkers increase; spawn deterministic. Vehicles use the
  existing per-class mixes on the real road geometry — **no traffic volumes or routes
  invented**.
- **PeopleManager** (`people.ts`): routes touching the corridor rank tenth (0.00390625,
  below every earlier tier) and are exempt from the 320 m park-centre filter; 3 idlers
  (forecourt, Hospital Link corner, south shopfront) appended after the MAH-009 idlers
  so the `rnd()` stream for every existing person is unchanged. Fictional background
  characters in ordinary public activities only.
- **Street details** (`streetDetails.ts`): bench/bin density ORs `inAr`; the bike/kerb
  block qualifies corridor roads with a `skipEarlier010` guard that skips sample points
  inside any earlier zone on airport-only-qualified roads.
- **Power** (`powerDetails.ts`): corridor roads join the dense band (24 m spacing,
  detailed heads, telecom wire, junction-anchored transformers — the verified Madann +
  Street-1 treatment). Yields via the shared `inBand` OR (already-banded roads
  unchanged; the lanes band already covers the road west of Street-1 via the grid
  rectangle).
- **Landscape** (`landscape.ts`): real OSM trees in the corridor get mature scale,
  running after the MAH-009 boost and before the campus boost. No trees invented.
- Hand pumps untouched (standing user instruction). Controls untouched.

## 6. Camera waypoints (demo-derived; real-ground equivalents from §1–2)

| ID | View | Real-ground equivalent |
|---|---|---|
| MAH010-CAM-01 | Aerial flythrough along Airport Road (W→E, points every ~100 m) | Madann Chowk → Hospital Link crossroads |
| MAH010-CAM-02 | Street-level at the westernmost junction looking east | Madann Chowk looking east along the shopfronts |
| MAH010-CAM-03 | Vehicle-following shot along the corridor (same path, road level) | Driving Airport Rd Madann → Hospital Link |
| MAH010-CAM-04 | Governments Parking forecourt from the carriageway | North forecourt at Street-1 (28.967431, 80.182245) |
| MAH010-CAM-05 | South shopfront frontage at mid-segment looking east | Bazaar shopfronts between Galli No. 3 and City Hall Rd |
| MAH010-CAM-06 | Easternmost junction + frontage looking west | Hospital Link crossroads (28.966955, 80.185129) looking west |

## 7. Sources, confidence, unresolved uncertainty

- **Sources**: MAH-010 verification notes (2026-11-30 imagery study: Google Maps
  satellite 16–20z, Google Earth 1/17/2025, Street View Sep 2024 at Madann Chowk +
  Street-1, OSM 17–18z); bundled Bhimdatta snapshot (road names/classes/widths +
  bbox); `tools/mah010-inventory.ts` runs (snapshot + demo); GOOGLE-EARTH-CATALOGUE-
  2026-11-29 (bazaar core section — Airport Rd paved, black-white kerbs, slab
  footpaths, centre dashes).
- **Confidence**: segment + junctions HIGH (satellite + Street View + OSM agree);
  cross-section MEDIUM (scale-bar ±3 m); frontage character MEDIUM (labels + form,
  floors unverified); forecourt/centre-marker existence HIGH (labelled/observed),
  positions MEDIUM (parametric); hotels correction HIGH (pins on NH01).
- **Unresolved / UNVERIFIED**: exact widths/lane markings; sidewalk widths;
  underground drainage/manholes/culvert form; streetlight type/spacing; traffic sign
  texts/locations; bus stops; per-building storeys/uses/signs (except 2 legible);
  Telecom/warehouse/court internal form; Inland Revenue building identity; District
  Police precise pin; Statue Park exact boundary; Municipality compound wall; road
  name/terminus west + east of Hospital Link; tree species; whether the streamed
  dataset names the road with an Airport name (activation risk, §1.3); imagery
  ~Jan 2025 (Street View Sep 2024) — current state may differ.
- **Engine honesty**: the app is a stylized Three.js map inside a fixed performance
  budget (≤40 draw calls / ≤300k tris). Photo-true facades and realistic human faces
  are beyond reach; every structure here is parametric on data-derived anchors with
  individually placed detail, and people stay as real humans as far as the engine
  allows (proportions, skin tones, varied everyday clothing, natural walking, feet on
  ground).
