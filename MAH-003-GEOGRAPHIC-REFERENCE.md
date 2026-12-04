# MAH-003 — Mahendranagar Bus Station and Transport Area: Geographic Reference

Area 3 of the Mahendranagar reconstruction. This document records the
verified geography of the Mahendranagar bus park, how the code derives
the MAH-003 zone from data (no hardcoded coordinates), the station
layout record, and the asset inventories with MAH003 IDs.

**Coverage honesty up front:** the real bus park (28.9719, 80.1790)
lies **outside the bundled Bhimdatta snapshot** (bbox north edge
28.9676). `tools/mah003-inventory.ts` confirms: over the snapshot,
`busParkCentre` returns null, there are 0 bus-station POIs, and no
station zone can be derived. MAH-003 is therefore live in the
**streamed world + demo city only**. The inventories in §3–§7 are
generated from the demo city through the exact app pipeline (the
streamed world feeds the same shapes); the real-ground layout facts
come from the 2026-11-30 imagery study (Google Maps satellite 17–19z,
Google Earth 17 Jan 2025, Street View Sep 2024, place photos
2021–2024). Demo-derived counts scale with the derived zone and are
labelled as such wherever they appear.

## 1. Boundary definition

### 1.1 Imagery corners (Google Maps reads, ±15–25 m)

The station has **not moved**; there is a single bus park:
महेन्द्रनगर बस पार्क, pin **28.9719049, 80.1789624** (northern shelters
at the highway edge); parking-area pin 28.9717937, 80.1790924. It sits
~600 m north of the bazaar grid (MAH-001/002) on Mahendra Rajmarg NH01.

| Corner | Lat, Lon (imagery read) | Bounded by |
|---|---|---|
| NE | ≈28.972263, 80.179929 | NH01 × Campus Rd junction |
| SE | ≈28.971080, 80.179918 | Campus Rd × Adarsh road |
| NW (highway edge) | ≈28.972669, 80.178127 | NH01 frontage, west end |
| West edge | ≈80.1780 (longitude) | Open dirt ground + N–S dirt track |

- **North:** Mahendra Rajmarg NH01 (diagonal NW–SE).
- **East:** Campus Rd (N–S divided road).
- **South:** Adarsh road (E–W).
- **West:** open dirt ground + N–S dirt track (no formal boundary road).

Ground ≈155 m N–S × ≈185 m E–W including the western overflow dirt;
the developed core is the eastern ~120 m.

### 1.2 How the code derives the zone (no hardcoded coordinates)

`src/scene/busStation.ts` → `busStationZone(data, proj, centre)`:

1. The anchor is the bus-station POI centre from `busParkCentre`
   (`src/scene/busPark.ts`, AREA-003): the `bus_station`/`station` POI
   with the most buildings inside the 110 m band; the POI point stays
   the centre. Null when the dataset has no such POI.
2. For every road segment within 280 m of the POI, the closest point
   on the segment to the POI is computed (long two-point roads and
   diagonal highways register correctly). E–W-ish segments (|dx| ≥
   |dz|) are north/south candidates; N–S-ish segments are east/west
   candidates.
3. **North** = closest major (motorway/primary/secondary/tertiary)
   E–W centreline north of the POI (the highway). **South** = closest
   E–W non-path centreline south (Adarsh road). **East** = closest
   N–S non-path centreline east (Campus Rd). **West** = closest N–S
   centreline west including path/service (the dirt track); when none
   exists, the west edge falls back to open ground mirrored from the
   east offset, capped at 100 m.
4. The rectangle is the four centrelines + 10 m margin. Sanity gates:
   width 55–340 m, depth 40–300 m, POI inside, rectangle centre
   within 140 m of the POI. Any failure → null, and the AREA-003 disc
   behaviour stands alone.

Demo-city derivation (inventory tool): centre (32.8, 28.0) local;
zone minX −11.0, maxX 66.9, minZ −10.0, maxZ 63.2 → 77.9 × 73.2 m
(the demo grid is smaller than the real ground; the layout is
parametric on the rectangle).

### 1.3 Relationship to MAH-001 / MAH-002

