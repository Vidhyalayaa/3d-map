# MAH-007 — Madann Chowk and Connecting Streets: Geographic Reference

**Area:** MAH-007 (Madann Chowk and Connecting Streets, Mahendranagar)
**Status sequence:** NOT STARTED → GEOGRAPHICALLY MAPPED → BASIC GEOMETRY COMPLETE → OBJECT DETAILING IN PROGRESS → MICRO-DETAILING IN PROGRESS → ANIMATION IN PROGRESS → **QUALITY INSPECTION** (FULLY COMPLETED not claimed — see MAH-007-QC-REPORT.md)
**Geographic verification:** 2026-11-30 (Google Maps satellite 17–20z, Google Earth data 1/17/2025, Street View Sep 2024, OSM, Wikimedia/Panoramio 2011 photo). Full notes: `~/workspace/goals/vidhyalayaa-3d-map-development/hidden_files/MAH-007-verification-notes.md`.
**Inventory generator:** `tools/mah007-inventory.ts` (`npx tsx tools/mah007-inventory.ts [snapshot.json] > inventory.json`). All IDs below are emitted by that tool.
**Data reality:** unlike MAH-003/004/005, the bundled Bhimdatta snapshot **does** carry this junction — POI `ofm/poi/11840/6813/2` "Madann Chowk" (kind `attraction`) at 80.179601/28.967518, just inside the snapshot's north edge (28.9676), plus the junction's road graph. The snapshot pass therefore derives the real zone. Two snapshot limits: the Campus Rd north arm is clipped ~9 m north of the junction (the streamed world carries the full road to NH01), and the Khula Manch grass polygon (`overture/l/c7248bbe-536f-38a3-a832-5570149d2b8f`, 32,440 m² unclipped) extends north beyond the bbox — `clipCityToBBox` leaves only ~808 m², below the 5,000 m² classification gate, so in the snapshot the island builds but the field wall/goalposts do not (they are live in the streamed world + demo where the polygon survives clipping). Real-world layout facts come from the imagery study; code-derived facts come from the inventory tool.

## 1. Boundary definition

### 1.1 Identification record — TWO different junctions (evidence)

The imagery study's key finding: **"Madann Chowk" and "Madan Chowk" are two different junctions ~1.23 km apart and must not be merged.** MAH-007 builds only the bazaar junction; the NH01 junction is documented in §7 and never built by MAH-007.

| Junction | Position | Evidence | Code treatment |
|---|---|---|---|
| **Madann Chowk (double-n) — MAH-007 TARGET** | 28.967519, 80.179599 (OSM way 557839436 centre); snapshot POI 80.179601/28.967518 | OSM tags historic=wayside_cross, tourism=attraction, name=Madann Chowk. Name history: v1 2018 "Puspalal Chowk" (place_of_worship/hindu) → v2 2018 "Madan Chowk" → v4 2026-01-12 renamed "Madann Chowk" (double-n). The 2011 Panoramio photo "Madan chowk, kanchanpur" (camera 28.967469, 80.179525) shows this junction with a tiered circular central platform, shop rows, and the open field (Khula Manch) with football goals behind. Snapshot POI `ofm/poi/11840/6813/2` | Name-classified anchor (double-n pattern) + junction/arms derived from the road graph (`madannChowk.ts`) |
| Madan Chowk (single-n) — NOT MAH-007 | Google pin 28.9754402, 80.1710071, Plus Code X5GC+5C, ~1.23 km NW | NH01 (Mahendra Rajmarg) × canal-side road at the canal bridge (Free Line / Bhetghat Chautari). Skewed T/Y, no island/statue. OSM has NO Madan Chowk there; whether locals call it Madan Chowk or the pin is misplaced is UNVERIFIED (no signboard seen at either junction). Documented in §7 only | **Never classified** — the name pattern requires the double-n spelling (or the Devanagari मदन चोक, which the 2011 photo caption attaches to the bazaar junction; OSM has no Madan Chowk at NH01) |
| Mama Bhanja Chowk | 28.9547076, 80.1863082 (SE of the bazaar) | Confirmed distinct (MAH-002 study correction) | Out of scope |
| "Madan trailor" | Clothing shop on Street Number 5, ~60 m S of Airport Rd | Not a chowk; possible name-confusion source only | Not modelled (business names are evidence only; no invented sign text in 3D) |

