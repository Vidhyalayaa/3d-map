# MAH-005 — District Administration Office and Government Offices: Geographic Reference

**Area:** MAH-005 (District Administration Office and Government Offices, Mahendranagar)
**Status sequence:** NOT STARTED → GEOGRAPHICALLY MAPPED → BASIC GEOMETRY COMPLETE → OBJECT DETAILING IN PROGRESS → MICRO-DETAILING IN PROGRESS → ANIMATION IN PROGRESS → **QUALITY INSPECTION** (FULLY COMPLETED not claimed — see MAH-005-QC-REPORT.md)
**Geographic verification:** 2026-11-30 (Google Maps satellite 17–19z, place listing + place photos; Street View at the gate unusable). Full notes: `~/workspace/goals/vidhyalayaa-3d-map-development/hidden_files/MAH-005-verification-notes.md`.
**Inventory generator:** `tools/mah005-inventory.ts` (`npx tsx tools/mah005-inventory.ts [snapshot.json] > inventory.json`). All IDs below are emitted by that tool.
**Data reality:** the bundled Bhimdatta snapshot (bbox north 28.9676, east 80.1821) does not reach the cluster and carries no government POIs (snapshot pass: 0 government POIs, 0 government-kind buildings, anchors all-null, zone null). MAH-005 is live in the streamed world + demo city only, like MAH-003/004. Inventories below are demo-derived through the exact app pipeline; real-world layout facts come from the imagery study.

## 1. Boundary definition

### 1.1 Identification record — the government cluster (evidence)

The imagery study verified the government cluster south of NH01 Mahendra Rajmarg, bisected by Hospital Link. The institutions are **separate** — none is assumed to belong to the District Administration Office (user directive 2026-11-30).

| Institution | Pin / position (imagery) | Relationship | Code treatment |
|---|---|---|---|
| **District Administration Office** (जिल्ला प्रशासन कार्यालय, महेन्द्रनगरको) | 28.9694946, 80.1841215, category District Office | Inside (main compound) | Anchor + compound layout (`districtAdminLayout`) |
| **CDO Quarter** | Immediately S of the compound; own walled compound, own gate E to Hospital Link; L-shaped dark-roof ~20×15 m, 1–2 storeys. Pin UNVERIFIED (label only) | Adjacent (separate compound) | Satellite layout (`cdoQuarterLayout`) |
| **District Traffic Office** (जिल्ला ट्राफिक कार्यालय) | N of compound, S side of NH01 between City Hall Road and Hospital Link (~150 m N of the main building); two long low red/orange pitched-roof buildings in open yard. Pin UNVERIFIED | Adjacent | Satellite layout (`trafficOfficeLayout`) |
| **City Police** | Label over trees ~40–60 m N of the main building; NO distinct building at pin | Record only | Anchor classified for the inventory record; **no building modelled** |
| **Kanchanpur District Court** | E of Hospital Link, mid-cluster, large complex in trees. Pin UNVERIFIED | Adjacent (separate) | Anchor only — builds from real footprints (civic detail), no hero geometry |
| **Inland Revenue Office** | E of Hospital Link, N side of the E–W junction road, 28.9670139, 80.1870128 (label confirmed) | Adjacent (separate) | Anchor only — real footprints |
| **Survey Office Kanchanpur** | E of Hospital Link, S of Court, near Inland Revenue. Pin UNVERIFIED | Adjacent (separate) | Anchor only — real footprints |
| **Mahakali Ayurved Dispensary** | E of Hospital Link, between Court and Survey. Pin UNVERIFIED | Adjacent (separate) | Anchor only — real footprints |
| **District Public Health Office** | Confirmed (X58P+84X Hospital Link ≈28.968, 80.185) — WHICH building UNVERIFIED | Adjacent (separate) | **Not classified** — record only, no building assigned |
| ≥3 generic "सरकारी कार्यालय" pins | E of Hospital Link; identities UNVERIFIED | Adjacent | Not classified — record only |
| Southern group: Mahakali Provincial Hospital (AREA-004, done), Division Forest Office, Government Veterinary Hospital, Election Office (28.964861, 80.18811) | S of the E–W junction road | Neighbouring / future | Out of MAH-005 zone; hospital untouched |
| District Police Office Kanchanpur | ~1 km SW | Excluded | Not in cluster |