No shared boundary. The station is ~600 m north of the bazaar grid;
continuity is via **Campus Rd**, which runs due south from the
station's east edge to the MAH-001/002 grid. The AREA-003 110 m disc
(`busPark.ts`) is unchanged and still drives the original apron
shader bands; the MAH-003 rectangle gates only the new features. The
two overlap around the POI by design (disc = AREA-003 treatment,
rectangle = MAH-003 deep layout) — neither modifies MAH-001
(`bazaar.ts`) or MAH-002 (`marketLanes.ts`) behaviour.

## 2. Station layout record (imagery, Jan 2025 unless noted)

- **Northern shelters (×2):** two long parallel E–W roofed shelters in
  the northern third — light-grey corrugated roofs, open sides, steel
  columns; each ≈60–70 m × ≈10–12 m (exact dimensions UNVERIFIED).
- **Ticket-counter building:** the southern of the northern pair is a
  long single-storey open-front building — ticket windows on a raised
  platform, **blue** steel columns. (Ticket-counter count beyond this
  building UNVERIFIED.)
- **Third shelter:** a long E–W shelter with a darker roof, mid-south.
- **Eastern building + shop row:** one large N–S rectangular
  metal-roof building (≈50 m × ≈15 m approx.) west of Campus Rd; its
  Campus Rd frontage is a continuous single-storey shop row.
- **Waiting area:** benches under a **blue translucent roof** on blue
  columns beside the northern bays.
- **Southern edge:** small sheds/kiosks along Adarsh road.
- **Wall + fence:** a low weathered **blue** concrete wall +
  chain-link fence separates the southern parking from the interior.
- **Parking/circulation:** buses nose-in in N–S rows under/beside the
  northern shelters + open N–S rows centre/south; E–W aisles; turning
  on open aprons. NO painted bay numbers visible (bay numbering
  UNVERIFIED). One-way circulation UNVERIFIED.
- **Entrances/exits** (visible gaps; formal gates UNVERIFIED): north
  wide frontage to the highway (buses also park on the highway
  shoulder — significant spillover), NE apron to the NH01/Campus Rd
  junction, east gaps to Campus Rd north+south of the shop row, south
  multiple gaps to Adarsh road, west dirt track N–S.
- **Surfaces:** concrete apron with **black-and-white striped kerbs**
  around the northern shelters/ticket building + eastern building;
  centre/south/west compacted dirt/gravel (light brown, rough), mud +
  standing puddles in monsoon (poor drainage; no formal drains
  visible; below-surface drainage UNVERIFIED); western overflow rough
  dirt, largely empty Jan 2025 ("MNR NEW BUS PARK" video shows buses
  there at other times — formal status UNVERIFIED). No asphalt inside
  the boundary; surrounding roads asphalt.

### 2.1 How the code builds it

`busStationLayout(centre, yaw, zone, seed)` in `src/scene/busStation.ts`
(pure, deterministic; local frame u along the highway via
`busParkYaw`, v south). All positions parametric on the rectangle:

| Element | Code placement (local v from POI) | Imagery basis |
|---|---|---|
| Shelter (light) | v = −4, len min(68, 0.72·W) | Northern pair, light-grey roof |
| Ticket building | u +4%·W, v = +10, len min(62, 0.66·W) | Southern of pair, blue columns |
| Waiting benches | u −26%·W, v = +3 | Blue translucent roof, blue columns |
| Shelter (dark) | v ≈ +34, len min(58, 0.62·W) | Third shelter, darker roof |
| Concrete apron | v = +5, w = W−6, d = min(34, 0.5·D), B/W kerb blocks | Northern developed strip |
| Wall + fence | v ≈ +54, 3 segments with gaps (only when ground is deep enough) | Blue wall + chain-link |
| Kiosks ×5 | v = south edge −5, facing north | Southern-edge sheds |
| Shoulder buses | v = north edge +3, parallel, cap 6 | Highway-shoulder spillover |
| Nose-in rows | v = +20 / +46 / +64 / +78, caps 14/12/10/8, occupancy 0.7–0.88 | N–S nose-in rows |
| West overflow | u = west edge +7, v ∈ {22,36,50,64} | Western dirt overflow |
| Motorcycles | east edge −3.5, from v = +6, cap 12 | Campus Rd shop row |

