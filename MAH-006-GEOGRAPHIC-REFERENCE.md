# MAH-006 — Mahendranagar Park and Surrounding Urban Blocks: Geographic Reference

**Area:** MAH-006 (Mahendranagar Park and Surrounding Urban Blocks, Mahendranagar)
**Status sequence:** NOT STARTED → GEOGRAPHICALLY MAPPED → BASIC GEOMETRY COMPLETE → OBJECT DETAILING IN PROGRESS → MICRO-DETAILING IN PROGRESS → ANIMATION IN PROGRESS → **QUALITY INSPECTION** (FULLY COMPLETED not claimed — see MAH-006-QC-REPORT.md)
**Geographic verification:** 2026-11-30 (Google Maps satellite 17–20z, Google Earth 1/17/2025 + 2021 historical, Street View Sep 2024, place photos/reviews). Full notes: `~/workspace/goals/vidhyalayaa-3d-map-development/hidden_files/MAH-006-verification-notes.md`.
**Inventory generator:** `tools/mah006-inventory.ts` (`npx tsx tools/mah006-inventory.ts [snapshot.json] > inventory.json`). All IDs below are emitted by that tool.
**Data reality:** the bundled Bhimdatta snapshot carries Park B's ring (one park-kind triangle, 20,904 m², centroid 80.178180/28.963205) together with park.ts's manual features, so the MAH-006 Park B layout is guarded OFF in the snapshot — park.ts builds that park there and is left untouched (§2.3). Park A has no anchor in the snapshot (no name-matched POI, no small park area at its location; snapshot pass: statuePark null) — MAH-006 Park A and the Park B layout are live in the streamed world + demo city only, like MAH-003/004/005. Inventories below are demo-derived through the exact app pipeline; real-world layout facts come from the imagery study.

## 1. Boundary definition

### 1.1 Identification record — TWO central parks (evidence)

The imagery study's key finding: **there are two distinct central parks and no place called "Central Park" exists in Mahendranagar.** They must not be conflated (user directive 2026-11-30: verify the actual extent; invent nothing).

| Park | Pin / position (imagery) | Extent | Code treatment |
|---|---|---|---|
| **Park A — Mahendra Statue Park** | 28.9674375, 80.1817179, X58J+XMG, category Historical landmark | Small rectangle ~35 m E–W × ~25 m N–S (scale-bar estimate; inner platform 22.49 m E–W by Earth ruler), N of Bhanu Path at the bazaar north edge. Corner coordinates UNVERIFIED | Name-classified anchor + rectangle from mapped ring or bounding roads (`statueParkLayout`) |
| **Park B — large triangular park, Campus Rd** | ~28.9633, 80.1781, NO Maps label/polygon | Triangle ~200 m (N edge) × ~300 m (W edge) × ~250 m (SE edge), ~3 ha. Corner coordinates UNVERIFIED | Park-kind area ring (size-gated, most-trees rule) + parametric layout (`triangularParkLayout`), guarded off where park.ts builds |
| "Mahendranagar Park" Maps listing | Pin 28.9496008, 80.1819402 = farmland ~1.98 km S of the city; **pin is WRONG** (no park at the pin). Its 692 photos aggregate multiple locations; the park photos depict Park B (obelisk geotagged 28.963285, 80.1781355) | — | **Not classified** — the name pattern deliberately excludes it; Park B's name-to-ground link is UNVERIFIED (no label/name board readable) |
| Shalgadi Eco Park | 28.9617939, 80.1826416, sal forest E of Shalghadi Rd, ~630 m S of A | Separate park | Out of scope — record only |
| Siddhibinayak Children Park | 28.9664736, 80.1726815, small bare-earth playlot ~890 m W of A | Separate park | Out of scope — record only |
| NR Public Garden + Children Park | Duplicate listings ~28.9684, 80.1811, small roadside garden ~110 m N of A, extent UNVERIFIED | Separate garden | Out of scope — record only |
| Khula Manch | Open ground W of Campus Rd — not a landscaped park | Open ground | Not modelled as a park (MAH-007 territory) |
| Saraswati Devi Temple | 28.9622871, 80.1781007, pagoda ACROSS Campus Rd east of Park B's SE edge — **adjacent, not inside** | Separate | Builds via the existing temple system on its own POI; nothing inside Park B |