### 1.2 Cluster boundary (imagery reads)

- **N** = NH01 Mahendra Rajmarg (wide divided NW–SE).
- **W** = City Hall Road + canal (City Hall itself is MAH-004, west of the canal — shared boundary).
- **E** = ~150–250 m E of Hospital Link (Hospital Link bisects the cluster).
- **S** = E–W road at the Hospital Link junction (Inland Revenue fronts it).
- Hotel Opera Rd does NOT bound the cluster. Corner coordinates are UNVERIFIED — the code derives boundaries from roads, never from invented corners.

### 1.3 How the code derives the zones (no hardcoded coordinates)

`src/scene/districtAdmin.ts`:

- **Anchors** (`districtAdminAnchors`): candidates are POIs of any kind + named buildings of kind `government`/`public`/`civic`/`courthouse`, classified by NAME patterns (District Administration / जिल्ला प्रशासन; CDO Quarter; Traffic Office / ट्राफिक; District Court / जिल्ला अदालत; Inland Revenue / आन्तरिक राजस्व; Survey / नापी; Ayurved / आयुर्वेद; City Police). The District Admin pick is the name-matched candidate with the most buildings within 150 m (same density rule as MAH-001/002/004). Satellites must lie within 700 m of it. Without a District Admin candidate everything is null. Name-matching (not kind-matching) is deliberate: MAH-004 already owns the `townhall` kind, and the data has no dedicated district-administration kind.
- **Cluster rectangle** (`districtAdminZone`): bounding box of all classified anchors, expanded to the nearest bounding roads — N = closest E–W road north of the extent (NH01), S = closest E–W road south (the junction road), W = closest N–S road west (City Hall Road), E = closest N–S road east of the extent, or the extent + 80 m where none is mapped (the imagery-read cluster extent ~150–250 m E of Hospital Link; the anchor extent already reaches most of it). N/W/S roads are required — missing side → null (nothing invented). Sanity gates: width 150–900 m, depth 120–700 m, anchor inside. +10 m margin (road centreline → rectangle edge).
- **Compound rectangle**: E = first N–S road east of the District Admin anchor (Hospital Link) + 10 m margin; W = E − 120 m (imagery estimate: forecourt + building + tree belt); N = anchor − 80 m (wall/treeline ~60–80 m N of the building); S = anchor + 60 m (wall vs the CDO Quarter); clamped inside the cluster rectangle. No east road → compound null (cluster systems still work; no hero geometry).
- **Demo derivation (verified):** cluster 230 × 230 m (minX 46.9, maxX 276.9, minZ −306.8, maxZ −76.8 projected), compound 120 × 140 m. Demo anchors: District Admin (139.8, −220.3), CDO Quarter (139.8, −150.0), Traffic Office (139.8, −275.4), Court (229.7, −230.3), Inland Revenue (229.7, −110.2), Survey (229.7, −175.2), Ayurved (229.7, −200.4), City Police label (109.6, −265.5).

### 1.4 Relationship to MAH-001 / MAH-002 / MAH-003 / MAH-004 / AREA-004

