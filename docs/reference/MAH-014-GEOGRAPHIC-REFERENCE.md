# MAH-014 — Western Frontage (Option B narrow scope): Geographic Reference

**Area:** Gobralya-18 north frontage + Airport Road north
institutional strip, Mahendranagar (Bhimdatta, Kanchanpur).
**Module:** `src/scene/westernFrontage.ts`. **Inventory:**
`tools/mah014-inventory.ts`. **Tests:**
`tests/westernFrontage.test.ts`. Verification:
`MAH-014-verification-notes.md` (2026-11-30 imagery study).

**Plain statement (the headline finding): there are NO
distinct western residential or commercial BLOCKS outside
MAH-013.** The only dense block fabric on the west side is
the Janaki Tol grid = MAH-013's west block. West of it the
fabric is (i) a linear Airport Road ribbon, (ii) a sparse
Gobralya-18 diagonal frontage, (iii) dispersed rural
farmsteads in paddy fields (Kiran Tol / Harit Tole fringe).
A "western blocks" MAH-014 would have duplicated MAH-013
or mislabelled rural fringe as urban blocks. The user
delegated the scope choice (2026-11-30, "choose best
options"); **Option B was chosen**: MAH-014 = Gobralya-18
north frontage + Airport Road north institutional strip
only. **The Kiran Tol / Harit Tole rural farmstead fringe
stays as fields + base-layer data buildings (context) —
no rural-fringe module was built, and no blocks were
invented in fields.**

## 1. Area boundary

Traced scope polygon (not straight; EST ±, from the
verification notes):

- **N** = Airport Rd north building line / cricket-ground
  north edge, EST lat 28.9690±0.001 (lng 80.1705→80.1785;
  continuous fabric breaks behind the N frontage at EST
  lat 28.9685±0.0008). Excludes the NH01 corridor.
- **E** = Campus Rd west edge, EST lng 80.1785±0.0005
  (Airport Rd → Pusplal Chowk). Excludes the bazaar grid.
- **S** = Simsar Villa bend (EST 28.9635±0.0008,
  80.1715±0.0008) → Gobralya-18 centerline → Pusplal
  Chowk (28.9619197, 80.1781276). South of Simsar Villa
  the Gobralya-18 east frontage is MAH-013.
- **W** = the ditch/stream tree-line west of Janaki Tol
  (Airport Rd EST 28.9670±0.0005, 80.1735±0.0005 → Simsar
  Villa bend) + the Airport Rd west ribbon's west end
  (EST lng 80.164±0.001). MAH-013's straight "EST lng
  80.1730–80.1740" edge is **superseded** by this traced
  tree-line.

**Overlap rule (critical, test-asserted):** MAH-014 begins
**west of the ditch tree-line** (north segment) and **west
of the Gobralya-18 centerline** (south segment), and
**north of the Airport Rd centerline** for the north
strip. The Janaki Tol grid, GWALLEK school, and all lanes
east of the ditch are MAH-013 — never classified, never
duplicated.

**Data derivation (NO hardcoded coordinates):** the zone
derives from dataset geometry only — Airport Rd lines
(named, MAH-010's road), west-boundary lines (Sadak ५ /
Campus Rd via MAH-013's `classifyBoundaryRoad`), the
Gobralya-18 diagonal (name where the data carries the
Google name; OSM carries it unnamed `noname=yes`, so a
geometry fallback chains NW–SE diagonal
residential/tertiary segments that touch Airport Rd west
of the west boundary and the west boundary south of
Airport Rd), and ditch lines from data waterways west of
the west boundary + south of Airport Rd. The Simsar Villa
bend derives as the diagonal↔ditch closest approach, else
the diagonal's maximum heading change (≥15°); the
Gobralya zone keeps only the north segment (Airport Rd →
bend). Two sub-zones are kept strictly separate
(test-asserted): (i) the **Airport Rd north strip** (N of
the Airport Rd centerline, ≤250 m depth, W of the west
boundary — off-corridor parcels only; the carriageway +
immediate frontage treatment is MAH-010's and is never
re-treated), (ii) the **Gobralya-18 north frontage** (the
wedge between the diagonal and the ditch, N of the bend,
≤150 m band). Gates: each sub-zone needs ≥200 m of spine
west of the boundary. The Gobralya predicates carry an
explicit ¬inWestBlock exclusion (MAH-013 claims the
diagonal itself as a west lane in OSM-style data, so its
40 m lane band is MAH-013's — MAH-014 yields there);
layout POI frontages use wedge side tests + a
bend-arclength guard instead, because frontage geometry
cannot duplicate MAH-013 (which places nothing at
institutions or hotels) while the verified Ace / Simsar
POIs front the diagonal inside that band.

**Wards:** S of Airport Rd = Bhimdatta-18; N = Bhimdatta-04;
far W beyond the stream = Bhimdatta-15 (outside scope).
Names exactly as shown: "Gobralya-18", "Gobralya-4" (N),
"Gobralya-15 Harit Tole", "Harit Tole Rd", "Kiran Tol",
"Janaki Tol". No other neighbourhood name verified; none
invented.

## 2. Surroundings / neighbouring areas

- **MAH-013** (Central Residential Blocks) owns the Janaki
  Tol grid + south block, everything east of the ditch /
  east of the Gobralya south segment. MAH-014 yields to
  it everywhere (¬inWestBlock predicates, skipEarlier014
  guard, hash-gate plot complement).
- **MAH-010** (Airport Road) owns the Airport Rd carriageway
  + immediate frontage treatment. MAH-014 takes only the
  off-corridor parcels north of the centerline; points on
  the carriageway never classify (test-asserted).
- **MAH-012** (University Road + Science Campus Road) owns
  the Campus Rd corridor at the east boundary and the FWU
  maidan. The demo "Demo Ace Public" POI deliberately
  carries no school/college word so MAH-012 never claims
  it as an institution anchor.
- **MAH-007** (Madann Chowk) sits at the strip's east end
  (Airport Rd × Campus Rd, EST 28.9670±0.0005,
  80.1785±0.0005) — excluded by the west-boundary side
  test.
- **MAH-001 / MAH-002** (bazaar + market lanes) are east of
  Campus Rd — excluded by the same side test.
- **MAH-006** (Mahendra parks): the triangular Campus Rd
  park is south-east, outside scope.
- **NH01 corridor** (MAH-009) is north of the strip's
  cricket-ground edge — excluded; the strip depth gate
  (250 m) stops well short of it.
- **Kiran Tol / Harit Tole fringe** (W3/W4): rural
  farmsteads in paddy — context only (fields + base-layer
  buildings). The far-west stream (EST lng 80.159–80.160)
  is the Ward 18/15 boundary, outside scope.

## 3. Feature inventory

### 3.1 Zones (MAH014-ZN)

- **MAH014-ZN-1 Airport Rd north strip** — N of the Airport
  Rd centerline, W of Campus Rd, ≤250 m deep. Contents:
  the Ward 4 N-frontage ribbon shops/houses (Bohara Auto
  parts, Arun Nasta Pasal, Niraj Construction, Hanuman
  Mandir, Kalpana Pharmacy 28.9672982/80.1726168, TVS
  Showroom, Berger Paints, RN Traders, Nirmala General
  Store, Keshav Chand Wine Shop — listing labels only;
  shopfronts/shutters UNVERIFIED); behind the frontage the
  Bajinath cricket ground, Covered Hall, Shivshakti
  Garment workshop/warehouse, Baijnath Engineering
  College, United Public Secondary School, vacant plots.
  The S frontage (Royal Futsal, Ace Public School, Radio
  Rastriya FM, NAST, District Police Office) is south of
  the centerline — MAH-010 corridor side / MAH-013, never
  re-treated here.
- **MAH014-ZN-2 Gobralya-18 north frontage** — the wedge
  between the Gobralya diagonal and the ditch tree-line,
  Airport Rd junction (EST 28.9673±0.0005, 80.1705±0.0005)
  → Simsar Villa bend. Contents: Ace Public School
  compound (E side), Yogendra Thakurathi Shopping mall
  (single blue-roof building, isolated), Simsar Villa
  hotel at the bend, scattered detached houses; W side
  open paddy. South of the bend = MAH-013.

### 3.2 Buildings / plots (MAH014-BLD)

- Airport ribbon: attached+detached mixed, flat concrete
  dominant + pitched metal. **Storeys verified ONLY at
  the Kalpana Pharmacy photo** (2-storey unfinished frame
  + 1–2 storey houses) — never generalised; heights are
  the data heuristic. Detail Round 1's archetype facades
  govern the buildings here like everywhere else (no new
  shader branches).
- Gobralya frontage: detached houses in plots. Plot
  walls/gates derive from data footprints (dominant-axis
  frame + 3.5 m margin), hash-complement to
  groundDetails' generic walls (only houses it skips are
  eligible — no house is ever double-walled,
  test-asserted), detached-signal + ≥10 m boundary
  clearance, cap 40 plots. Compound walls are visible as
  plot boundaries in imagery; height/material UNVERIFIED
  (generic masonry + coping, parametric).
- Industrial/warehouse: Shivshakti-type large shed
  buildings from data (kind industrial/warehouse or
  industrial archetype) get a loading-apron treatment,
  cap 6.
- OSM footprints are sparse W of Campus Rd and very
  sparse W of Gobralya-18 — satellite shows more roofs
  than OSM (Kiran Tol, Airport Rd 2nd row). **Footprint
  density is never used as a count**; the gap is recorded.
  No building counts, occupancy, or household details are
  modelled anywhere.

### 3.3 Roads (MAH014-RD)

- **Airport Rd** (MAH-010's road; MAH-014's strip spine):
  paved, EST 7–9 m ±1 m + dirt shoulders; ward boundary.
  Data widths govern.
- **Gobralya-18**: Google name; OSM unnamed (Way 249344024
  `noname=yes`, surface=unpaved grade2; stub 1056891033
  paved) — **surface UNVERIFIED**, never modelled as
  definitively paved; data surface governs. EST 5–7 m ±1
  m. OSM सडक ४ labels the Campus Rd S segment, NOT
  Gobralya. Derived by name where carried, else by the
  geometry fallback (NW–SE diagonal component touching
  Airport Rd west of the boundary + the west boundary
  south of Airport Rd, ≥200 m).
- **Campus Rd** (MAH-012): the east boundary; MAH-014
  never classifies it.
- **Ditch/stream tree-line**: both western streams are
  tree-covered, **water UNVERIFIED — no stream water
  surface is modelled**. Ditch lines derive from data
  waterways where present (absent in the bundled
  snapshot, whose 3 waterways are the eastern Salghadi
  stream).

### 3.4 Junctions (MAH014-JN)

Derived from shared vertices + geometric crossings
(names from data only, never invented):

- Airport Rd × Gobralya-18 (EST 28.9673±0.0005,
  80.1705±0.0005) — the diagonal's north end.
- Airport Rd × Campus Rd (EST 28.9670±0.0005,
  80.1785±0.0005) — Madann Chowk (MAH-007), the strip's
  east end.
- Gobralya-18 × Pusplal Chowk (28.9619197, 80.1781276) —
  the diagonal's south end (MAH-012 junction; south of
  the bend, outside the MAH-014 zone).
- Harit Tole Rd × Gobralya-18 S (EST 28.9585±0.001,
  80.1725±0.001) — rural fringe, context only.

Snapshot derivation: 11 junctions on the strip (all
unnamed crossings — the snapshot carries no crossing
names there). Demo: 4 strip junctions (incl. Demo
Gobralya Road + Demo University Road), 12 Gobralya
junctions.

### 3.5 Structures (MAH014-INS)

All parametric on data anchors (existence verified,
chainage parametric — flagged); merged into one mesh
(`detail-western-frontage`), Detail Round 1 facades
untouched:

- **Shopfronts** (cap 12): generic forecourt slab + awning
  + counter at north-side shop POIs only (≤30 m of Airport
  Rd). No lettering, no business identity invented;
  shutters/detail UNVERIFIED.
- **Institution frontages** (cap 8): paved slab + bench +
  planters at school/college/Ace POIs in either sub-zone.
- **Simsar Villa forecourt**: paved slab + gate posts +
  low walls at the name-gated hotel POI (the bend).
- **Cricket oval**: flattened oval + pitch strip +
  boundary posts, only where a grass/field area ≥4,000 m²
  exists in the strip (data-gated; no stands invented).
  Snapshot: the 59,214 m² grass area north of Airport Rd
  (321×337 m raw, clipped to bbox at build) → oval clamped
  130×100 m. Demo: the 10,800 m² `demo/west/cricket` grass
  → 112×82 m.
- **Warehouse aprons** (cap 6): concrete slab + dock block
  at data industrial buildings in the sub-zones.
- **Plot walls/gates**: see 3.2.
- **Ncell GSM tower**: lattice mast (~15 m, parametric),
  only where the data carries a tower/mast POI
  (verified tower EST 28.963±0.001, 80.170±0.001 in the
  west fields — towers anchor on either side of the
  diagonal). Else record-only.
- **Paddy patches** (cap 6): field-toned patches with bund
  ridges on data field/grass areas ≥800 m² west of the
  diagonal (the verified open paddy side).
- **Idler spots** (3): a ribbon shop front, an institution
  gate, the cricket edge (fallbacks: Simsar forecourt /
  plot gate / zone centres). Ordinary everyday activity;
  fictional people only, real-human treatment; no
  exaggerated traffic or artificial crowds.

### 3.6 Camera waypoints (MAH014-CAM)

Derived from zone geometry at runtime (no hardcoded
coordinates in code); recorded here as the verified
vantage points:

- **MAH014-CAM-1** Airport Rd × Gobralya-18 junction
  (EST 28.9673, 80.1705) — looking south down the diagonal.
- **MAH014-CAM-2** Simsar Villa bend (EST 28.9635,
  80.1715) — the wedge pinch point, ditch tree-line west.
- **MAH014-CAM-3** Cricket ground north edge (EST lat
  28.9690) — looking south across the oval to the ribbon.
- **MAH014-CAM-4** Kalpana Pharmacy photo point
  (28.9672982, 80.1726168) — the only storey-verified
  frontage.

## 4. Sources and confidence

- Google Maps satellite 17–19z (©2026) + Google Earth web
  (capture date not displayed — UNVERIFIED) + OSM (Query
  Features + way pages) + Street View layer/place photos
  2024 (panoramas black; thumbnails only) — browser task
  385fdfe7, 2026-11-30 17:15–17:25 +0545. Full detail in
  `MAH-014-verification-notes.md`.
- Bundled snapshot `public/snapshots/bhimdatta.json`
  (bbox S 28.9604 / W 80.1739 / N 28.9676 / E 80.1821;
  250 roads, 1,825 buildings, 2 POIs, 11 areas, 3
  waterways) via `tools/mah014-inventory.ts`.
- **Snapshot derivation (honest):** the north strip
  derives as a thin sliver — Airport Rd sits at the north
  bbox edge (11 named segments, 884 m west of the west
  boundary, centre 28.967468/80.175204, 11 junctions, 1
  building inside the strip, cricket candidate from the
  north grass area, 0 POI anchors — the snapshot carries
  no school/hotel/shop/tower POIs). The Gobralya frontage
  does **not** derive in the snapshot (no "Gobralya-18"
  name; the north segment lies west of bbox W 80.1739;
  no qualifying diagonal component; ditch lines absent —
  all 3 snapshot waterways are the eastern Salghadi
  stream). The full scope lives in the streamed world +
  demo.
- **Demo derivation:** named diagonal ("Demo Gobralya
  Road", a straight N–S grid road — demo geometry ≠ real
  NW–SE diagonal, names only; it stays a MAH-013 west
  lane, so MAH-013 demo lanes are unchanged). At snapshot
  scale both sub-zones derive (strip 250 m west of the
  boundary, 4 junctions; Gobralya 798 m, 12 junctions,
  bend none — straight road); 7 POI anchors (2 strip
  institutions, 1 strip shop, Ace + Simsar + tower +
  kirana on the frontage); cricket 10,800 m²; layout 1
  shopfront, 3 institution frontages, Simsar forecourt,
  cricket oval 112×82 m, tower, 1 paddy patch, 3 idlers;
  plots 0 (the dense demo grid puts every wedge house
  inside MAH-013's lane bands / attached signal —
  recorded). At the small test bbox the strip does not
  derive (Airport Rd western share ~175 m < 200 m gate) —
  asserted in tests.
- Heights are heuristic everywhere (data `heightSource`);
  per-building photo-true facades are beyond the engine —
  data footprint/position/floors/roof + Detail Round 1
  individually-varied facades.

## 5. UNVERIFIED list

- Google Earth capture date.
- Gobralya-18 surface (satellite light-grey vs OSM
  unpaved) — data surface governs; never modelled as
  definitively paved.
- Eye Marg / Harit Tole Rd / Kiran Tol Rd / Gobralya Rd
  surfaces beyond dirt appearance.
- Storeys everywhere except the Kalpana Pharmacy photo
  point — never generalised.
- Shopfront / shutter detail (Street View black) —
  generic parametric treatment only.
- Compound wall height/material — generic parametric.
- Stream water presence/width (both streams tree-covered)
  — no water surface modelled.
- Drainage; footpath alignments; poles/wires/lights
  (except the Ncell tower + Airport Rd curb photo).
- Building counts (OSM footprints sparse W of Campus Rd,
  very sparse W of Gobralya-18; satellite shows more
  roofs) — density never used as a count.
- Interior uses beyond listing labels; unfinished-shell
  count.
- Ward line exact (±30–50 m EST).
- No Street View west of Gobralya-18; ground furniture
  otherwise UNVERIFIED.
- The ditch line in the streamed world depends on OSM
  waterway coverage; where absent, the bend derives from
  heading change only.