### 1.2 Park boundaries (imagery reads)

**Park A:** S = Bhanu Path; N = "Mahendranagar gold street" lane (jewellers row); W = City Hall Road; E = dirt/parking strip + jewellers. Low yellow masonry wall + spear-top metal fence; interior raised ~1 m above Bhanu Path. ONE main double metal gate centred on the S frontage + wide concrete steps (closed Sep 2024); second gate UNVERIFIED. Surroundings commercial on all sides: S across Bhanu Path = bazaar grid shops (2–4 storey); N = jewellers row; W = Governments Parking + Ram Complex; E = parking strip + jewellers.

**Park B:** N = unnamed E–W road (Satlok Ashram → Roshani Chock); W = Campus Rd; SE = Science Campus Road; S tip = Pushpa Lal Chauk junction. Perimeter fence/wall with posts (Campus Rd + Science Campus Road sides); N edge low wall/fence + tree line; construction detail UNVERIFIED. Entrance count UNVERIFIED (zebras at the NE Roshani Chock + NW Satlok Ashram corners suggest entrances — no gate count modelled). Surroundings: W across Campus Rd = houses + institutions (Satlok Ashram, Gurukul, Bright Life); N = houses/shops (Everest Bank NE corner); E/SE across Science Campus Road = houses/shops/schools/cafes; S tip = Pushpa Lal Chauk commercial.

Corner coordinates for both parks are UNVERIFIED — the code derives boundaries from mapped rings/roads, never from invented corners.

### 1.3 How the code derives the zones (no hardcoded coordinates)

`src/scene/mahendraParks.ts`:

- **Anchors** (`mahendraParkAnchors`): Park A = a POI of any kind whose name matches `/mahendra\s+statue|statue\s+park|महेंद्र\s*प्रतिमा/i` — deliberately narrow so the wrong "Mahendranagar Park" farmland pin (and a bare "Mahendra Park") never matches. The preferred candidate carries a small park-kind area (300–2,500 m² gate; real ≈875 m²) containing it or within 80 m. Without a name match Park A is null (nothing invented). Park B = the park-kind area in the verified size range (12,000–50,000 m²; real ~3 ha, snapshot triangle 20,904 m²) with the most data trees inside (density rule, ties keep the largest), excluding Park A's ring. `manualPark` mirrors park.ts's own gate (`manual/star-plaza` present).
- **Park A rectangle** (`mahendraParksZone`): the mapped park area's bounding box when a ring exists; otherwise the bounding roads around the anchor (S/N = nearest E–W roads, W = nearest N–S road west, E = nearest N–S road east or anchor + 20 m — the imagery dirt/parking strip) inset 3 m to the kerb line. S, N and W roads are required in the fallback — missing side → no rectangle (nothing invented). Sanity gates: width 15–70 m, depth 12–60 m, anchor inside. `statueFront` = unit vector toward the nearest road point within 80 m (gate side; fallback south, the Bhanu Path frontage).
- **Park B zone**: the mapped ring is the zone. `triangularLayout` = ring present AND `!manualPark` — the guard that keeps MAH-006 out of park.ts's snapshot park (§2.3).
- **Surroundings band**: 120 m from either park ring (AREA-002 precedent) drives traffic/people density and the surroundings inventories.
- **Demo derivation (verified):** statue rectangle 35 × 25 m (minX 179.4, maxX 214.4, minZ 7.4, maxZ 32.4 projected), front [0, 1] (south, toward the E–W arterial); triangular ring 14,112 m², centre (113.8, 230.1); `triangularLayout` true.