- **MAH-001 (bazaar disc) / MAH-002 (market lanes):** ~600 m S — no overlap; all MAH-005 systems are zone-gated and inert there (verified: demo bench unchanged in structure, 314/314 tests).
- **MAH-003 (bus station):** ~550–600 m NW along NH01 — no overlap; MAH-005 shader masks yield to the bus-station mask in any boundary strip.
- **MAH-004 (municipal):** City Hall (MAH-004) sits west of the canal, ~110 m W of the District Admin compound; in the real world the MAH-005 cluster rectangle's west edge (City Hall Road) puts City Hall inside the rectangle's west strip. MAH-005 yields: ground/road shader masks are suppressed where MAH-004's municipal mask applies; civic detail and paint jitter exclude the municipal zone; the tree boost runs after MAH-004's. MAH-004 recorded District Admin as neighbour only and built no District Admin structures, so nothing is duplicated. The MAH-004 executive compound (~555 m S) and Multipurpose Building are outside the MAH-005 zone.
- **AREA-004 (Mahakali Hospital):** S of the junction road — outside the MAH-005 zone; `hospital.ts` untouched; MAH-005 masks also yield to the hospital band.

## 2. Compound and satellite layout record (imagery, 2026-11-30)

### 2.1 District Administration compound

- Walled compound S of NH01, W of Hospital Link. East edge = Hospital Link (wall set back a few m). North edge = E–W wall/treeline ~60–80 m N of the main building. South edge = E–W wall/path vs the CDO Quarter. West edge UNVERIFIED (dense trees/canal — tree belt east of City Hall). Forecourt trapezoidal (N wall angles SE to the gate; S wall angles SW).
- ONE main gate, east, onto Hospital Link, aligned with the entrance; two zebra crossings flank the driveway junction; small white sentry/gatehouse just inside N of the gate. Second gate UNVERIFIED. Gate leaf/barrier UNVERIFIED.
- Main building ~35–40 m E–W × 25–30 m N–S (scale-bar estimate, approximate). Perimeter wings around a central covered atrium (pale-blue translucent central roof; photos: 3-storey atrium, railings, tiled ground floor, waiting chairs/benches, service counters). Exterior white/off-white, 3 floors, flat roof with dark/red-brown trim, white east portico with sign "जिल्ला प्रशासन कार्यालय" (record only — no readable text modelled; plain board). Wings flat dark-grey roof.
- Nepal flagpole before the east entrance (plain pole + simple flag plane; no emblem detail).
- Inside: small blue-roof shed/garage S among trees; sentry/kiosk near the gate; no other large building. Forecourt parking E (some marked bays) + informal parking on Hospital Link. Mature trees N/W/S; lawn S forecourt; paved driveway.
- Signboard readable: "नेपाल सरकार / गृह मन्त्रालय / जिल्ला प्रशासन कार्यालय" (+ कञ्चनपुर partial) — record only; no seals/logos/text modelled. Outdoor benches/notice boards UNVERIFIED.

### 2.2 CDO Quarter

Own walled compound immediately S, own gate E to Hospital Link (zebra visible), L-shaped dark-roof ~20×15 m house, 1–2 storeys.

### 2.3 District Traffic Office

N of the compound, S side of NH01 between City Hall Road and Hospital Link: two long low red/orange pitched-roof buildings in an open yard.

### 2.4 How the code builds it