Parked fleet at real-ground proportions (205 × 175 m rectangle incl.
margin): **41–47 buses/vans** across seeds (coaches ~28–30, minibuses
8–13, vans 2–4) + 12 motorcycles — against the imagery count of
≈45–55 buses/vans inside (Jan 2025: north/centre ≈25–30 full-size
coaches, south ≈15–20 coaches/minibuses/vans, west edge ≈8–10).
Liveries are plain weighted colours (white 40%, red/blue 15% each,
green 12%, beige 10%, orange 8%) — **no operators, routes or
registrations invented** (no readable text exists in this engine).

## 3. Road inventory (demo-derived, MAH003-RD-001 … MAH003-RD-005)

Roads intersecting the derived demo zone (5 m-sampled in-zone length).
The real station's bounding roads are NH01 (north), Campus Rd (east),
Adarsh road (south) and the west dirt track — §1.1.

| ID | Source id | Name | Class | Width | In-zone | Total |
|---|---|---|---|---|---|---|
| MAH003-RD-001 | demo/road/0 | Truong Chinh Street | primary | 20.8 m | 80.2 m | 656.3 m |
| MAH003-RD-002 | demo/road/1 | Lang Street | primary | 20.8 m | 30.0 m | 846.2 m |
| MAH003-RD-003 | demo/road/2 | — | motorway | 14.2 m | 79.6 m | 308.4 m |
| MAH003-RD-004 | demo/road/8 | — | residential | 7.6 m | 74.9 m | 663.7 m |
| MAH003-RD-005 | demo/road/17 | — | residential | 7.6 m | 80.2 m | 656.3 m |

## 4. Building inventory (demo-derived)

**0 buildings** have their centroid inside the demo zone (the demo
bus POI sits on open ground). In the streamed world the eastern
shop-row building and southern sheds arrive as OSM/Overture
footprints; tube-archetype buildings inside the rectangle with a
front edge ≤10 m from a road receive the deep shopfront treatment
(shutters, display windows, signboards — `src/scene/buildings.ts`).
No buildings are invented by MAH-003.

## 5. Transport structures (MAH003-TRN-001 … MAH003-TRN-010, demo layout)

| ID | Kind | Length/width | Lon, Lat (demo) |
|---|---|---|---|
| MAH003-TRN-001 | shelter-light | 56.1 m | 106.653337, 10.752747 |
| MAH003-TRN-002 | ticket-building | 51.4 m | 106.653209, 10.752719 |
| MAH003-TRN-003 | shelter-dark | 48.3 m | 106.653033, 10.752747 |
| MAH003-TRN-004 | waiting-benches | — | 106.653273, 10.752930 |
| MAH003-TRN-005 | concrete-apron | 71.9 m wide | 106.653254, 10.752747 |
| MAH003-TRN-006…010 | kiosk ×5 | — | along the south edge |

At real-ground proportions the lengths reach their imagery caps:
shelter 68 m, ticket building 62 m, dark shelter 58 m, apron
199 × 34 m, plus 3 wall/fence segments (the demo ground is too
shallow for the wall line — correctly absent there).

## 6. Parked vehicle inventory (demo layout, MAH003-VEH-001 … MAH003-VEH-038)

38 parked vehicles in the demo layout: 21 coaches, 6 minibuses,
11 motorcycles. Colours: white ×13, blue ×4, red ×3, green ×3,
orange ×2, beige ×2 (white predominates, per imagery). Full-size
ground: 41–47 buses/vans + 12 motorcycles (§2.1). Vehicles are
permanent scene assets (`detail-parked-buses`,
`detail-station-motorcycles`), capped (MAX_BUSES 168 across all
stations, MAX_STATION_MOTOS 24).

## 7. Junctions, trees, POIs (demo-derived)

- **Junctions:** 0 shared-vertex junctions inside the demo zone
  (demo arterials cross without shared vertices in the data model).
  Real station: NH01×Campus Rd (NE), Campus Rd×Adarsh road (SE).
- **Trees:** 24 (MAH003-TR-001…024) — real OSM/demo positions only;
  no trees invented. Mature-scale boost inside the AREA-003 disc is
  unchanged.
- **POIs:** 1 — MAH003-POI-001 `demo/bus/0` "Demo Bus Park"
  (bus_station) at 106.653300, 10.752747. Real station POI:
  महेन्द्रनगर बस पार्क at 28.9719049, 80.1789624.