### 1.4 Relationship to MAH-001 / MAH-002 / AREA-002 — boundary ownership

- **Park A vs MAH-002 (market lanes grid):** Park A sits at the MAH-002 grid's north edge (Bhanu Path frontage). The MAH-002 zone is the grid rectangle minus the MAH-001 disc; Park A is north of Bhanu Path, outside the grid interior. Ownership: **MAH-002 owns the grid and its frontages south of Bhanu Path; MAH-006 owns the park rectangle and its wall/gate.** Where the two bands meet, MAH-006 yields: no MAH-006 shader branches were added (Park A frontages already carry the MAH-002 lanes ground/road treatment), and MAH-006 adds no buildings.ts/powerDetails.ts/groundDetails.ts changes in the grid. In the bundled snapshot Park A has no anchor at all, so MAH-002's geometry counts are provably unchanged there (all 333 tests pass, incl. the MAH-002 suite).
- **Park B vs MAH-001 (bazaar disc):** the snapshot ring's nearest point to the bazaar centre (80.180141, 28.965177) is **182 m** — 32 m outside MAH-001's 150 m disc. The 120 m surroundings bands overlap the disc edge slightly; traffic boosts are OR'd once (no double boost). No MAH-001 geometry is touched.
- **Park B vs AREA-002 (Central Park + surroundings, complete):** AREA-002's band is computed from `centralParkRing()` — which is Park B's ring in the snapshot. Ownership: **AREA-002 owns the snapshot park's surroundings detailing; MAH-006's street-detail/tree-boost systems skip the triangular ring whenever `centralParkRing()` is present** (the `!parkRing` / `!centralRing` guards), so AREA-002's counts and RNG draws are unchanged. In streamed datasets (no manual features) the MAH-006 layout builds Park B and the MAH-006 band systems take over the same role.
- **park.ts (the conflated model):** untouched — see §2.3. MAH-006 prefers coexistence/guards over removal everywhere.

## 2. Layout record (imagery, 2026-11-30)

### 2.1 Park A — Mahendra Statue Park

- Single axial concrete path from the south gate to a raised rectangular platform (railings, side stairs, light-blue paint Mar 2025; inner platform 22.49 m E–W by Earth ruler). **NO star plaza. NO pool.**
- Central cylindrical tapered pillar (~3–4 m) on the platform: Sep 2024–Mar 2025 EMPTY (Nepal flag only); **Feb 2026 photo: golden bust of King Mahendra reinstalled** (crown, sceptre, garlands). It is a bust on a pillar — NOT a standing statue, NOT an obelisk. Plaque text UNVERIFIED; bust still in place post-Feb-2026 UNVERIFIED (imagery predates the reinstallation).
- Vegetation modest: patchy grass, shrubs, red flowering bushes, palms at the SW/SE corners, small trees ("mature edge trees" overstated in earlier notes).
- White globe lamp on a fence post + floodlight pole. Notice board on the S fence: legible "सूचना पाटी" + "संरक्षण एवं संवर्द्धन" only (record only — board modelled plain, no lettering). Feb 2026 banner: "म मरे पनि मेरो देश बाँचीरहोस्!" (attributed Shri 5 Mahendra) — record only, not modelled.
- Temple NOT SEEN. Shelters NOT SEEN. Benches NOT SEEN (UNVERIFIED — none modelled).

### 2.2 Park B — triangular park

- E–W conifer/palm avenue; rectangular + triangular lawn compartments; straight + diagonal paths; **pentagonal pavilion** (light roof, S-centre) with radial paths. **NOT a star plaza.**
- Small circular basin ~5 m diameter N-centre (white rim, dark centre — **water/function UNVERIFIED**, modelled dry) with a **tall obelisk immediately south of it** (tapered square pillar, weathered white, on a plinth). **NO swimming pool anywhere.**
- **Memorial bust**: painted male bust (moustache, garland) on a red pedestal/platform + railing + plaque. **Identity UNVERIFIED — modelled with a blank plaque, never labelled.** NO King Mahendra statue here.
- Play equipment SEEN in photos: car carousel, swings (red frame), slide/climbing frame, football goalpost; ≥1 brown bench. Lamps UNVERIFIED (none modelled). Signboards UNVERIFIED (none modelled).
- Vegetation: extensive lawns (patchy/dry Jan 2025), dense conifer avenue + fan palms, perimeter tree lines, ~30+ mature crowns (exact count UNVERIFIED — real OSM trees only, no invented trees). Small rectangular building at the NW corner — **function UNVERIFIED, not modelled**.