- `districtAdminLayout(zone, seed)` — axis-aligned compound layout (Hospital Link runs N–S in the real cluster and in the demo grid): four 3-storey white wings (~37 × 27 m overall, 7 m deep) around the atrium slab (pale-blue translucent, opacity 0.55), white portico on the east wing, white wall + dark top rail on E (gate gap at the building axis) / N / S with trapezoidal angled segments to the gate, **no west wall** (UNVERIFIED tree belt), gate posts + plain board (leaf not modelled), paved driveway, two zebra crossings on Hospital Link, sentry hut (reused `guardHutGeometry`), blue shed S (reused), flagpole (reused), southern lawn plane, nose-in marked parking bays along the east forecourt + seeded cars/motos, 3 idler spots (gate, portico, forecourt).
- `cdoQuarterLayout(centre, yaw)` — L-shaped house (20×10 + 8×12 wing, dark gabled roofs), own wall ~36×30 m with gate gap on the road side, 1 idler spot.
- `trafficOfficeLayout(centre, yaw)` — two 24×8 blocks, red/orange gabled roofs, dirt yard plane, 1 idler spot.
- East-of-Hospital-Link offices: **no hero geometry** — civic-archetype buildings on real footprints inside the zone get institutional hardware (canopy, meter box, downpipe) via `buildings.ts`; otherwise recorded as labels here. Buildings are never invented for them.
- Meshes (poiDetails.ts): `detail-district-admin-compound`, `detail-district-admin-blocks`, `detail-district-admin-atrium` (transparent), `detail-cdo-quarter`, `detail-traffic-office`, `detail-district-admin-cars`, `detail-district-admin-motorcycles` (instanced, caps 16/20). Cars/motorcycles join the SMALL_DETAILS 200 m tier in CityScene.
- Zone-gated systems (all inert without the zone): ground-tone + road-wear shader branches (`visualPatches.ts` / `roads.ts`, userData `districtAdminGround`/`districtAdminRoad` + `daMin/daMax`, re-applied in `serialize.ts`, realistic branches `DA_ASPHALT`/`DA_SOIL` in `realistic.ts`); mature-tree boost (`landscape.ts`, after MAH-004); detailed gates/walls + forecourt stone scatter outside all earlier bands (`groundDetails.ts`); denser benches/bins/bike rows (`streetDetails.ts`); dense poles (`powerDetails.ts`); paint jitter + civic detail excluding lanes/hospital/municipal (`buildings.ts`); traffic +0.24 boost, ×1.8 walkers, everyday-clothing palette (`traffic.ts`); rigged-cast route tier 0.125 + 5 idlers appended last (`people.ts`). Hand pumps untouched. Controls code untouched.

## 3. Road inventory (demo-derived, MAH005-RD-001 … MAH005-RD-009)

9 roads intersect the demo cluster rectangle (5 m sampled in-zone length; 1 primary + 8 residential grid roads). Real-world counterparts: NH01 (primary, N), Hospital Link (N–S spine, zebras at District Admin/CDO/Court gates, informal parking E side), City Hall Road + canal (W), the E–W junction road (S), Hotel Opera Rd (short E–W lane S of City Hall — does not bound the cluster), Airport Rd ~600 m S.

## 4. Building inventory (demo-derived, MAH005-BLD-001 … MAH005-BLD-066)

66 demo buildings have centroids in the cluster rectangle; 29 inside the compound rectangle. In the streamed world these are the real OSM/Overture footprints (heights heuristic unless tagged). The District Admin main building, CDO Quarter and Traffic Office build from the layouts above (anchored to classified POIs/buildings); the Court/Revenue/Survey/Ayurved buildings are whatever footprints the data carries.

## 5. Government structures (MAH005-GOV-001 … MAH005-GOV-037, demo layout)

37 structures: 4 main-building wings, atrium roof, east portico, 4 perimeter-wall segments, east gate, driveway, 2 zebra crossings, sentry hut, blue shed, flagpole, southern lawn, 8 parking bays, CDO Quarter main + wing + 5 wall segments + gate, 2 Traffic Office blocks + yard. **No City Police structure** (label only).

## 6. Parked vehicle inventory (demo layout, MAH005-VEH-001 … MAH005-VEH-017)

17 parked vehicles in the compound forecourt: 7 cars in marked bays + 10 motorcycles (seeded, caps 16 cars / 20 motorcycles).

## 7. Junctions, trees, POIs (demo-derived)