### 1.2 The junction (imagery reads)

- **Form:** staggered/curved 4-way cross, **NOT a roundabout**. Roads: Airport Road (E–W, OSM ref 72A003R) × Campus Road (N arm, curved along the E edge of Khula Manch) × Street Number 5 (S arm, bazaar W edge). N–S alignment with a slight curve/offset at Airport Rd (Street 5 ~25 m E of the Campus Rd curve apex per OSM).
- **Chowk feature:** small circular island/platform with a central pole/feature at the curve apex, N side of Airport Rd, SE corner of Khula Manch. **~8–12 m diameter** in 2025 imagery (scale-bar estimate ±30%); the 2011 platform looked ~15–20 m. **Central feature identity UNVERIFIED** (OSM wayside_cross / v1 hindu shrine suggest a shrine; cannot be read in imagery — no statue name invented; the model is a plain two-tier platform + plain pole). A small statue/plinth at the NW garden edge in Street View (N view) is UNVERIFIED — not modelled.
- **Road widths (scale-bar estimates ±30%):** Airport Rd paved ~12–15 m + shoulders; Campus Rd N ~7–9 m; Street 5 S ~6–8 m (effective width reduced by parked motorbikes). Snapshot data carries all four arms at 6.6 m residential — the data width governs the model; the imagery widths are recorded here as the known discrepancy (same class as MAH-002's spine-width note).
- **Markings/kerbs:** zebra stripes visible across the Street 5 S arm (Earth crop) and across the Street-4/Galli-3 S arms. Zebra/lane markings across the Airport Rd arms UNVERIFIED (may be faded). B/W kerb stones at the SE corner + S side of the E arm (verified — the island model carries a B/W kerb ring). Otherwise dirt footpaths/shoulders. Drainage UNVERIFIED. Rubble at the NE corner Sep 2024 (roadworks?).
- **Poles/wires:** dense leaning concrete utility poles + many overhead wires at all corners (the existing powerDetails system covers poles/wires from the road graph). Streetlight type UNVERIFIED.
- **Khula Manch (NW):** open dirt field with football goals and a curved S wall (imagery + 2011 photo). In the snapshot the best data candidate is the grass polygon `overture/l/c7248bbe…` (32,440 m² unclipped, centroid 80.178844/28.968516, nearest point ~45 m from the POI) — identity **MEDIUM confidence** (the polygon carries no name in the data; it is the mapped grass area where imagery shows the field). The polygon extends north beyond the snapshot bbox, so after `clipCityToBBox` only ~808 m² survives and the field does not classify in the snapshot (see Data reality above).
- **Buildings around the junction (imagery labels — evidence only; no invented sign text in 3D):** NW: Khula Manch field + Abhivadan Palace / Bhageshwor Suit area W along Airport Rd. NE (N side of Airport Rd, E of Campus Rd): 2–3-storey shop-houses (D.D. Enterprises, Shalini cloth shops, Lumbini Sun Chadi Pasal, Yo Yo Mobile Care, Yogi Collection). SW: Asmil Iron Fabricators, open dirt plot with trees (MINI MARKET plot), Western Multi Meat Mart W. SE (bazaar side): Daju Bhai Restaurant & Cafe, Perfect Ladies Shop, Diya Shoe Center (S side Airport Rd, Street View verified), Surya Shoe Center, Shubh Lakshmi Fancy Store, Ashim Shoes (down Street 5), Ncell Centre, Rastriya Banijya Bank Mahendranagar, Hotel New Anand, Madan trailor (W side Street 5). Dense 2–4-storey flat-roof shop-houses, ground-floor retail, upper residential/office, goods displayed outside, motorbikes/bicycles on footpaths. Per-building floors UNVERIFIED (2–3, some 4) — the model keeps each building's real footprint/position from data with the engine's heuristic heights; no shop identities are modelled (the snapshot carries no retail tags).

### 1.3 How the code derives the zone (no hardcoded coordinates)

`src/scene/madannChowk.ts`:

- **Anchor** (`madannChowkAnchors`): a POI of any kind whose name matches `/madann\s*chowk|मदन\s*चोक/i` — double-n required in Latin so the NH01 single-n pin can never match (test-asserted). The candidate must sit within 60 m of a road junction; the nearest such candidate wins. **Khula Manch** = the largest grass-kind area ≥5,000 m² whose nearest point is within 150 m of the anchor with its centroid north or west of the junction (identity MEDIUM confidence, recorded above). Without an anchor the zone is null (nothing invented).
- **Junction node** (`nearestJunction`): the nearest shared vertex of degree ≥3 (segment-end counting — endpoint 1, mid-path 2, the streetDetails rule) within 60 m of the anchor; fallback = a geometric segment-segment crossing (datasets like the demo grid carry no shared vertices).
- **Zone** (`madannChowkZone`): junction node + island at the anchor (the OSM way centre) + arms from the road graph (every segment passing through the junction contributes its outward direction(s); directions within ~25° cluster into one arm). Sanity gates: island within 40 m of the junction, ≥3 arms — otherwise null. Disc radius 90 m; island radius 5 m (imagery diameter 8–12 m ±30% — parametric, recorded).
- **Layout** (`madannChowkLayout`, parametric on the zone): two-tier circular island + B/W kerb ring + plain central pole (identity UNVERIFIED — no statue form); Khula Manch low wall along the grass-ring edges within the disc + 30 m (imagery: curved S wall; construction detail UNVERIFIED — plain low wall); two football goalposts on the field's long axis (goals seen in the 2011 photo; positions parametric); 3 idler spots (island edge, field corner, SE shopfront corner).
- **Zebras:** no new geometry — `roads.ts` already draws zebra crossings on every arm of every junction (degree ≥3) plus B/W kerb stripes via the `patchKerbStripes` shader. The verified Street-5 zebra is covered by that system. Honest note: the engine also draws zebras on the Airport Rd arms, where imagery is UNVERIFIED — pre-existing generic behaviour, not MAH-007's doing (recorded in the QC report).
- **No new shader branches** (MAH-006 precedent — zero worker-boundary/serialize risk; the junction ground already carries the road-wear/lanes branches).
- **Snapshot derivation (verified, `tools/mah007-inventory.ts`):** junction node **80.179703, 28.967415**; island at the POI 80.179601/28.967518, **15.1 m** NW of the junction (at the curve apex, matching imagery); 4 arms (§3); Khula Manch **not classified** in the snapshot (clipped remnant ~808 m² < 5,000 m² gate).
- **Demo derivation (verified):** junction at a demo-grid crossing (geometric-crossing path), island 0.6 m from the junction, 4 arms, Khula Manch grass rectangle classified, 7 structures (island + 4 wall segments + 2 goalposts), 3 idler spots.

### 1.4 Boundary ownership vs MAH-001 / MAH-002 / MAH-006

The junction sits at the **NW corner of the MAH-002 grid rectangle** (Airport Rd = grid N edge, Street Number 5 = grid W edge), so MAH-007 overlaps MAH-002's NW corner and extends N/W (Khula Manch, Campus Rd N arm, NW/NE/SW corner frontages).

- **Ownership:** MAH-002 owns the grid interior (lanes/buildings S/E of the junction); **MAH-007 owns the junction itself, the island, the Khula Manch corner, the Campus Rd N arm and the NW/NE/SW corner frontages.**
- **Measured overlap (snapshot, inventory tool):** 44 buildings fall inside the MAH-007 90 m disc; **36 of them also fall inside the MAH-002 lanes rectangle**; **0** fall inside the MAH-001 disc. The overlapping buildings keep their MAH-002 treatment.
- **Yielding by construction:** every MAH-007 system ORs with / appends after the earlier systems — traffic boost OR'd into the existing condition (no double boost; density gained only on the junction's own N/W arms), street-detail bench/bin probabilities already raised in the earlier bands, bike/kerb-stone sampling on chowk-qualified roads skips sample points inside the MAH-001 disc / MAH-002 rectangle (the `skipEarlier` guard, mirroring MAH-002's `skipDisc`), people route tier 0.03125 below MAH-006's 0.0625 with idlers appended last, landscape mature-tree boost appended after MAH-006's in the `!boosted` chain. MAH-001/002/006 geometry and counts are untouched (348/348 tests pass, including the MAH-001/002/006 suites).
- **MAH-006 statue park** (28.9674375, 80.1817179) is ~207 m E of the junction along Airport Rd/Bhanu Path; the 120 m park band and the 90 m chowk disc can touch at the midpoint — the `!boosted` chain gives MAH-006 priority there. Park A has no anchor in the snapshot, so no interaction there at all.

## 2. Junction arms (MAH007-ARM-01 … MAH007-ARM-04, snapshot-derived)

| ID | Arm | Data name | Class | Data width | Imagery width (estimate ±30%) | Connecting street (§6) |
|---|---|---|---|---|---|---|
| MAH007-ARM-01 | West | एअरपोर्ट सडक (Airport Road) | residential | 6.6 m | ~12–15 m paved + shoulders | Airport Rd W toward Mahakali Filling Station |
| MAH007-ARM-02 | South | सडक ५ (Street Number 5) | residential | 6.6 m | ~6–8 m | Street 5 through the bazaar W edge to the SW grid corner, then Campus Rd/Science Campus Road SW to the triangular park (~180 m SW of the SW grid corner) |
| MAH007-ARM-03 | East | *(unnamed in snapshot)* | residential | 6.6 m | ~12–15 m (Airport Rd continuation) | Airport Rd E along the bazaar N edge (Street-4, Galli No:3/Bhanu Path, Street-2, Street-1, Nepal Telecom) |
| MAH007-ARM-04 | North | *(unnamed in snapshot)* | residential | 6.6 m | ~7–9 m | Campus Rd N to NH01 at the KJS Inn/Hotel Laxmi junction (~700 m SE of the NH01 Madan Chowk along NH01) |

The curved Campus Rd segment along Khula Manch's E edge (7-point polyline in the snapshot) merges with the N arm north of the junction; the island sits between the junction node and the curve — at the curve apex, as imagery shows.

## 3. Road / building / tree / POI inventory (snapshot, within 150 m of the POI)

From `tools/mah007-inventory.ts` (snapshot pass, `countsWithin150mOfPoi`):

| Category | Count within 150 m | Notes |
|---|---|---|
| Buildings | 96 | Real footprints/positions from data; heights heuristic (engine limit); no shop identities (snapshot has no retail tags) |
| Roads | 24 segments | The 4 arms + the bazaar-grid lanes meeting Airport Rd E (Street-4, Galli No:3, Street-2) + the curved Campus Rd |
| Trees | 20 (OSM positions) | Mature-tree boost in the disc (landscape.ts); no trees invented |
| POIs | 1 | The Madann Chowk POI itself |
| Areas | 1 | The clipped Khula Manch remnant (~808 m²; full polygon 32,440 m² mostly N of the bbox) |

## 4. Structures (MAH007-ISL/WAL/GOL, demo layout; snapshot builds ISL only)

| ID | Structure | Basis |
|---|---|---|
| MAH007-ISL-01 | Island platform: two-tier circular concrete platform (r 5 m / r 3.6 m) + 12-segment B/W kerb ring + plain central pole | 2011 photo (tiered circular platform) + 2025 imagery (~8–12 m diameter, scale-bar ±30%) + B/W kerbs verified at the junction. Central feature identity UNVERIFIED — plain pole, no statue form |
| MAH007-WAL-01…04 | Khula Manch field wall segments (demo: 4 segments, ~89 m each along the ring edge facing the junction) | Imagery: curved S wall on the field edge; construction detail UNVERIFIED — plain low concrete wall. Builds only where the grass polygon classifies (streamed world + demo) |
| MAH007-GOL-01…02 | Football goalposts on the field's long axis | 2011 photo: football goals on the open ground. Positions parametric. Builds only where the grass polygon classifies |

Mesh: `detail-madann-chowk` (one merged Lambert mesh in `poiDetails.ts`, built only at the classified anchor, at most once; every other `attraction` pin builds nothing).

## 5. People and vehicles in the zone (engine evidence)

- **Traffic** (`traffic.ts`, zone param appended last): paths whose midpoint falls in the 90 m disc get the shared **+0.24 vehicle-load boost** (OR'd with MAH-001/002/003/004/005/006 — no double boost) and **×1.8 pedestrian want** with the everyday-clothing palette. Vehicle types are the engine's existing local mix (motorcycles, scooters, cars, bicycles, buses, tempu) flowing through the actual junction geometry. Test evidence (`tests/madannChowk.test.ts`): junction frontages gain pedestrians with the zone while the bazaar disc stays market-dense; spawn deterministic.
- **People** (`people.ts`): routes touching the disc rank at tier **0.03125** (below every earlier tier) and are exempt from the 320 m park-centre filter; **3 idlers** (island edge, field corner, SE shopfront corner) appended last so the rnd() stream for every existing person is unchanged. Fictional background characters only — no real person's identity is modelled. People keep real proportions, skin tones, varied everyday clothing, natural walking, feet on ground (standing user rule).
- **Street detail** (`streetDetails.ts`): bench probability 0.8 / dustbin 0.65 in the disc (OR'd — earlier bands unchanged); parked-bike rows + kerb stones on chowk-qualified arm roads with the `skipEarlier` guard protecting MAH-001/002 sample points (imagery: motorbikes/bicycles on footpaths, B/W kerb stones at corners).
- **Vegetation** (`landscape.ts`): real OSM trees in the disc get mature scale tapering to the disc edge (appended after MAH-006's boost — earlier areas keep theirs). No trees invented.

## 6. Connecting streets (imagery record)

- **E on Airport Rd** along the bazaar N edge: Street-4, Galli No:3/Bhanu Path, Street-2, Street-1, Nepal Telecom. (MAH-002 territory S of the road; MAH-007's disc covers only the junction end.)
- **W on Airport Rd** toward Mahakali Filling Station.
- **N on Campus Rd** to NH01 at the KJS Inn/Hotel Laxmi junction (~700 m SE of the NH01 Madan Chowk along NH01) — the link between the bazaar junction and the highway; the bus park (MAH-003) is ~600 m N of the bazaar on NH01.
- **S on Street 5** through the bazaar W edge to the SW grid corner, then Campus Rd/Science Campus Road SW to the triangular park (~28.9633, 80.1781; MAH-006 Park B).
- Onward route to Mama Bhanja Chowk: UNVERIFIED (not reconstructed).

## 7. The NH01 "Madan Chowk" — documented separately, NOT built

Recorded here so the two junctions are never conflated. **MAH-007 does not build this junction.**

- **Position:** Google pin 28.9754402, 80.1710071 (Plus Code X5GC+5C), ~1.23 km NW of the bazaar Madann Chowk. Local spoken name UNVERIFIED (no signboard seen; NH01 reviews carry no text; OSM has no Madan Chowk there).
- **Form:** NH01 (Mahendra Rajmarg, NW–SE) × canal-side dirt road at the canal bridge (canal SW–NE). Skewed T/Y on the N bank, immediately NW of the bridge. **No roundabout/island/statue.** Widened dirt/paved apron, timber piles N side.
- **Widths (estimates):** NH01 paved ~11–14 m; canal-side road ~6–8 m dirt/gravel; canal water ~16–20 m; bridge ≈ road width, concrete + railings.
- **Corners (imagery labels — evidence only):** N — tin-roof 1-storey shops (Mohit Fancy Store readable, Ward No.6 Bheemdatta Municipality, Chudamani Shastri Pustakalaya, Bhatt g ko Cafe, Srijana Trade and Supplies, SHAAN International School NE); middle strip N of canal — MP Wine Shop, Jay Jagannath Traders, Kalika Restaurant, Brahmdev Market, Anup Barber Shop at the bridge corner, Pariuda Express; S bank — Shiv Mandir (SE of bridge), Sharada Sanskrit Vidyapeeth, Kanchan Vidya Mandir Samudayik College SW, Little Star Public School SE.
- **Ground (Sep–Nov 2024):** wide asphalt, no zebra/lane markings visible (absence UNVERIFIED), dirt shoulders, walled compound with B/W railing, tall multi-head floodlight pole, leaning poles/wires, auto-rickshaws/motorbikes/cyclists/pedestrians. Vendors UNVERIFIED. No "Madan Chowk" sign seen.
- **Connections:** NW on NH01 toward Bankhet; SE on NH01 over the canal bridge to the Campus Rd junction, City Hall Road, Hospital Link, bazaar E side.
- If a future area covers the NH01 corridor (AREA-007), this junction belongs there — under its verified form, with its name still UNVERIFIED.

## 8. Camera waypoints (demo-derived; real-ground equivalents from §1–2)

| ID | View |
|---|---|
| MAH007-CAM-01 | Junction overview from SE (bazaar side) |
| MAH007-CAM-02 | Island at the curve apex from Airport Rd |
| MAH007-CAM-03 | Khula Manch field from the SE corner |
| MAH007-CAM-04 | Campus Rd north arm looking north |
| MAH007-CAM-05 | Street Number 5 south arm into the bazaar grid |
| MAH007-CAM-06 | Airport Rd east arm along the bazaar north edge |

## 9. Sources, confidence, unresolved uncertainty

**Sources:** Google Maps satellite 17–20z; Google Earth data 1/17/2025; Street View Sep 2024; OSM (way 557839436 + history); Wikimedia/Panoramio 2011 photo "Madan chowk, kanchanpur"; bundled Bhimdatta snapshot (`public/snapshots/bhimdatta.json`, POI + road graph + grass polygon); `tools/mah007-inventory.ts` (snapshot + demo passes through the exact app pipeline).

**Confidence:** junction identity + form HIGH (OSM + snapshot POI + imagery agree); island existence HIGH, diameter MEDIUM (scale-bar ±30%); Khula Manch field identity MEDIUM (mapped grass polygon, no name in data); arm names HIGH where data carries them (एअरपोर्ट सडक, सडक ५), E/N arms unnamed in data (recorded as such, never invented).

**UNVERIFIED — not reconstructed as fact:**
- Island central feature identity (OSM wayside_cross / shrine suggestion only) — modelled as a plain pole; no statue name.
- Island exact diameter/height/material; date the island was rebuilt/shrunk 2011→2025.
- Small statue/plinth at the NW garden edge (Street View N view) — not modelled.
- Zebra/lane-marking absence on the Airport Rd arms (engine draws generic zebras — pre-existing behaviour).
- Drainage at both junctions.
- Exact road widths (±30% estimates; data carries 6.6 m for all arms).
- Per-building floors beyond the 2–4 range; all business identities (evidence only, no sign text in 3D).
- Local spoken name at the NH01 junction; whether the Google pin is misplaced.
- Facebook video locations; Street View W/SW signboards at the bazaar junction (only N/E/SE views checked).
- Khula Manch polygon identity (MEDIUM — best data candidate, no name).
- Onward route to Mama Bhanja Chowk.