### 2.3 MODEL DISCREPANCY — park.ts "Central Park" (recorded, unresolved by design)

The project's existing `park.ts` builds a "Central Park" — **pool + star plaza + obelisk + memorial + temple in one park** — at Park B's location (gated on the snapshot's manual features: `manual/park-pool`, `manual/star-plaza`, `manual/monument`, `manual/memorial`, `manual/gate-building`). Against the imagery record it matches **neither** real park:

- Park A has none of the five features (no pool, no star, no obelisk, no memorial, no temple).
- Park B has an obelisk, a memorial bust and a small circular basin (water UNVERIFIED) — but the model enlarges the basin into a pool, replaces the pavilion + radial paths with a star plaza, and adds a temple that is not inside the park (Saraswati Devi Temple is across Campus Rd).
- The model also carries Park A's name association ("Central Park" / statue-park identity) at Park B's location.

**MAH-006 handling (per parent instruction):** `park.ts` is NOT deleted or silently rewritten — it is a project ground-truth record and the user has not yet decided its fate. Instead MAH-006 builds Park A and Park B correctly in their real places as new zone-gated layouts, with a hard guard (`triangularLayout` false wherever park.ts's manual features exist) so the two never stack in the same place. In the bundled snapshot the visible park remains park.ts's conflated model; in streamed datasets (live OSM, no manual features) the MAH-006 Park B layout builds instead. **The discrepancy stands recorded here and in the QC report for the user to decide** (options: keep park.ts as-is in the snapshot; retire it in favour of the MAH-006 layouts everywhere; or keep both with the current guard). MAH-006 makes no claim that park.ts's features exist on the ground.

### 2.4 How the code builds it

- `statueParkLayout(zone, seed)` — parametric on the derived rectangle with the gate on the frontage side: raised interior slab (~1 m), perimeter wall (yellow masonry + spear-top fence) with a 4 m gate gap, double metal gate + wide concrete steps, axial concrete path (gate → platform), raised platform (length min(22.5 m, frontage − 6 m), railings, side stairs, light-blue paint band), cylindrical tapered pillar, golden bust (own polished-metal mesh), palms at the two front corners, seeded shrubs along the side edges (~35% red-flowering), white globe lamp near the gate, floodlight pole by the platform, plain notice board on the front fence, 3 idler spots. NO pool/star/obelisk/memorial/temple.
- `triangularParkLayout(ring, seed)` — parametric on the mapped ring (min-area-rect axis): perimeter fence along each ring edge (inset 0.5 m, **no gate gaps** — entrances UNVERIFIED), avenue path along the axis, pentagonal pavilion S-centre + 3 radial paths, basin N-centre (dry) with the obelisk 7.5 m south of it, memorial bust SE of the obelisk (blank plaque), play cluster (carousel, swings, slide, goalpost), 4 benches along the avenue, 6 idler spots. All feature positions are clamped inside the ring; placements are parametric estimates from the ring geometry (imagery confirms features + rough arrangement, not surveyed positions — recorded as such).
- Meshes (poiDetails.ts): `detail-statue-park` (merged Lambert), `detail-statue-bust` (merged Standard, metalness 0.35), `detail-triangular-park` (merged Lambert). Geometry lists are normalised to non-indexed before merging (icosahedron shrubs vs indexed boxes).
- Zone-gated systems (all inert without the zone): street-detail bench/bin density in the 120 m band with park-side benches facing the park (`streetDetails.ts`; triangular ring counted only when AREA-002's `centralParkRing` is absent); surroundings mature-tree boost + scatter exclusion so hand-built lawns get no random trees (`landscape.ts`; trees inside park rings already get mature scale via `allParkRings`); traffic +0.24 boost, ×1.8 walkers, everyday-clothing palette (`traffic.ts`); rigged-cast route tier 0.0625 + 6-person idle cast appended last (`people.ts`; inert in the snapshot by construction — the rigged manager is snapshot-only and Park A has no snapshot anchor). **No new shader branches** (park interiors already key the park-lawn/plaza/footpath branches by colour/class; Park A frontages already carry the MAH-002 lanes branch). **No buildings.ts / powerDetails.ts / groundDetails.ts changes** (Park A surroundings are MAH-002's; Park B surroundings are AREA-002's completed band). Hand pumps untouched. Controls code untouched. `municipal.ts`, `busStation.ts`, `hospital.ts`, `districtAdmin.ts` untouched.

## 3. Road inventory (demo-derived, MAH006-RD-001 … MAH006-RD-015)

15 demo roads intersect the parks or their 120 m band (5 m sampled lengths; 2 primary + 1 motorway + 12 residential grid roads). Real-world counterparts: Park A — Bhanu Path (S), gold-street lane (N), City Hall Road (W); Park B — Campus Rd (W), Science Campus Road (SE), unnamed E–W road (N), Pushpa Lal Chauk (S tip).

## 4. Building inventory (demo-derived, MAH006-BLD-001 … MAH006-BLD-265)

265 demo buildings have centroids in the parks or the 120 m band; 33 fall inside the park polygons (a demo-grid artefact — the demo generator fills buildings on a grid regardless of areas; the streamed world carries real footprints, heights heuristic unless tagged). In the snapshot, Park A's 120 m surroundings hold 21 roads, 63 buildings and 10 trees with no park anchor — the surrounding urban blocks exist in the data; only the park itself is unmapped there.

## 5. Park structures (MAH006-PRK-001 … MAH006-PRK-047, demo layout)

47 structures. Statue park (28): raised slab, 5 wall segments, gate, gate steps, axial path, platform, pillar, bust, 2 palms, 11 shrubs (8 green + 3 red-flowering), globe lamp, floodlight, notice board. Triangular park (19): 3 fence segments, avenue path, 3 radial paths, pentagonal pavilion, obelisk, basin (dry), memorial bust (blank plaque), carousel, swings, slide, goalpost, 4 benches.

## 6. Junctions, trees, POIs (demo-derived)

0 junctions (demo grid vertices share no endpoints — same artefact as MAH-004/005 demo passes; streamed OSM ways share vertices), 182 trees in the band (1 inside a park polygon — demo river-bank trees; the streamed world carries the real park trees), 8 POIs (the 2 park anchors + fuel, EV, school, 2 townhall, government demo POIs inside the band).

## 7. Adjacent parks (labels only, real area)

Shalgadi Eco Park (28.9617939, 80.1826416), Siddhibinayak Children Park (28.9664736, 80.1726815), NR Public Garden + Children Park (~28.9684, 80.1811, extent UNVERIFIED), Khula Manch (open ground, not a landscaped park) — separate places, out of MAH-006 scope, nothing modelled for them. The "Mahendranagar Park" listing's pin is wrong (farmland); its photos depict Park B.

## 8. Neighbouring-area continuity

- **Park A ↔ MAH-002 grid:** Bhanu Path is the shared edge; MAH-006 owns the park rectangle north of it, MAH-002 owns the grid south. No MAH-006 system modifies grid geometry; the snapshot has no Park A anchor, so MAH-002 counts are unchanged there.
- **Park B ↔ MAH-001 disc:** ring nearest point 182 m from the bazaar centre (disc radius 150 m) — no geometric overlap; band overlap is simulation-only and OR'd once.
- **Park B ↔ AREA-002:** AREA-002's surroundings band is the same ring in the snapshot; MAH-006 band systems defer to it there (guards), and take over the role in streamed datasets where the MAH-006 layout builds.
- **Park B ↔ MAH-003/004:** pin-to-pin A→Bus Park ~565 m NW; B→Bus Park ~1.05 km NNW; B→Municipality ~468 m ENE; A→Municipality ~307 m SSE; A→B ~580 m SW; B→bazaar centre ~287 m NE. No zone overlaps.
- **Temple across Campus Rd:** Saraswati Devi Temple (28.9622871, 80.1781007) stays with the existing temple system on its own POI — MAH-006 builds nothing for it and nothing temple-like inside Park B.

## 9. Camera waypoints (demo-derived; real-ground equivalents from §1–2)

| ID | Kind | Note |
|---|---|---|
| MAH006-CAM-01 | aerial 60 m | Statue park aerial: yellow wall + spear fence, axial path from the south gate to the raised platform and pillar |
| MAH006-CAM-02 | ground 1.7 m | On the frontage street outside the main gate, looking in up the steps along the axial path to the platform, pillar and golden bust |
| MAH006-CAM-03 | ground 1.7 m | Before the platform: railings, side stairs, light-blue paint band, tapered pillar and bust |
| MAH006-CAM-04 | aerial 200 m | Triangular park aerial: fenced triangle, avenue, lawn compartments, pentagonal pavilion, basin + obelisk north-centre, play cluster east |
| MAH006-CAM-05 | ground 1.7 m | At the pentagonal pavilion looking north across the avenue to the basin and obelisk |
| MAH006-CAM-06 | ground 1.7 m | Memorial bust on its red pedestal (identity UNVERIFIED — no label); play equipment beyond |

## 10. People and vehicles in the zone (engine evidence)

Demo band: 4,305 m walkable length → ≈256 expected walkers at peak (traffic.ts formulas: band boost +0.24 cap 1.5, pedestrian want ×1.8, everyday-clothing palette — real-human rule: adult proportions, skin tones, varied everyday clothing, feet on ground); 4,519 m drivable length → ≈1,094 expected moving vehicles at peak (moto ≈686, tempu ≈221, car ≈92, bicycle ≈60, truck ≈24, bus ≈12; global caps scale these down in large cities). Rigged cast: route tier 0.0625 through the statue rectangle + 6 park idlers appended last (inert in the bundled snapshot by construction; live wherever the rigged manager and the anchors coexist). People are fictional background characters only — no invented identities; the memorial bust carries no label.

## 11. Sources, confidence, unresolved uncertainty

- **Sources:** Google Maps satellite 17–20z + place photos/reviews; Google Earth 1/17/2025 + 2021 historical (ruler for the 22.49 m platform); Street View Sep 2024; OSM/Overture data in the bundled snapshot (Park B ring) and streamed tiles; GOOGLE-EARTH-CATALOGUE-2026-11-29.md.
- **Confidence:** park identities, separation, and feature presence — HIGH (multiple imagery sources). Sizes — MEDIUM (scale-bar estimates ±; platform ruler-measured). Feature positions inside Park B — LOW-MEDIUM (parametric from ring geometry; arrangement imagery-confirmed, positions not surveyed).
- **UNVERIFIED (unmodelled or labelled):** Park B's local name; Park B gate count/locations (fence modelled continuous); Park B basin water/function (modelled dry); Park B memorial bust identity (blank plaque); Park B NW-corner building function (not modelled); Park B lamps/signboards (not modelled); Park A second gate; Park A benches; Park A plaque text; exact corners/surveyed sizes for both parks; satellite capture date; Park A bust still in place post-Feb-2026; "Mahendranagar Park" name-to-ground link for Park B.
- **Model discrepancy:** park.ts "Central Park" matches neither park (§2.3) — kept untouched by design, guarded against stacking; user decision pending.