0 junctions (demo grid vertices share no endpoints — same artefact as MAH-004's demo pass; streamed OSM ways share vertices), 11 trees, 10 POIs (the 8 MAH-005 anchors + temple + college demo POIs inside the rectangle).

## 8. Adjacent institutions (labels only, real area)

District Public Health Office (building assignment UNVERIFIED — not classified, no building assigned); ≥3 generic "सरकारी कार्यालय" pins E of Hospital Link (identities UNVERIFIED); southern group S of the junction road (Mahakali Provincial Hospital = AREA-004 complete; Division Forest Office; Government Veterinary Hospital; Election Office 28.964861, 80.18811) — neighbouring/future scope, outside the MAH-005 zone. District Police Office Kanchanpur (~1 km SW) excluded.

## 9. Neighbouring-area continuity

- **West:** City Hall Road + canal shared boundary with MAH-004 (City Hall west of the canal). MAH-005 masks yield to MAH-004 in the overlap strip; no MAH-004 geometry is duplicated or modified.
- **Spine:** Hospital Link runs N–S through the cluster, continuing S past the junction road to the hospital (AREA-004) and further S to the MAH-001/002 grid (~700 m) and the MAH-004 executive compound on Street-1.
- **North:** NH01 links NW to the MAH-003 bus station (~550–600 m).
- **South:** the junction road is the zone's south edge; the southern institutional group beyond it is future scope.

## 10. Camera waypoints (demo-derived; real-ground equivalents from §1–2)

| ID | Kind | Note |
|---|---|---|
| MAH005-CAM-01 | aerial 220 m | Cluster centre looking down (compound W of Hospital Link, CDO S, Traffic N, Court/Revenue row E) |
| MAH005-CAM-02 | aerial 90 m | NE corner oblique looking SW across the compound (trapezoidal forecourt, wings + atrium roof) |
| MAH005-CAM-03 | ground 1.7 m | On Hospital Link outside the east gate, looking in past the sentry hut |
| MAH005-CAM-04 | ground 1.7 m | Forecourt before the east portico (wings, grills, marked bays) |
| MAH005-CAM-05 | ground 1.7 m | CDO Quarter gate + L-shaped house |
| MAH005-CAM-06 | aerial 120 m | Traffic Office yard S of NH01 |

## 11. People and vehicles in the zone (engine evidence)

Demo-derived from `traffic.ts` formulas (cluster boost +0.24 cap 1.5; pedestrian want ×1.8, everyday-clothing palette): walkable length in zone 2,135.4 m → ≈134.6 expected walkers at peak; drivable length 2,135.4 m → expected moving vehicles ≈ moto 437.2, tempu 123.7, car 47.8, bicycle 31.1, truck 10.2, bus 7.2 (global caps scale these down in large cities). Rigged cast: 5 idlers (compound gate/portico/forecourt, CDO gate, Traffic yard) + cluster routes at tier 0.125. People are fictional background characters with adult proportions, skin tones and everyday clothing (standing rule) — no real identities, no invented employee identities.

## 12. Sources, confidence, unresolved uncertainty

**Sources:** Google Maps satellite 17–19z + place listing/photos (2026-11-30 study); `GOOGLE-EARTH-CATALOGUE-2026-11-29.md` line 29 (govt cluster south of NH01: District Administration, court, election office, CDO Quarter in grove); bundled snapshot (non-coverage verified by tool); demo city (pipeline inventories).

**Confidence:** District Admin compound layout — high (satellite + place photos); CDO Quarter / Traffic Office existence + form — medium-high (satellite reads); Court/Revenue/Survey/Ayurved labels — medium (Maps labels; exact pins UNVERIFIED except Inland Revenue); City Police — label only, no building (high confidence in the negative).

**UNVERIFIED (recorded, never invented):** west wall line (tree belt/canal); corner coordinates (bounding roads used instead); City Police building (none modelled); exact pins for CDO/Traffic/Court/Survey/Ayurved; Public Health building assignment (not classified); heights/floors beyond the District Admin main building (3); gate leaf/barrier; outdoor benches/notice boards; second gate; satellite capture date; atrium interior detail (railings/counters seen in photos — exterior roof suggestion only); compound dimensions beyond the ~35–40 × 25–30 m main-building estimate (scale-bar, approximate).