## 8. Adjacent businesses (Maps labels only, real station)

- Across NH01 (north): hotels Saugat, Apex, Laxmi, KJS Inn, Heritage,
  Divya.
- Campus Rd (east): City Top Mobile Center, SAGUN bhojanalaya, New
  Pokhara Hotel; Mahakali Polytechnic Institute SE on Campus Rd.
- Adarsh road (south): Pfc cafe, Kedar Print.
- No fuel/EV/taxi stand inside the boundary (nearest fuel: Seti
  Mahakali Oil Store ~330 m east on NH01; EV chargers on NH01 NE +
  Campus Rd ~300 m SE). Formal taxi/tempo stand UNVERIFIED.

## 9. Neighbouring-area continuity

Campus Rd runs due south ~700 m from the station's east edge to the
MAH-001/002 bazaar grid — the only connection; there is no shared
boundary to record. Adarsh road joins Campus Rd at the SE corner;
NH01 fronts the north. Moving traffic (buses, tempos, motos) uses
these surrounding roads via the existing traffic system with the
station load boost (+0.24, cap 1.5); the station interior has no
mapped drivable paths, so no entry/exit manoeuvring is simulated
(recorded as an engine limit in the QC report).

## 10. Camera waypoints (demo-derived; real-ground equivalents in §1.1)

| ID | Kind | Lon, Lat | Height | Note |
|---|---|---|---|---|
| MAH003-CAM-01 | aerial | 106.653255, 10.752760 | 200 m | Station centre, full ground |
| MAH003-CAM-02 | aerial | 106.653174, 10.752819 | 80 m | NW corner oblique looking SE |
| MAH003-CAM-03 | aerial | 106.653337, 10.752700 | 80 m | SE corner oblique looking NW |
| MAH003-CAM-04 | ground | 106.653300, 10.752747 | 1.7 m | At the POI (shelters/ticket frontage) |
| MAH003-CAM-05 | ground | 106.653273, 10.752930 | 1.7 m | Waiting benches, across the bays |

## 11. People and vehicles in the zone (engine evidence)

From the inventory tool (app formulas, peak hours, demo zone):
walkable length in zone 265.2 m → **≈21 expected walkers**;
drivable length 344.8 m → ≈180 expected moving vehicles at peak
(moto 117.8, tempu 22.8, car 24.3, truck 6.4, bicycle 4.7, bus 4.4)
before global caps scale them down. Station paths get the +0.24 load
boost and ×1.8 pedestrian want with the everyday-clothing palette;
walkers keep adult proportions (height scale 0.92–1.08), two skin
tones, natural 1.1–1.6 m/s walking. Three rigged idlers stand at the
station (under the northern shelter, at the ticket counter, by the
waiting benches) via `PeopleManager`, appended after all existing
cast so no existing person's placement changes.

## 12. Sources, confidence, unresolved uncertainty

**Sources:** Google Maps satellite 17–19z; Google Earth imagery dated
17 Jan 2025; Street View Sep 2024; place photos 2021–2024 (imagery
study 2026-11-30). Demo inventories: `tools/mah003-inventory.ts`
over `generateDemoCity` through the app pipeline. Code:
`src/scene/busStation.ts`, `busPark.ts`, `poiDetails.ts`,
`traffic.ts`, `people.ts`, `buildings.ts`, `streetDetails.ts`,
`powerDetails.ts`, `groundDetails.ts`, `roads.ts`,
`visualPatches.ts`, `landscape.ts`, `realistic.ts`, `serialize.ts`,
`buildCity.ts`, `CityScene.ts`.

**Confidence:** station existence/position/bounding roads — high
(multiple imagery dates agree; station has not moved). Layout
elements (2+1 shelters, ticket building, shop row, blue waiting
roof, blue wall/fence, B/W kerbs, nose-in rows, shoulder spillover)
— high (visible in satellite + photos). Vehicle counts — medium
(single-date satellite count, varies by time of day).

**UNVERIFIED (recorded, not invented):** exact shelter/building
dimensions; bay numbering; one-way circulation; gate positions /
entry-exit assignment; ticket-counter count beyond the northern
building; western overflow formal status / "new bus park"
redevelopment; formal taxi/tempo stand, truck park; drainage below
surface; changes after Jan 2025.
