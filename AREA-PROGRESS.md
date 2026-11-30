# Mahendranagar 3D — Section Progress Record

Method (user directive, 2026-11-29): one small geographical section at a time.
Complete it 100% — terrain, soil, roads, drainage, bridges, poles/wires,
gates/walls, vegetation, buildings, small objects, materials, lighting —
inspect it against the 15-point checklist, record progress, then move to the
next adjacent section. Never detail two sections at once. Never destroy a
completed section. Only real Mahendranagar items (imagery/OSM-grounded).

Engine reality: stylized Three.js map, bench budget 40 draw calls / 300k
triangles. Push ground shaders + infrastructure completeness to that ceiling;
record per-section what is done vs data/engine-limited.

## Sections

| ID | Place | Status | Notes |
|----|-------|--------|-------|
| AREA-001 | Bazaar core / Mama Bhanja Chowk | COMPLETE (2026-11-29) | Centre computed from data (galli-name vertices, 80.1798/28.9651, 150 m radius, 287 buildings). Roller shutters, utility boxes, downpipes, steps; denser poles (79) with insulators/telecom spans/transformers (64); road cracks/potholes/tyre tracks; soil gravel/damp/dust shader; framed gates (71) with pillar caps; wall coping; mature trees + bark variation + leaf litter; 178 vendor carts, 393 parked bikes. 206/206 tests, bench 35/205,294. Data-limited: no bridge/waterway in band (nearest 413 m), no marketplace POI in snapshot. MAH-001 deepening COMPLETE 2026-11-30 (building-by-building round): geographic reference + full inventory with asset IDs (291 buildings MAH001-BLD-001…291, 34 roads, 15 junctions, 14 trees; boundary centre 80.180141 E, 28.965177 N, real commercial extent UNVERIFIED — none invented), per-building id-seeded paint/shopfront variation, display windows, threshold strips, shop light fixtures, band people/vehicle boost (pedestrians ≈99 slots, vehicles ≈304; adult proportions/skin tones/clothing verified — "keep them as real human" rule), 6 camera waypoints. QC: all 12 categories pass within engine/data limits; status QUALITY INSPECTION complete, FULLY COMPLETED not claimed (data limits: heuristic heights, no shop identity/POIs in snapshot). 248/248 tests, bench 29/186,636 (demo, unchanged). See MAH-001-GEOGRAPHIC-REFERENCE.md + MAH-001-QC-REPORT.md. MAH-002 not started (user directive). Background builder cron PAUSED 2026-11-30. PUSHED 2026-11-30 to branch feature/eye-friendly-theme as 9566bb0 (with AREA-003/004/005); PR to main pending — user creates via compare link with Pradip as reviewer (connector PR creation 403, App not on org). MAH-002 Planned Market Lanes DONE 2026-11-30 (agent clone, NOT pushed): grid rectangle derived from data (Airport Rd / Eye Hospital Marg / सडक ५ / सडक १ centrelines + 15 m margin; corners NW 80.179404,28.967578 NE 80.182207,28.967578 SE 80.182207,28.963493 SW 80.179404,28.963493) minus the MAH-001 disc; inventory 77 roads (MAH002-RD), 199 buildings (MAH002-BLD, 150 shopfront-signal), 24 junctions, 17 trees; boundary-ownership record (11 roads + 33 buildings cross the disc); deep shopfronts, bazaar-density poles/wires/transformers, kerb stones, bikes, vendor carts (lanes anchors last, 9 m disc margin), gates/walls with coping (own detail-walls-lanes mesh), bazaar-grade road/ground wear shaders, lanes walkers 48→90 (real-human rule kept). Disc-preservation guards: disc-crossing roads keep pre-MAH-002 pole spacing; lanes kerb/bike rows skip disc points; lanes shader masks exclude the disc. 259/259 tests (+11 marketLanes), bench 29 draw calls / ~188.6k tris (demo; before 29/187,836 — run-to-run traffic variance). QC: QUALITY INSPECTION complete, FULLY COMPLETED not claimed (heuristic heights, spine width not in data, Street-1 north half snapshot-absent). See MAH-002-GEOGRAPHIC-REFERENCE.md + MAH-002-QC-REPORT.md. MAH-003 not started. |
| AREA-002 | Central Park + surroundings (120 m band) | COMPLETE (2026-11-29) | Commits 8df9179 + 3eee548 on feature/eye-friendly-theme. |
| AREA-003 | Bus park area | COMPLETE (2026-11-29) | Centre computed from data (bus_station POI, 110 m band, rows aligned to nearest road). Dirt/gravel apron shader (oil stains, tyre polish, gravel, dust) + 70 apron stones; 2 long shelters (24 m), 3 ticket kiosks, 28 parked buses (3 rows + angled); road-wear band (dusty tracks, oil, wet drains); dense poles with insulators/telecom spans/transformers; lodge shopfronts (shutters, steps, utility boxes, downpipes); band walls with coping + capped gates; mature shade trees + bark variation + leaf litter; denser benches/bins, bike rows, kerb stones. 212/212 tests, bench 35/205,294 (budget 40/300k). Data-limited: snapshot bbox stops south of the bus park (28.9676 < 28.9719) so the band is live in the streamed world + demo only; no bridge/waterway in band; hand pumps not observed — none added. Engine-limited: bench timing (buildMs ~2.4–2.6 s vs 1500) over on this VM (pure build 278 ms); geometry budget met. NOT pushed — awaiting user go-ahead + Pradip notification. MAH-003 deepening DONE 2026-11-30 (agent clone, NOT pushed): station rectangle derived from data (bus-station POI anchor + bounding-road centrelines + 10 m margin; imagery ground ≈185×155 m, N=NH01, E=Campus Rd, S=Adarsh road, W=dirt track/open ground; snapshot non-coverage confirmed — live in streamed world + demo only); imagery layout at the anchor station (2 northern shelters 68 m + ticket-counter building 62 m with blue columns/platform, 3rd dark shelter 58 m, waiting benches + blue translucent roof, B/W-kerb concrete apron, blue wall + fence line, 5 southern kiosks, nose-in N–S rows + highway-shoulder spillover + west overflow = 41–47 buses/vans + 12 motorcycles at full size vs imagery ≈45–55, plain liveries, no operator text); deep shopfronts on the Campus Rd shop row; concrete/mud/puddle ground + gravel-drag road shaders (stylised + Realistic); station traffic boost + ×1.8 walkers (real-human rule) + 3 rigged idlers. 268/268 tests (+9 busStation), bench 29/191,526 (before 29/190,716), GLSL clean in all 4 modes. QC: QUALITY INSPECTION complete, FULLY COMPLETED not claimed (snapshot non-coverage, heuristic heights, UNVERIFIED dimensions/bays/one-way). See MAH-003-GEOGRAPHIC-REFERENCE.md + MAH-003-QC-REPORT.md. MAH-004 not started (user directive). |
| AREA-004 | Mahakali Provincial Hospital area | COMPLETE (2026-11-30) | Centre computed from data (hospital POI, fallback hospital building; 130 m band, gate/garden aligned to nearest road). Torana gate (green pillars, 2 shikhara finials, sign beam) + circular garden (lawn disc, ring path, centre bed) at the POI; swept dirt-courtyard shader (dust, damp, fine gravel, edge weeds) + 60 courtyard stones; Hospital Link road-wear band (dust tracks, kerb gravel, wet drains); dense poles with insulators/telecom spans/transformers; pharmacy/clinic shopfronts (shutters, steps, utility boxes, downpipes); band walls with coping + capped gates; mature grove trees + bark variation + leaf litter; denser benches/bins, bike rows, kerb stones. 219/219 tests, bench 35/205,294 (budget 40/300k). Data-limited: hospital (28.9640, 80.1848) sits ~260 m east of the snapshot bbox (80.1821), so the band is live in the streamed world + demo only; no bridge/waterway in band; hand pumps not observed — none added. Engine-limited: bench timing (buildMs ~2.5 s vs 1500) over on this VM (pre-existing, geometry budget met); Hospital Link double-arm median lamps approximated by the standard lamp posts. NOT pushed — awaiting user go-ahead + Pradip notification. |
| AREA-005 | Siddhanath temple area | COMPLETE (2026-11-30) | Centre computed from data (place_of_worship POI named Siddhanath preferred, fallback any place_of_worship POI / temple building; 100 m band, sanctum aligned to nearest road). Yellow sanctum with red trim, 2-tier pagoda shikhara, golden finial, 3-arch mandapa + checkered courtyard (16×12 m, 1 m tiles) at the POI; packed-earth courtyard-surround shader (dust, fine gravel, damp, edge weeds) + 50 courtyard stones; approach road-wear band (dusty tracks, kerb gravel, wet drains); dense poles with insulators/telecom spans/transformers; band walls with coping + capped gates; mature peepal/shade tree boost for real OSM trees + bark variation; denser benches/bins, bike rows, kerb stones. 227/227 tests, bench 29/222,746 (budget 40/300k). Data-limited: temple (29.0028, 80.1624) sits north of the snapshot bbox (north edge 28.9676), so the band is live in the streamed world + demo only; no bridge/waterway in band; hand pumps not observed — none added. Engine-limited: bench timing (buildMs ~2.6 s vs 1500) over on this VM (pre-existing, geometry budget met); mandapa arches approximated with recess boxes. NOT pushed — awaiting user go-ahead + Pradip notification. |
| AREA-006 | Siddhanath Science Campus / maidan | NOT STARTED | Grass maidan, dirt cricket pitch (catalogue). |
| AREA-007 | NH01 highway corridor (north) | NOT STARTED | Petrol pump, EV chargers, milestones, canal crossings. |
| AREA-008 | Mahakali riverfront + bridges (west) | NOT STARTED | Braided sand bed, channels, NH05 bridge, Gaddigoth Pul. |
| AREA-009 | Residential south (walled plots) | NOT STARTED | Walled plots, courtyards, mango trees, hand pumps. |
| AREA-010 | Fields / rural south + fish ponds | NOT STARTED | Paddy bunds, fish ponds, field tracks. |
| AREA-011 | Airstrip area (west) | NOT STARTED | Dirt runway (catalogue). |
| AREA-012 | Remaining outskirts | NOT STARTED | Everything not covered above. |

## Per-section completion checklist (15 points)

1. Terrain and elevation
2. Soil and ground micro-details
3. Roads and pathways
4. Roadside structures
5. Bridges and culverts
6. Rivers and drainage
7. Electricity poles and wires
8. Gates and property boundaries
9. Trees and vegetation
10. Buildings and architecture
11. Small environmental objects
12. Material realism
13. Lighting and shadows
14. Physical positioning and connections
15. Overall geographical continuity

A section is COMPLETE only when every relevant category passes close-up,
ground-level, and aerial inspection. Features that do not belong in a place
are not forced in; data-limited items are recorded, never invented.
