# MAH-002 — Planned Market Lanes: Geographic Reference

**Area:** MAH-002, the planned market-lane grid of central Mahendranagar
(Bhimdatta), Kanchanpur, Nepal — the regular 5-lane shopfront grid that
surrounds the MAH-001 bazaar disc.
**Generated:** 2026-11-30, from `public/snapshots/bhimdatta.json` via
`tools/mah002-inventory.ts` (re-runnable:
`npx tsx tools/mah002-inventory.ts > inventory.json`).
**Imagery verification:** Google Maps satellite 17–19z, Google Earth
(1/17/2025), Street View (Sep 2024), studied 2026-11-30.
**Rule:** only what exists in imagery / real data is recorded. Anything
the data cannot establish is listed under UNVERIFIED, never invented.

---

## 1. Boundary definition

### 1.1 Imagery corners (Google Maps right-click reads, ~±20 m)

| Corner | Lat, Lon | Junction |
|---|---|---|
| NW | 28.967298, 80.179662 | Street Number 5 × Airport Rd |
| NE | 28.967124, 80.182258 | Street-1 × Airport Rd |
| SE | 28.963792, 80.182027 | Street-1 / Shalghadi Rd × southern road |
| SW | 28.963731, 80.179941 | Street Number 5 × southern road |

Grid size ≈ 390 m N–S × 235 m E–W; 5 N–S lanes × 5 block rows; blocks
≈ 55–60 m wide, ≈ 75–80 m deep. The regular fabric ends abruptly at all
four bounds.

- **North bound:** Airport Rd (widest road in the area).
- **South bound:** unnamed southern road (ROSHANI CHOCK at the west end,
  BLLEN CHOCK at the east end — chowk names from imagery labels).
- **East bound:** Street-1 (continues south as Shalghadi Rd).
- **West bound:** Street Number 5.

### 1.2 How the code derives the zone (no hardcoded coordinates)

`src/scene/marketLanes.ts` derives an axis-aligned rectangle from the
dataset itself, anchored on the MAH-001 bazaar centre:

- **North** = median z of एअरपोर्ट सडक (Airport Rd) vertices within
  500 m of the bazaar centre → z = −381.6 (projected metres).
- **South** = median z of आँखा अस्पताल मार्ग (Eye Hospital Marg)
  vertices within 500 m → z = +41.2.
- **West** = median x of सडक ५ (Street Number 5) vertices between those
  bounds (±30 m slack) → x = 151.9.
- **East** = median x of सडक १ (Street-1) vertices between those bounds
  → x = 395.1.
- **Margin:** +15 m on every side (half a block depth, so the boundary
  roads' frontages sit inside the zone).

Sanity gates (any failure → no zone, zero behaviour change): lanes 1
and 5 present, ≥3 numbered lanes, ≥8 lane vertices, rectangle width
150–420 m, depth 250–620 m, bazaar centre inside the rectangle,
rectangle centre within 250 m of the bazaar centre.

**Derived rectangle (projected metres, x east / z south):**
minX 136.86, maxX 410.06, minZ −396.61, maxZ 56.23
(273 × 453 m including margin; centrelines span 243 × 423 m).

**Derived rectangle corners (WGS84):**

| Corner | Lon, Lat |
|---|---|
| NW | 80.179404, 28.967578 |
| NE | 80.182207, 28.967578 |
| SE | 80.182207, 28.963493 |
| SW | 80.179404, 28.963493 |

**Honesty note:** the derived rectangle is systematically ~25–50 m
larger than the imagery corner reads. Causes, in order: the deliberate
15 m margin; medians of whole road centrelines vs. single junction
points; the lanes' ~4° lean (x drifts ~30 m north→south, so an
axis-aligned rectangle over-covers two corners by up to ~13 m); and the
±20 m imagery read error. The rectangle is a *treatment zone*, not a
surveyed boundary — shader masks fade at its edge.

### 1.3 Relationship to MAH-001

The MAH-001 disc (centre 80.180141 E, 28.965177 N; radius 150 m) sits
**inside** this rectangle. **MAH-002 = rectangle minus disc.** Every
point is owned by at most one area:

- inside the disc → **MAH-001** (untouched by this round),
- inside the rectangle, outside the disc → **MAH-002**,
- elsewhere → outside both.

Buildings are owned by centroid (the same rule the code uses); road
lengths by 1 m centreline sampling. Section 7 is the full
boundary-ownership record.

### 1.4 The lanes (imagery)

N–S lanes, west→east — all straight and parallel, ~6–7 m
building-to-building, ~5–6 m asphalt carriageway, gravel shoulders,
narrow footpaths, continuous 2–5 storey shopfronts on both sides. No
pedestrian-only lanes.

| Lane (imagery) | Snapshot name | Snapshot extent in grid |
|---|---|---|
| Street Number 5 | सडक ५ | full grid height; the named road continues beyond the grid (segments run 57–685 m from the MAH-001 centre) — only the in-rectangle portion is MAH-002 |
| Street-4 | सडक ४ | full grid height |
| Galli No. 3 | सडक ३ | full grid height |
| Street-2 | सडक २ | full grid height |
| Street-1 | सडक १ | **southern half only in the snapshot** (no vertices north of z ≈ −205); the northern half exists in imagery and in the streamed world |

E–W roads, north→south (imagery): Airport Rd; unnamed (Vg
Fitness/Kumari Bank road); Janaki tol hospital road; **RAM SHAH PATH-2**
(central spine, ~9–11 m carriageway, centre dashes, zebra crossings,
footpaths, temporary verge stalls; continues east to Hospital Link);
unnamed (Oasis Montessori road); southern boundary road (unnamed).

In the snapshot the spine is most probably **अस्पताल रोड** (Hospital
Road): it runs E–W through the disc at the spine's latitude and
continues east toward the hospital. This correspondence is recorded as
**probable, not verified** — the snapshot carries no "RAM SHAH PATH-2"
name. The southern boundary road corresponds in the snapshot to
**आँखा अस्पताल मार्ग** (Eye Hospital Marg) — also **probable** (~15 m
offset vs. the imagery corners, within combined error).

No market shed/hall, bus stand, or parking lot exists inside the grid
(imagery): commerce is shopfront-based, plus temporary verge stalls on
the spine.

**Correction (recorded):** "Mama Bhanja Chowk" is **not** in the bazaar
— it is at 28.9547076, 80.1863082, ~1.3 km SE of the grid. "Madan
Chowk" is ~1.4 km NW. Neither is associated with MAH-002. (The
snapshot's "Madann Chowk" POI near the NW corner is a different data
point — see §6.)

---

## 2. Road inventory (MAH002-RD-001 … MAH002-RD-077)

All roads with any length inside the rectangle. Widths are the data's
(all 6.6 m in the snapshot — the imagery's wider spine is not reflected
in snapshot widths; see UNVERIFIED). Lengths by 1 m sampling.

| ID | Name | Lane | Class | Width m | Surface | Length m | In rect m | MAH-001 m | MAH-002 m | Owner |
|---|---|---|---|---|---|---|---|---|---|---|
| MAH002-RD-001 | — | — | path | 2 | — | 170.9 | 170.9 | 0 | 170.9 | MAH-002 |
| MAH002-RD-002 | सडक १ | 1 | residential | 6.6 | — | 169.3 | 169.3 | 0 | 169.3 | MAH-002 |
| MAH002-RD-003 | — | — | residential | 6.6 | — | 94.3 | 94.3 | 0 | 94.3 | MAH-002 |
| MAH002-RD-004 | सडक २ | 2 | residential | 6.6 | — | 171.4 | 171.4 | 79.4 | 92 | crossing |
| MAH002-RD-005 | सडक १ | 1 | residential | 6.6 | — | 84.1 | 84.1 | 0 | 84.1 | MAH-002 |
| MAH002-RD-006 | सडक २ | 2 | residential | 6.6 | — | 81.8 | 81.8 | 0 | 81.8 | MAH-002 |
| MAH002-RD-007 | सडक २ | 2 | residential | 6.6 | — | 69.8 | 69.8 | 0 | 69.8 | MAH-002 |
| MAH002-RD-008 | — | — | residential | 6.6 | — | 69.3 | 69.3 | 0 | 69.3 | MAH-002 |
| MAH002-RD-009 | — | — | residential | 6.6 | — | 69.2 | 69.2 | 0 | 69.2 | MAH-002 |
| MAH002-RD-010 | सडक ४ | 4 | residential | 6.6 | — | 68.9 | 68.9 | 0 | 68.9 | MAH-002 |
| MAH002-RD-011 | सडक ३ | 3 | residential | 6.6 | — | 68.7 | 68.7 | 0 | 68.7 | MAH-002 |
| MAH002-RD-012 | — | — | residential | 6.6 | — | 67.8 | 67.8 | 0 | 67.8 | MAH-002 |
| MAH002-RD-013 | सडक ५ | 5 | residential | 6.6 | — | 67.2 | 67.2 | 0 | 67.2 | MAH-002 |
| MAH002-RD-014 | — | — | residential | 6.6 | — | 63.8 | 63.8 | 0 | 63.8 | MAH-002 |
| MAH002-RD-015 | — | — | residential | 6.6 | — | 60.1 | 60.1 | 0 | 60.1 | MAH-002 |
| MAH002-RD-016 | आँखा अस्पताल मार्ग | — | residential | 6.6 | — | 58.7 | 58.7 | 0 | 58.7 | MAH-002 |
| MAH002-RD-017 | आँखा अस्पताल मार्ग | — | residential | 6.6 | — | 60.5 | 58.5 | 0 | 58.5 | crossing |
| MAH002-RD-018 | आँखा अस्पताल मार्ग | — | residential | 6.6 | — | 56.9 | 56.9 | 0 | 56.9 | MAH-002 |
| MAH002-RD-019 | आँखा अस्पताल मार्ग | — | residential | 6.6 | — | 55 | 55 | 0 | 55 | MAH-002 |
| MAH002-RD-020 | सडक ३ | 3 | residential | 6.6 | — | 81.8 | 81.8 | 37.9 | 43.9 | crossing |
| MAH002-RD-021 | सडक ५ | 5 | residential | 6.6 | — | 79.2 | 79.2 | 40.6 | 38.6 | crossing |
| MAH002-RD-022 | — | — | residential | 6.6 | — | 31.5 | 31.5 | 0 | 31.5 | MAH-002 |
| MAH002-RD-023 | — | — | residential | 6.6 | — | 31.5 | 31.5 | 0 | 31.5 | MAH-002 |
| MAH002-RD-024 | — | — | residential | 6.6 | — | 31 | 31 | 0 | 31 | MAH-002 |
| MAH002-RD-025 | — | — | residential | 6.6 | — | 30.5 | 30.5 | 0 | 30.5 | MAH-002 |
| MAH002-RD-026 | — | — | residential | 6.6 | — | 30.4 | 30.4 | 0 | 30.4 | MAH-002 |
| MAH002-RD-027 | — | — | residential | 6.6 | — | 29.9 | 29.9 | 0 | 29.9 | MAH-002 |
| MAH002-RD-028 | अस्पताल रोड | — | residential | 6.6 | — | 29.8 | 29.8 | 0 | 29.8 | MAH-002 |
| MAH002-RD-029 | — | — | residential | 6.6 | — | 29.8 | 29.8 | 0 | 29.8 | MAH-002 |
| MAH002-RD-030 | सडक ३ | 3 | residential | 6.6 | — | 171.2 | 171.2 | 141.4 | 29.8 | crossing |
| MAH002-RD-031 | — | — | residential | 6.6 | — | 29.7 | 29.7 | 0 | 29.7 | MAH-002 |
| MAH002-RD-032 | — | — | residential | 6.6 | — | 81.2 | 81.2 | 51.5 | 29.7 | crossing |
| MAH002-RD-033 | एअरपोर्ट सडक | — | residential | 6.6 | — | 31.5 | 29.5 | 0 | 29.5 | crossing |
| MAH002-RD-034 | — | — | residential | 6.6 | — | 29.3 | 29.3 | 0 | 29.3 | MAH-002 |
| MAH002-RD-035 | — | — | residential | 6.6 | — | 28.9 | 28.9 | 0 | 28.9 | MAH-002 |
| MAH002-RD-036 | — | — | residential | 6.6 | — | 28.8 | 28.8 | 0 | 28.8 | MAH-002 |
| MAH002-RD-037 | — | — | residential | 6.6 | — | 28.4 | 28.4 | 0 | 28.4 | MAH-002 |
| MAH002-RD-038 | सडक ४ | 4 | residential | 6.6 | — | 77.7 | 77.7 | 51.8 | 25.9 | crossing |
| MAH002-RD-039 | — | — | residential | 6.6 | — | 25 | 25 | 0 | 25 | MAH-002 |
| MAH002-RD-040 | — | — | residential | 6.6 | — | 25.1 | 24.1 | 0 | 24.1 | crossing |
| MAH002-RD-041 | — | — | residential | 6.6 | — | 22.5 | 22.5 | 0 | 22.5 | MAH-002 |
| MAH002-RD-042 | आँखा अस्पताल मार्ग | — | residential | 6.6 | — | 20.4 | 20.4 | 0 | 20.4 | MAH-002 |
| MAH002-RD-043 | — | — | residential | 6.6 | — | 41.4 | 18.7 | 0 | 18.7 | crossing |
| MAH002-RD-044 | — | — | residential | 6.6 | — | 20.6 | 18.6 | 0 | 18.6 | crossing |
| MAH002-RD-045 | सडक ४ | 4 | residential | 6.6 | — | 167.2 | 167.2 | 151.3 | 15.9 | crossing |
| MAH002-RD-046 | आँखा अस्पताल मार्ग | — | residential | 6.6 | — | 14.6 | 14.6 | 0 | 14.6 | MAH-002 |
| MAH002-RD-047 | सडक २ | 2 | residential | 6.6 | — | 92.7 | 92.7 | 78.7 | 13.9 | crossing |
| MAH002-RD-048 | — | — | residential | 6.6 | — | 75.3 | 13.9 | 0 | 13.9 | crossing |
| MAH002-RD-049 | सडक ५ | 5 | residential | 6.6 | — | 83.4 | 69.6 | 56.8 | 12.8 | crossing |
| MAH002-RD-050 | — | — | residential | 6.6 | — | 44.8 | 11.5 | 0 | 11.5 | crossing |
| MAH002-RD-051 | — | — | residential | 6.6 | — | 31 | 31 | 20.4 | 10.7 | crossing |
| MAH002-RD-052 | — | — | residential | 6.6 | — | 75.1 | 7.9 | 0 | 7.9 | crossing |
| MAH002-RD-053 | अस्पताल रोड | — | residential | 6.6 | — | 29.4 | 29.4 | 22.5 | 6.9 | crossing |
| MAH002-RD-054 | अस्पताल रोड | — | residential | 6.6 | — | 4.6 | 4.6 | 0 | 4.6 | MAH-002 |
| MAH002-RD-055 | — | — | residential | 6.6 | — | 28.8 | 28.8 | 28.8 | 0 | MAH-001 |
| MAH002-RD-056 | — | — | residential | 6.6 | — | 65.7 | 65.7 | 65.7 | 0 | MAH-001 |
| MAH002-RD-057 | सडक ३ | 3 | residential | 6.6 | — | 94.3 | 94.3 | 94.3 | 0 | MAH-001 |
| MAH002-RD-058 | — | — | residential | 6.6 | — | 173.5 | 48.9 | 48.9 | 0 | crossing |
| MAH002-RD-059 | — | — | residential | 6.6 | — | 136.3 | 42.8 | 42.8 | 0 | crossing |
| MAH002-RD-060 | — | — | residential | 6.6 | — | 93.3 | 93.3 | 93.3 | 0 | MAH-001 |
| MAH002-RD-061 | — | — | residential | 6.6 | — | 69.8 | 69.8 | 69.8 | 0 | MAH-001 |
| MAH002-RD-062 | सडक ५ | 5 | residential | 6.6 | — | 81.4 | 81.4 | 81.4 | 0 | MAH-001 |
| MAH002-RD-063 | — | — | residential | 6.6 | — | 157.6 | 67.8 | 67.8 | 0 | crossing |
| MAH002-RD-064 | — | — | residential | 6.6 | — | 33.5 | 33.5 | 33.5 | 0 | MAH-001 |
| MAH002-RD-065 | — | — | residential | 6.6 | — | 132 | 60.6 | 60.6 | 0 | crossing |
| MAH002-RD-066 | — | — | residential | 6.6 | — | 31.9 | 31.9 | 31.9 | 0 | MAH-001 |
| MAH002-RD-067 | अस्पताल रोड | — | residential | 6.6 | — | 64.4 | 64.4 | 64.4 | 0 | MAH-001 |
| MAH002-RD-068 | अस्पताल रोड | — | residential | 6.6 | — | 30.4 | 30.4 | 30.4 | 0 | MAH-001 |
| MAH002-RD-069 | सडक ४ | 4 | residential | 6.6 | — | 96.9 | 96.9 | 96.9 | 0 | MAH-001 |
| MAH002-RD-070 | — | — | residential | 6.6 | — | 94.4 | 94.4 | 94.4 | 0 | MAH-001 |
| MAH002-RD-071 | — | — | residential | 6.6 | — | 28.3 | 28.3 | 28.3 | 0 | MAH-001 |
| MAH002-RD-072 | — | — | residential | 6.6 | — | 29.6 | 29.6 | 29.6 | 0 | MAH-001 |
| MAH002-RD-073 | सडक ५ | 5 | residential | 6.6 | — | 27.5 | 27.5 | 27.5 | 0 | MAH-001 |
| MAH002-RD-074 | अस्पताल रोड | — | residential | 6.6 | — | 28.3 | 28.3 | 28.3 | 0 | MAH-001 |
| MAH002-RD-075 | सडक ५ | 5 | residential | 6.6 | — | 69.5 | 69.5 | 69.5 | 0 | MAH-001 |
| MAH002-RD-076 | अस्पताल रोड | — | residential | 6.6 | — | 28.3 | 28.3 | 28.3 | 0 | MAH-001 |
| MAH002-RD-077 | अस्पताल रोड | — | residential | 6.6 | — | 33 | 33 | 33 | 0 | MAH-001 |
**Totals:** 77 road segments touch the rectangle; 20 are numbered-lane
segments. Road length inside the rectangle: 4,336.9 m, of which
MAH-001 owns 1,981.7 m and MAH-002 owns 2,355.2 m.

**Per-lane lengths (snapshot segments):**

| Lane | Segments | MAH-002 m | MAH-001 m | Total m |
|---|---|---|---|---|
| सडक १ (Street-1) | 2 | 253 | 0 | 253 |
| सडक २ (Street-2) | 4 | 258 | 158 | 416 |
| सडक ३ (Galli No. 3) | 4 | 142 | 274 | 416 |
| सडक ४ (Street-4) | 4 | 111 | 300 | 411 |
| सडक ५ (Street Number 5) | 6 | 119 | 276 | 408 |

Named non-lane roads in the rectangle: अस्पताल रोड (8 segments,
mostly inside the disc — the probable spine), आँखा अस्पताल मार्ग
(6 segments — the probable southern boundary), एअरपोर्ट सडक
(1 segment clipped by the rectangle's NE area).

---

## 3. Building inventory (MAH002-BLD-001 … MAH002-BLD-199)

Buildings owned by MAH-002 (centroid inside the rectangle, outside the
disc), sorted by distance from the MAH-001 centre. `Levels~` = derived
from height (the snapshot carries no floor counts; all heights are
heuristic). Shopfront signal = the code's band-shop rule (tube
archetype with a footprint vertex within 10 m of a road centreline).

| ID | Lon, Lat (centroid) | Area m² | Height m | Levels | Archetype | Roof | Shopfront | Nearest road m | Crosses disc |
|---|---|---|---|---|---|---|---|---|---|
| MAH002-BLD-001 | 80.179448, 28.966387 | 179.7 | 9.9 | 3~ | tube | gabled | yes | 4.6 | yes |
| MAH002-BLD-002 | 80.181214, 28.964198 | 127.6 | 16.5 | 5~ | tube | flat | yes | 6.7 | yes |
| MAH002-BLD-003 | 80.181656, 28.9649 | 53 | 9.9 | 3~ | tube | flat | yes | 2.4 | yes |
| MAH002-BLD-004 | 80.181315, 28.966071 | 263.2 | 9.9 | 3~ | villa | flat | no | 3.9 | yes |
| MAH002-BLD-005 | 80.18114, 28.964128 | 36.9 | 13.2 | 4~ | tube | flat | no | 20.3 | yes |
| MAH002-BLD-006 | 80.180768, 28.963922 | 54.5 | 13.2 | 4~ | tube | gabled | yes | 8.9 | yes |
| MAH002-BLD-007 | 80.180951, 28.96635 | 19.4 | 13.2 | 4~ | tube | flat | yes | 2.4 | yes |
| MAH002-BLD-008 | 80.180123, 28.963794 | 62.7 | 13.2 | 4~ | tube | flat | yes | 6.4 | yes |
| MAH002-BLD-009 | 80.180259, 28.963797 | 15.4 | 13.2 | 4~ | tube | flat | no | 13.3 | no |
| MAH002-BLD-010 | 80.180733, 28.966461 | 196.1 | 16.5 | 5~ | tube | flat | yes | 7.3 | yes |
| MAH002-BLD-011 | 80.181066, 28.966315 | 180 | 9.9 | 3~ | tube | gabled | yes | 7.1 | yes |
| MAH002-BLD-012 | 80.181633, 28.965665 | 110 | 9.9 | 3~ | tube | gabled | yes | 4.5 | yes |
| MAH002-BLD-013 | 80.181586, 28.964576 | 109 | 9.9 | 3~ | tube | flat | yes | 5.7 | yes |
| MAH002-BLD-014 | 80.181683, 28.965575 | 121.3 | 9.9 | 3~ | villa | flat | no | 3.4 | yes |
| MAH002-BLD-015 | 80.17961, 28.963839 | 50.7 | 9.9 | 3~ | tube | flat | yes | 9 | no |
| MAH002-BLD-016 | 80.180114, 28.966603 | 172.8 | 16.5 | 5~ | tube | flat | yes | 4.9 | no |
| MAH002-BLD-017 | 80.180877, 28.963906 | 46.9 | 16.5 | 5~ | tube | flat | no | 20.6 | no |
| MAH002-BLD-018 | 80.180975, 28.963952 | 79.5 | 13.2 | 4~ | tube | flat | no | 28.8 | no |
| MAH002-BLD-019 | 80.181635, 28.965745 | 131.2 | 16.5 | 5~ | tube | gabled | yes | 4.7 | yes |
| MAH002-BLD-020 | 80.181565, 28.964484 | 108.4 | 16.5 | 5~ | tube | gabled | yes | 3.1 | yes |
| MAH002-BLD-021 | 80.179462, 28.966479 | 111.1 | 9.9 | 3~ | tube | gabled | yes | 5.2 | no |
| MAH002-BLD-022 | 80.180455, 28.966587 | 227.6 | 6.6 | 2~ | generic | hipped | no | 8.2 | no |
| MAH002-BLD-023 | 80.181254, 28.964123 | 59.9 | 13.2 | 4~ | tube | gabled | yes | 6.7 | no |
| MAH002-BLD-024 | 80.179487, 28.963848 | 48.2 | 13.2 | 4~ | tube | flat | yes | 4.8 | no |
| MAH002-BLD-025 | 80.180766, 28.963832 | 71.2 | 13.2 | 4~ | tube | flat | no | 10.6 | no |
| MAH002-BLD-026 | 80.181547, 28.964412 | 107.9 | 13.2 | 4~ | tube | gabled | yes | 5.4 | no |
| MAH002-BLD-027 | 80.181333, 28.966188 | 139.2 | 16.5 | 5~ | tube | gabled | yes | 7.3 | no |
| MAH002-BLD-028 | 80.181198, 28.964053 | 126.4 | 16.5 | 5~ | tube | flat | yes | 7.1 | no |
| MAH002-BLD-029 | 80.179792, 28.966608 | 113.7 | 13.2 | 4~ | tube | gabled | yes | 4.1 | no |
| MAH002-BLD-030 | 80.181799, 28.964983 | 43.7 | 9.9 | 3~ | tube | gabled | yes | 3.4 | no |
| MAH002-BLD-031 | 80.180741, 28.966561 | 168.1 | 13.2 | 4~ | tube | gabled | yes | 8.2 | no |
| MAH002-BLD-032 | 80.179496, 28.96655 | 107.3 | 13.2 | 4~ | tube | flat | yes | 5.6 | no |
| MAH002-BLD-033 | 80.180615, 28.966606 | 28.8 | 9.9 | 3~ | tube | gabled | no | 12.1 | no |
| MAH002-BLD-034 | 80.181078, 28.966426 | 225.3 | 13.2 | 4~ | generic | gabled | no | 6 | no |
| MAH002-BLD-035 | 80.181187, 28.963991 | 100 | 16.5 | 5~ | tube | flat | yes | 8.2 | no |
| MAH002-BLD-036 | 80.181653, 28.965874 | 117 | 9.9 | 3~ | tube | gabled | yes | 3.6 | no |
| MAH002-BLD-037 | 80.179807, 28.966661 | 79 | 16.5 | 5~ | tube | gabled | yes | 5.2 | no |
| MAH002-BLD-038 | 80.180115, 28.96669 | 129.5 | 9.9 | 3~ | tube | gabled | yes | 5 | no |
| MAH002-BLD-039 | 80.181325, 28.966282 | 174.9 | 16.5 | 5~ | tube | flat | yes | 9.4 | no |
| MAH002-BLD-040 | 80.181539, 28.964278 | 164 | 13.2 | 4~ | tube | flat | yes | 4.6 | no |
| MAH002-BLD-041 | 80.18045, 28.966686 | 155.9 | 9.9 | 3~ | tube | gabled | yes | 2.9 | no |
| MAH002-BLD-042 | 80.180901, 28.963798 | 36.5 | 16.5 | 5~ | tube | gabled | no | 18 | no |
| MAH002-BLD-043 | 80.181891, 28.965167 | 150.8 | 9.9 | 3~ | tube | flat | yes | 3.2 | no |
| MAH002-BLD-044 | 80.1819, 28.965239 | 140.2 | 13.2 | 4~ | tube | flat | yes | 3.3 | no |
| MAH002-BLD-045 | 80.181184, 28.963928 | 129.5 | 13.2 | 4~ | tube | flat | yes | 7.2 | no |
| MAH002-BLD-046 | 80.181495, 28.964185 | 44.4 | 9.9 | 3~ | tube | flat | yes | 6.4 | no |
| MAH002-BLD-047 | 80.181873, 28.96486 | 238.6 | 6.6 | 2~ | villa | gabled | no | 3.4 | no |
| MAH002-BLD-048 | 80.181846, 28.96476 | 40.4 | 16.5 | 5~ | tube | flat | yes | 9 | no |
| MAH002-BLD-049 | 80.179481, 28.966625 | 139.6 | 13.2 | 4~ | tube | gabled | yes | 5.7 | no |
| MAH002-BLD-050 | 80.181908, 28.96532 | 159.7 | 13.2 | 4~ | tube | flat | yes | 4.2 | no |
| MAH002-BLD-051 | 80.180742, 28.966654 | 178.1 | 9.9 | 3~ | tube | gabled | yes | 5.4 | no |
| MAH002-BLD-052 | 80.181607, 28.96608 | 50 | 9.9 | 3~ | tube | gabled | yes | 5.4 | no |
| MAH002-BLD-053 | 80.181659, 28.966015 | 93.6 | 9.9 | 3~ | tube | flat | yes | 3.5 | no |
| MAH002-BLD-054 | 80.181919, 28.965397 | 100.2 | 16.5 | 5~ | tube | gabled | yes | 6.1 | no |
| MAH002-BLD-055 | 80.179819, 28.966731 | 162.1 | 13.2 | 4~ | tube | gabled | yes | 2.3 | no |
| MAH002-BLD-056 | 80.181008, 28.96658 | 139.4 | 6.6 | 2~ | villa | gabled | no | 3.2 | no |
| MAH002-BLD-057 | 80.181922, 28.965494 | 184 | 9.9 | 3~ | villa | flat | no | 5.9 | no |
| MAH002-BLD-058 | 80.181946, 28.964994 | 69.1 | 13.2 | 4~ | tube | gabled | yes | 4.9 | no |
| MAH002-BLD-059 | 80.181852, 28.964609 | 162.9 | 9.9 | 3~ | tube | gabled | yes | 5.5 | no |
| MAH002-BLD-060 | 80.181342, 28.966393 | 99.1 | 16.5 | 5~ | tube | flat | yes | 7.2 | no |
| MAH002-BLD-061 | 80.179486, 28.96367 | 14.5 | 13.2 | 4~ | tube | gabled | yes | 5.3 | no |
| MAH002-BLD-062 | 80.181597, 28.964178 | 46.2 | 16.5 | 5~ | tube | flat | yes | 3.8 | no |
| MAH002-BLD-063 | 80.179479, 28.966696 | 114.6 | 16.5 | 5~ | tube | gabled | yes | 5.7 | no |
| MAH002-BLD-064 | 80.181165, 28.963817 | 123.9 | 9.9 | 3~ | tube | flat | yes | 9.7 | no |
| MAH002-BLD-065 | 80.181551, 28.96411 | 118.8 | 9.9 | 3~ | tube | gabled | yes | 3.6 | no |
| MAH002-BLD-066 | 80.18193, 28.965635 | 159 | 9.9 | 3~ | tube | flat | yes | 4.8 | no |
| MAH002-BLD-067 | 80.181128, 28.966569 | 66.6 | 16.5 | 5~ | tube | gabled | no | 13.8 | no |
| MAH002-BLD-068 | 80.181818, 28.964439 | 138.7 | 9.9 | 3~ | tube | gabled | yes | 4.9 | no |
| MAH002-BLD-069 | 80.181665, 28.966141 | 129.8 | 16.5 | 5~ | tube | gabled | yes | 5 | no |
| MAH002-BLD-070 | 80.180125, 28.966833 | 258.4 | 13.2 | 4~ | generic | gabled | no | 0.5 | no |
| MAH002-BLD-071 | 80.180033, 28.963515 | 140.5 | 16.5 | 5~ | tube | flat | yes | 9.2 | no |
| MAH002-BLD-072 | 80.180177, 28.963512 | 79 | 9.9 | 3~ | tube | flat | yes | 9.6 | no |
| MAH002-BLD-073 | 80.180472, 28.966825 | 210.1 | 6.6 | 2~ | generic | flat | no | 2.3 | no |
| MAH002-BLD-074 | 80.181892, 28.96452 | 27.5 | 16.5 | 5~ | tube | gabled | yes | 9.5 | no |
| MAH002-BLD-075 | 80.179717, 28.963542 | 157.6 | 6.6 | 2~ | villa | gabled | no | 11.2 | no |
| MAH002-BLD-076 | 80.18193, 28.965762 | 175.7 | 13.2 | 4~ | tube | flat | yes | 3.8 | no |
| MAH002-BLD-077 | 80.180901, 28.963638 | 13.8 | 9.9 | 3~ | tube | flat | yes | 2.1 | no |
| MAH002-BLD-078 | 80.181548, 28.964043 | 102.8 | 13.2 | 4~ | tube | flat | yes | 4 | no |
| MAH002-BLD-079 | 80.18135, 28.966486 | 152.5 | 13.2 | 4~ | tube | gabled | yes | 7.8 | no |
| MAH002-BLD-080 | 80.179907, 28.963499 | 214.3 | 6.6 | 2~ | villa | hipped | no | 12.2 | no |
| MAH002-BLD-081 | 80.179819, 28.966848 | 150 | 9.9 | 3~ | tube | flat | yes | 1 | no |
| MAH002-BLD-082 | 80.179499, 28.966777 | 165.8 | 13.2 | 4~ | tube | flat | yes | 6.2 | no |
| MAH002-BLD-083 | 80.181663, 28.966227 | 123.6 | 16.5 | 5~ | tube | gabled | yes | 5.1 | no |
| MAH002-BLD-084 | 80.180991, 28.963644 | 22.7 | 13.2 | 4~ | tube | flat | yes | 3.1 | no |
| MAH002-BLD-085 | 80.181765, 28.964241 | 39.5 | 9.9 | 3~ | tube | gabled | yes | 4.4 | no |
| MAH002-BLD-086 | 80.181112, 28.966664 | 33.3 | 16.5 | 5~ | tube | flat | yes | 4.8 | no |
| MAH002-BLD-087 | 80.181922, 28.965878 | 186.5 | 13.2 | 4~ | tube | flat | yes | 2.3 | no |
| MAH002-BLD-088 | 80.181289, 28.963777 | 60.3 | 13.2 | 4~ | tube | flat | yes | 4.6 | no |
| MAH002-BLD-089 | 80.180728, 28.966826 | 238.4 | 6.6 | 2~ | generic | gabled | no | 3.5 | no |
| MAH002-BLD-090 | 80.181093, 28.963662 | 28.3 | 13.2 | 4~ | tube | flat | yes | 4.4 | no |
| MAH002-BLD-091 | 80.181566, 28.963962 | 101 | 9.9 | 3~ | tube | flat | yes | 5 | no |
| MAH002-BLD-092 | 80.181758, 28.964161 | 41.3 | 9.9 | 3~ | tube | flat | yes | 3.5 | no |
| MAH002-BLD-093 | 80.180127, 28.966928 | 98.5 | 16.5 | 5~ | tube | gabled | yes | 5.4 | no |
| MAH002-BLD-094 | 80.181179, 28.963683 | 36 | 9.9 | 3~ | tube | flat | yes | 5.7 | no |
| MAH002-BLD-095 | 80.1819, 28.964354 | 44.2 | 13.2 | 4~ | tube | flat | yes | 6.5 | no |
| MAH002-BLD-096 | 80.181866, 28.964295 | 58.6 | 13.2 | 4~ | tube | flat | yes | 7.2 | no |
| MAH002-BLD-097 | 80.18168, 28.966296 | 136.8 | 13.2 | 4~ | tube | gabled | yes | 6.6 | no |
| MAH002-BLD-098 | 80.180456, 28.966938 | 193.3 | 13.2 | 4~ | tube | flat | yes | 5.9 | no |
| MAH002-BLD-099 | 80.181931, 28.966032 | 203 | 6.6 | 2~ | generic | flat | no | 4.5 | no |
| MAH002-BLD-100 | 80.179833, 28.966948 | 127.1 | 16.5 | 5~ | tube | flat | yes | 4.7 | no |
| MAH002-BLD-101 | 80.180896, 28.96351 | 69.1 | 9.9 | 3~ | tube | flat | yes | 5 | no |
| MAH002-BLD-102 | 80.181353, 28.966625 | 210.2 | 6.6 | 2~ | generic | gabled | no | 3.8 | no |
| MAH002-BLD-103 | 80.181761, 28.964074 | 72.4 | 16.5 | 5~ | tube | flat | yes | 3.6 | no |
| MAH002-BLD-104 | 80.181004, 28.966819 | 68.7 | 13.2 | 4~ | tube | flat | yes | 3.4 | no |
| MAH002-BLD-105 | 80.181562, 28.963865 | 63.8 | 13.2 | 4~ | tube | flat | yes | 5.8 | no |
| MAH002-BLD-106 | 80.179495, 28.966901 | 184.1 | 16.5 | 5~ | tube | gabled | yes | 4.8 | no |
| MAH002-BLD-107 | 80.181679, 28.966392 | 210.6 | 6.6 | 2~ | generic | gabled | no | 5.1 | no |
| MAH002-BLD-108 | 80.18013, 28.967001 | 161.6 | 9.9 | 3~ | tube | flat | yes | 3.8 | no |
| MAH002-BLD-109 | 80.181865, 28.964151 | 72.6 | 9.9 | 3~ | tube | flat | yes | 7.3 | no |
| MAH002-BLD-110 | 80.181534, 28.963803 | 32.5 | 9.9 | 3~ | tube | gabled | no | 10.4 | no |
| MAH002-BLD-111 | 80.181128, 28.96681 | 113.7 | 13.2 | 4~ | tube | flat | yes | 3.4 | no |
| MAH002-BLD-112 | 80.180759, 28.96696 | 198.7 | 9.9 | 3~ | tube | flat | yes | 6.7 | no |
| MAH002-BLD-113 | 80.181946, 28.966157 | 310.8 | 9.9 | 3~ | villa | flat | no | 15 | no |
| MAH002-BLD-114 | 80.180438, 28.967036 | 124 | 6.6 | 2~ | villa | flat | no | 6.6 | no |
| MAH002-BLD-115 | 80.181668, 28.966495 | 129.3 | 9.9 | 3~ | tube | gabled | yes | 4.1 | no |
| MAH002-BLD-116 | 80.179551, 28.966997 | 73.7 | 16.5 | 5~ | tube | flat | yes | 7.7 | no |
| MAH002-BLD-117 | 80.180556, 28.967035 | 45.6 | 13.2 | 4~ | tube | flat | no | 21.9 | no |
| MAH002-BLD-118 | 80.181868, 28.964043 | 61 | 16.5 | 5~ | tube | flat | yes | 6.6 | no |
| MAH002-BLD-119 | 80.181608, 28.963787 | 26.7 | 16.5 | 5~ | tube | flat | yes | 3.5 | no |
| MAH002-BLD-120 | 80.180141, 28.967077 | 102 | 9.9 | 3~ | tube | gabled | yes | 6.3 | no |
| MAH002-BLD-121 | 80.181823, 28.963975 | 89.6 | 9.9 | 3~ | tube | flat | yes | 6 | no |
| MAH002-BLD-122 | 80.181924, 28.966273 | 110.1 | 9.9 | 3~ | tube | flat | no | 31 | no |
| MAH002-BLD-123 | 80.181071, 28.966912 | 177.6 | 16.5 | 5~ | tube | flat | yes | 3.9 | no |
| MAH002-BLD-124 | 80.179838, 28.967076 | 201.5 | 6.6 | 2~ | villa | flat | no | 5.2 | no |
| MAH002-BLD-125 | 80.181807, 28.96391 | 98 | 16.5 | 5~ | tube | gabled | yes | 3 | no |
| MAH002-BLD-126 | 80.181243, 28.9635 | 85.2 | 16.5 | 5~ | tube | flat | yes | 6 | no |
| MAH002-BLD-127 | 80.181695, 28.96658 | 183.3 | 13.2 | 4~ | tube | flat | yes | 6.6 | no |
| MAH002-BLD-128 | 80.181391, 28.9668 | 197.5 | 16.5 | 5~ | tube | flat | yes | 4.7 | no |
| MAH002-BLD-129 | 80.180444, 28.967125 | 87.3 | 13.2 | 4~ | tube | flat | yes | 6 | no |
| MAH002-BLD-130 | 80.180186, 28.967158 | 227.5 | 9.9 | 3~ | generic | flat | no | 1.3 | no |
| MAH002-BLD-131 | 80.179502, 28.96708 | 145.8 | 9.9 | 3~ | tube | flat | yes | 3.7 | no |
| MAH002-BLD-132 | 80.18197, 28.96634 | 106.9 | 16.5 | 5~ | tube | gabled | no | 34.6 | no |
| MAH002-BLD-133 | 80.180771, 28.967086 | 251.6 | 13.2 | 4~ | generic | gabled | no | 5.2 | no |
| MAH002-BLD-134 | 80.181809, 28.963832 | 175.3 | 9.9 | 3~ | tube | flat | yes | 2.7 | no |
| MAH002-BLD-135 | 80.17987, 28.967169 | 98 | 9.9 | 3~ | tube | gabled | yes | 2.2 | no |
| MAH002-BLD-136 | 80.181093, 28.967009 | 154.3 | 9.9 | 3~ | tube | flat | yes | 3.9 | no |
| MAH002-BLD-137 | 80.181973, 28.966398 | 92.8 | 16.5 | 5~ | tube | flat | no | 28.9 | no |
| MAH002-BLD-138 | 80.181385, 28.966883 | 106.6 | 13.2 | 4~ | tube | flat | yes | 4.8 | no |
| MAH002-BLD-139 | 80.179565, 28.967169 | 80.3 | 16.5 | 5~ | tube | flat | yes | 7.6 | no |
| MAH002-BLD-140 | 80.181804, 28.963729 | 189.9 | 13.2 | 4~ | tube | flat | yes | 3.3 | no |
| MAH002-BLD-141 | 80.181962, 28.966472 | 185.8 | 13.2 | 4~ | tube | gabled | no | 18 | no |
| MAH002-BLD-142 | 80.180404, 28.967228 | 117.5 | 13.2 | 4~ | tube | gabled | yes | 3.9 | no |
| MAH002-BLD-143 | 80.181892, 28.966569 | 12.3 | 9.9 | 3~ | tube | flat | no | 11.3 | no |
| MAH002-BLD-144 | 80.180552, 28.967224 | 93.4 | 9.9 | 3~ | tube | flat | yes | 9.8 | no |
| MAH002-BLD-145 | 80.179457, 28.967169 | 93.4 | 13.2 | 4~ | tube | gabled | yes | 3.6 | no |
| MAH002-BLD-146 | 80.180146, 28.967266 | 196.3 | 9.9 | 3~ | tube | gabled | yes | 5 | no |
| MAH002-BLD-147 | 80.179923, 28.967258 | 91.1 | 9.9 | 3~ | tube | gabled | yes | 2.8 | no |
| MAH002-BLD-148 | 80.181699, 28.966756 | 121.7 | 13.2 | 4~ | tube | gabled | yes | 3.3 | no |
| MAH002-BLD-149 | 80.181061, 28.96711 | 110.8 | 9.9 | 3~ | tube | gabled | yes | 5.8 | no |
| MAH002-BLD-150 | 80.181953, 28.966556 | 49.2 | 9.9 | 3~ | tube | gabled | no | 10.5 | no |
| MAH002-BLD-151 | 80.181372, 28.966991 | 120.6 | 13.2 | 4~ | tube | gabled | yes | 4 | no |
| MAH002-BLD-152 | 80.180755, 28.967219 | 180.9 | 9.9 | 3~ | tube | gabled | yes | 8.9 | no |
| MAH002-BLD-153 | 80.181907, 28.966617 | 40.3 | 16.5 | 5~ | tube | gabled | yes | 5.1 | no |
| MAH002-BLD-154 | 80.179803, 28.967279 | 113.5 | 16.5 | 5~ | tube | gabled | yes | 5.3 | no |
| MAH002-BLD-155 | 80.18204, 28.966556 | 48.1 | 16.5 | 5~ | tube | flat | no | 10.7 | no |
| MAH002-BLD-156 | 80.181715, 28.96685 | 188.9 | 6.6 | 2~ | villa | hipped | no | 4.5 | no |
| MAH002-BLD-157 | 80.179566, 28.967289 | 112.9 | 13.2 | 4~ | tube | flat | yes | 7.8 | no |
| MAH002-BLD-158 | 80.182097, 28.963851 | 87.7 | 13.2 | 4~ | tube | flat | yes | 6.3 | no |
| MAH002-BLD-159 | 80.181377, 28.967079 | 161.6 | 16.5 | 5~ | tube | gabled | yes | 3.3 | no |
| MAH002-BLD-160 | 80.181063, 28.967212 | 127.9 | 6.6 | 2~ | villa | flat | no | 5.7 | no |
| MAH002-BLD-161 | 80.181175, 28.967172 | 111.9 | 13.2 | 4~ | tube | flat | yes | 3.3 | no |
| MAH002-BLD-162 | 80.182034, 28.96661 | 46.3 | 13.2 | 4~ | tube | flat | yes | 5.5 | no |
| MAH002-BLD-163 | 80.179451, 28.967294 | 79.7 | 13.2 | 4~ | tube | gabled | yes | 3.3 | no |
| MAH002-BLD-164 | 80.181319, 28.967155 | 33.9 | 9.9 | 3~ | tube | flat | yes | 3.4 | no |
| MAH002-BLD-165 | 80.181681, 28.966962 | 55.7 | 9.9 | 3~ | tube | gabled | yes | 7 | no |
| MAH002-BLD-166 | 80.181423, 28.967153 | 41.3 | 16.5 | 5~ | tube | flat | yes | 9.3 | no |
| MAH002-BLD-167 | 80.181325, 28.967214 | 53.2 | 13.2 | 4~ | tube | gabled | yes | 2.2 | no |
| MAH002-BLD-168 | 80.181696, 28.967016 | 54.5 | 16.5 | 5~ | tube | gabled | yes | 7.6 | no |
| MAH002-BLD-169 | 80.181798, 28.966951 | 41.7 | 9.9 | 3~ | tube | flat | yes | 1 | no |
| MAH002-BLD-170 | 80.182018, 28.966772 | 83.7 | 13.2 | 4~ | tube | flat | yes | 7.1 | no |
| MAH002-BLD-171 | 80.182086, 28.96364 | 105.3 | 9.9 | 3~ | tube | flat | yes | 5 | no |
| MAH002-BLD-172 | 80.180238, 28.967502 | 128.6 | 9.9 | 3~ | tube | flat | yes | 8.8 | no |
| MAH002-BLD-173 | 80.180364, 28.967496 | 69.3 | 9.9 | 3~ | tube | flat | yes | 9.2 | no |
| MAH002-BLD-174 | 80.180489, 28.967487 | 72.8 | 13.2 | 4~ | tube | gabled | yes | 7.3 | no |
| MAH002-BLD-175 | 80.181437, 28.967214 | 52.5 | 16.5 | 5~ | tube | flat | yes | 7 | no |
| MAH002-BLD-176 | 80.181695, 28.967071 | 64.9 | 9.9 | 3~ | tube | gabled | yes | 7 | no |
| MAH002-BLD-177 | 80.179961, 28.967508 | 356.6 | 9.9 | 3~ | generic | flat | no | 6.4 | no |
| MAH002-BLD-178 | 80.180634, 28.967474 | 108.6 | 13.2 | 4~ | tube | flat | yes | 7.1 | no |
| MAH002-BLD-179 | 80.182013, 28.966839 | 39.3 | 9.9 | 3~ | tube | gabled | no | 11.3 | no |
| MAH002-BLD-180 | 80.181805, 28.967005 | 23.7 | 16.5 | 5~ | tube | flat | yes | 1.8 | no |
| MAH002-BLD-181 | 80.181948, 28.966923 | 87.1 | 16.5 | 5~ | tube | flat | yes | 3.9 | no |
| MAH002-BLD-182 | 80.180741, 28.967488 | 42.3 | 13.2 | 4~ | tube | flat | yes | 7.3 | no |
| MAH002-BLD-183 | 80.179672, 28.967519 | 16.5 | 16.5 | 5~ | tube | flat | yes | 1.3 | no |
| MAH002-BLD-184 | 80.180859, 28.967474 | 71.9 | 16.5 | 5~ | tube | flat | yes | 2.8 | no |
| MAH002-BLD-185 | 80.181812, 28.967056 | 37.2 | 13.2 | 4~ | tube | gabled | yes | 0 | no |
| MAH002-BLD-186 | 80.180791, 28.967495 | 36.3 | 13.2 | 4~ | tube | flat | yes | 7.9 | no |
| MAH002-BLD-187 | 80.180369, 28.967565 | 6.4 | 13.2 | 4~ | tube | flat | no | 19.2 | no |
| MAH002-BLD-188 | 80.181935, 28.966989 | 32.5 | 13.2 | 4~ | tube | flat | yes | 4.4 | no |
| MAH002-BLD-189 | 80.181665, 28.967174 | 53.8 | 13.2 | 4~ | tube | gabled | yes | 6.4 | no |
| MAH002-BLD-190 | 80.180467, 28.967569 | 21.7 | 9.9 | 3~ | tube | flat | no | 19 | no |
| MAH002-BLD-191 | 80.182062, 28.966918 | 70.9 | 16.5 | 5~ | tube | flat | no | 15.1 | no |
| MAH002-BLD-192 | 80.180686, 28.967557 | 15.4 | 13.2 | 4~ | tube | flat | no | 18.6 | no |
| MAH002-BLD-193 | 80.181726, 28.967169 | 34.9 | 9.9 | 3~ | tube | gabled | no | 10.8 | no |
| MAH002-BLD-194 | 80.181946, 28.967048 | 61.3 | 9.9 | 3~ | tube | flat | yes | 3.6 | no |
| MAH002-BLD-195 | 80.181801, 28.967174 | 31.1 | 16.5 | 5~ | tube | flat | yes | 3.1 | no |
| MAH002-BLD-196 | 80.182061, 28.967047 | 113.6 | 9.9 | 3~ | tube | gabled | no | 14.4 | no |
| MAH002-BLD-197 | 80.181943, 28.967166 | 92.3 | 13.2 | 4~ | tube | flat | yes | 4 | no |
| MAH002-BLD-198 | 80.182049, 28.967166 | 85.1 | 9.9 | 3~ | tube | flat | no | 10.4 | no |
| MAH002-BLD-199 | 80.18167, 28.967505 | 152.8 | 6.6 | 2~ | villa | flat | no | 4.7 | no |
**Building summary (MAH-002, 199 buildings):** all 199 are kind `yes`
(the snapshot carries no shop/business tags — shop identity is
UNVERIFIED). Archetypes: tube 175, villa 13, generic 11. Roofs: flat
118, gabled 78, hipped 3. Heights 6.6–16.5 m (median 13.2 m), derived
levels 2–5 (median 4) — consistent with the imagery's 2–5 storey
shopfronts, but every height is heuristic (no measured data). 150 of
199 carry the shopfront signal and receive deep shopfront treatment.
The rectangle holds 490 buildings in total: 291 MAH-001 (disc) + 199
MAH-002.

---

## 4. Junction inventory (MAH002-JN-001 … MAH002-JN-024)

Junctions (segment-end degree ≥ 3) owned by MAH-002.

| ID | Lon, Lat | Degree | Roads |
|---|---|---|---|
| MAH002-JN-001 | 80.181951, 28.963567 | 4 | residential, आँखा अस्पताल मार्ग, सडक १ |
| MAH002-JN-002 | 80.182053, 28.965092 | 4 | अस्पताल रोड, सडक १ |
| MAH002-JN-003 | 80.181538, 28.966697 | 4 | residential, सडक २ |
| MAH002-JN-004 | 80.181495, 28.96596 | 4 | residential, सडक २ |
| MAH002-JN-005 | 80.180272, 28.966758 | 4 | residential, सडक ४ |
| MAH002-JN-006 | 80.180942, 28.967364 | 4 | residential, सडक ३ |
| MAH002-JN-007 | 80.180926, 28.966744 | 4 | residential, सडक ३ |
| MAH002-JN-008 | 80.179961, 28.966786 | 4 | residential |
| MAH002-JN-009 | 80.179703, 28.967415 | 4 | residential, एअरपोर्ट सडक, सडक ५ |
| MAH002-JN-010 | 80.181672, 28.963562 | 3 | path, आँखा अस्पताल मार्ग |
| MAH002-JN-011 | 80.181747, 28.965101 | 3 | residential, अस्पताल रोड |
| MAH002-JN-012 | 80.181795, 28.965951 | 3 | residential |
| MAH002-JN-013 | 80.18135, 28.963581 | 3 | आँखा अस्पताल मार्ग, सडक २ |
| MAH002-JN-014 | 80.181575, 28.967326 | 3 | residential, सडक २ |
| MAH002-JN-015 | 80.181264, 28.967345 | 3 | residential |
| MAH002-JN-016 | 80.181216, 28.966721 | 3 | residential |
| MAH002-JN-017 | 80.18187, 28.967312 | 3 | residential |
| MAH002-JN-018 | 80.181844, 28.966688 | 3 | residential |
| MAH002-JN-019 | 80.180326, 28.967378 | 3 | residential, सडक ४ |
| MAH002-JN-020 | 80.180009, 28.967396 | 3 | residential |
| MAH002-JN-021 | 80.179666, 28.96681 | 3 | residential, सडक ५ |
| MAH002-JN-022 | 80.179998, 28.963684 | 3 | आँखा अस्पताल मार्ग, सडक ४ |
| MAH002-JN-023 | 80.180578, 28.963628 | 3 | आँखा अस्पताल मार्ग, सडक ३ |
| MAH002-JN-024 | 80.180787, 28.963614 | 3 | residential, आँखा अस्पताल मार्ग |
---

## 5. Tree inventory (MAH002-TR-001 … MAH002-TR-017)

Real OSM tree positions owned by MAH-002. No trees are invented; the
grid is densely built and carries few mapped trees.

| ID | Lon, Lat |
|---|---|
| MAH002-TR-001 | 80.179939, 28.96382 |
| MAH002-TR-002 | 80.179618, 28.96657 |
| MAH002-TR-003 | 80.181789, 28.965696 |
| MAH002-TR-004 | 80.180275, 28.966719 |
| MAH002-TR-005 | 80.180202, 28.966736 |
| MAH002-TR-006 | 80.180926, 28.963706 |
| MAH002-TR-007 | 80.18126, 28.963701 |
| MAH002-TR-008 | 80.181065, 28.96744 |
| MAH002-TR-009 | 80.181119, 28.96744 |
| MAH002-TR-010 | 80.181151, 28.96752 |
| MAH002-TR-011 | 80.181358, 28.967531 |
| MAH002-TR-012 | 80.18178, 28.967386 |
| MAH002-TR-013 | 80.181703, 28.96743 |
| MAH002-TR-014 | 80.181826, 28.967424 |
| MAH002-TR-015 | 80.181981, 28.967431 |
| MAH002-TR-016 | 80.181837, 28.967523 |
| MAH002-TR-017 | 80.182071, 28.967482 |
---

## 6. POIs, areas, utilities

**POIs:** the snapshot carries 2 POIs total. One is owned by MAH-002:

| POI | Kind | Lon, Lat | Owner |
|---|---|---|---|
| Madann Chowk (`ofm/poi/11840/6813/2`) | attraction | 80.179601, 28.967518 | MAH-002 |

This is a snapshot data point near the grid's NW corner. It is **not**
the imagery's "Madan Chowk" (~1.4 km NW) and not "Mama Bhanja Chowk"
(~1.3 km SE) — recorded as-is from the data, identity UNVERIFIED. The
other snapshot POI (Central Park, 80.17818, 28.963205) is outside both
areas (west of the rectangle).

**Areas:** none owned by MAH-002 in the snapshot (no park/grass/plaza
polygons inside the rectangle outside the disc).

**Utilities:** no utility features are carried as data (poles, wires,
transformers are placed by rule along real roads — see the QC report).
No bridges or waterways exist inside the rectangle (nearest waterway
is outside the snapshot bbox; both bridge-flagged snapshot roads are
>900 m away — nothing invented).

---

## 7. Boundary-ownership record vs MAH-001

**Rule:** a point is MAH-001-owned inside the 150 m disc, MAH-002-owned
inside the rectangle outside the disc, outside otherwise. Buildings by
centroid; roads by 1 m centreline sampling. The two predicates are
disjoint by construction (`inMarketLanes` = in-rect ∧ ¬in-disc) and a
test sweeps the whole grid asserting no point is owned by both.

### 7.1 Roads crossing the disc boundary (11)

Owner runs are metres along the centreline from the first vertex; the
split point is where the centreline crosses the 150 m disc boundary.

| ID | Name | MAH-001 m | MAH-002 m | Owner runs |
|---|---|---|---|---|
| MAH002-RD-004 | सडक २ | 79.4 | 92 | MAH-001 0–79.4 m; MAH-002 79.4–171.4 m |
| MAH002-RD-020 | सडक ३ | 37.9 | 43.9 | MAH-002 0–43.9 m; MAH-001 43.9–81.8 m |
| MAH002-RD-021 | सडक ५ | 40.6 | 38.6 | MAH-001 0–40.6 m; MAH-002 40.6–79.2 m |
| MAH002-RD-030 | सडक ३ | 141.4 | 29.8 | MAH-001 0–141.4 m; MAH-002 141.4–171.2 m |
| MAH002-RD-032 | — | 51.5 | 29.7 | MAH-002 0–29.7 m; MAH-001 29.7–81.2 m |
| MAH002-RD-038 | सडक ४ | 51.8 | 25.9 | MAH-001 0–51.8 m; MAH-002 51.8–77.7 m |
| MAH002-RD-045 | सडक ४ | 151.3 | 15.9 | MAH-002 0–15.9 m; MAH-001 15.9–167.2 m |
| MAH002-RD-047 | सडक २ | 78.7 | 13.9 | MAH-002 0–13.9 m; MAH-001 13.9–92.7 m |
| MAH002-RD-049 | सडक ५ | 56.8 | 12.8 | outside 0–13.8 m; MAH-002 13.8–26.6 m; MAH-001 26.6–83.4 m |
| MAH002-RD-051 | — | 20.4 | 10.7 | MAH-001 0–20.4 m; MAH-002 20.4–31 m |
| MAH002-RD-053 | अस्पताल रोड | 22.5 | 6.9 | MAH-002 0–6.9 m; MAH-001 6.9–29.4 m |
The four N–S lanes सडक २–५ each cross the disc (two runs each, except
one सडक ५ segment with three runs where the road clips the disc edge
twice). अस्पताल रोड crosses once (MAH002-RD-053). Treatment follows
ownership per point/segment, with two documented exceptions where the
engine bands whole roads by midpoint (pole spacing and kerb bike rows
on disc-crossing roads keep their pre-MAH-002 treatment — see the QC
report).

### 7.2 Buildings whose footprint straddles the disc boundary (33)

Owned by centroid. 15 are MAH-002 assets; 18 are MAH-001 assets
(listed for completeness, not MAH002-BLD).

| ID | Source ID | Lon, Lat (centroid) | Centroid owner |
|---|---|---|---|
| MAH002-BLD-001 | overture/945ae8c1-ac32-423c-92f5-aad18522ece0 | 80.179448, 28.966387 | MAH-002 |
| MAH002-BLD-002 | overture/5f8bf5d1-3ea0-470b-a1ec-63de9b948b4d | 80.181214, 28.964198 | MAH-002 |
| MAH002-BLD-003 | overture/f43eeaab-60f3-48f7-a17b-90975583bd96 | 80.181656, 28.9649 | MAH-002 |
| MAH002-BLD-004 | overture/35fd83ce-088e-47eb-a7b8-9d40d774bc56 | 80.181315, 28.966071 | MAH-002 |
| MAH002-BLD-005 | overture/4bf243ef-ab74-4c11-8ac4-751cb2105982 | 80.18114, 28.964128 | MAH-002 |
| MAH002-BLD-006 | overture/4ed875a4-89cc-4687-9321-aec99356604f | 80.180768, 28.963922 | MAH-002 |
| MAH002-BLD-007 | overture/40575344-82a9-42dc-8c30-82fa75b588f2 | 80.180951, 28.96635 | MAH-002 |
| MAH002-BLD-008 | overture/5404c622-246d-4ffc-a5cc-38c301c6e1c8 | 80.180123, 28.963794 | MAH-002 |
| MAH002-BLD-010 | overture/06230012-858e-4728-b5c2-58159995fe80 | 80.180733, 28.966461 | MAH-002 |
| MAH002-BLD-011 | overture/b1f082f4-b7f8-4562-9040-64caee666886 | 80.181066, 28.966315 | MAH-002 |
| MAH002-BLD-012 | overture/7c0304c5-03ec-4737-8ea4-2051df267598 | 80.181633, 28.965665 | MAH-002 |
| MAH002-BLD-013 | overture/48171cbc-12cd-40e3-96bf-4f7ca86146b1 | 80.181586, 28.964576 | MAH-002 |
| MAH002-BLD-014 | overture/fad8f884-9897-41ee-ab7c-06c651ad54bf | 80.181683, 28.965575 | MAH-002 |
| MAH002-BLD-019 | overture/aedfadd9-f1e0-4010-b910-18095971dcde | 80.181635, 28.965745 | MAH-002 |
| MAH002-BLD-020 | overture/0ea4fd71-0f12-42de-a1a5-8ff703d57a35 | 80.181565, 28.964484 | MAH-002 |
| (MAH-001 asset) | overture/7ce5854f-adc5-46fd-850c-45131589de1b | 80.179785, 28.963889 | MAH-001 |
| (MAH-001 asset) | overture/9064fa01-a476-43be-a5ed-c93fd0c1cc39 | 80.181641, 28.965458 | MAH-001 |
| (MAH-001 asset) | overture/a0b97dc6-30dc-48a9-ac85-1123853b6d4e | 80.181596, 28.9652 | MAH-001 |
| (MAH-001 asset) | overture/f9365c03-fec5-45f6-b1db-26e1a2e0ab8c | 80.180883, 28.96404 | MAH-001 |
| (MAH-001 asset) | overture/5dd9d385-b48d-48f0-ac3a-8426a5ed98c9 | 80.181554, 28.964661 | MAH-001 |
| (MAH-001 asset) | overture/9071414e-b98f-4cf3-a62b-139b43e3e326 | 80.181657, 28.96499 | MAH-001 |
| (MAH-001 asset) | overture/4594ecd9-123c-4def-bc70-d72ce755bc26 | 80.179545, 28.963931 | MAH-001 |
| (MAH-001 asset) | overture/c535bef2-f34f-48f8-82e8-5a1b5cfc39d4 | 80.180094, 28.966499 | MAH-001 |
| (MAH-001 asset) | overture/abec129d-eeda-479f-bf87-f20f96030aaf | 80.179797, 28.96648 | MAH-001 |
| (MAH-001 asset) | overture/11c1aa74-5605-49b0-aebc-98d383c193ed | 80.181049, 28.966216 | MAH-001 |
| (MAH-001 asset) | overture/816c60df-552e-4ffc-a117-83c135756a40 | 80.181567, 28.964737 | MAH-001 |
| (MAH-001 asset) | overture/2a115e69-98be-464f-8430-2898e163116a | 80.180759, 28.966355 | MAH-001 |
| (MAH-001 asset) | overture/6fba345c-7ddb-4bb6-bac0-7d92daa555cf | 80.180507, 28.963867 | MAH-001 |
| (MAH-001 asset) | overture/6b7c4f4d-519f-4fad-8fc4-edf8f60b2d0b | 80.181573, 28.965582 | MAH-001 |
| (MAH-001 asset) | overture/fa253f67-870d-41b1-890d-5097df1797bc | 80.181047, 28.964117 | MAH-001 |
| (MAH-001 asset) | overture/8f312d5d-b0af-4b2b-8288-1e47fd402263 | 80.180812, 28.963987 | MAH-001 |
| (MAH-001 asset) | overture/10198fa3-3984-4e24-9945-918e2e20abbb | 80.180449, 28.966489 | MAH-001 |
| (MAH-001 asset) | overture/363d0518-c3f2-4e49-b469-12b15b40a0bd | 80.181206, 28.964272 | MAH-001 |
---

## 8. Neighbouring areas and shared-boundary notes

- **Inside:** MAH-001 (bazaar disc) — shared boundary is the 150 m
  circle; §7 is the ownership record. Road/ground shader masks fade
  across it (bazaar mask fades out over the last 35 m inside the disc;
  lanes mask fades in from 5 m inside to 20 m outside the disc edge),
  so the seam is a blend, not a hard line.
- **North:** Airport Rd corridor (AREA-007 NH01 corridor is further
  north; the airport road itself is the grid's edge).
- **East:** Street-1 continues south as Shalghadi Rd toward the
  hospital side (AREA-004 Mahakali Hospital is ~1.4 km NE).
- **South:** unnamed southern road; residential fabric continues south
  (AREA-009) — building density does **not** drop at the boundary in
  the data, only the regular lane pattern ends.
- **West:** Street Number 5; the MINI MARKET (physical form
  UNVERIFIED) sits west of it, outside the grid. Central Park
  (AREA-002) is ~250 m SW of the rectangle's SW corner.
- **Data edge:** the snapshot bbox (south 28.9604, west 80.1739, north
  28.9676, east 80.1821) cuts the rectangle's east side: Street-1's
  northern half and everything east of x ≈ 400 m is absent from the
  snapshot and exists only in the streamed world. The zone derivation
  and all zone-gated code run identically on streamed data (same road
  names), so the streamed world gets the full grid.

---

## 9. Camera waypoints (for future flythrough use)

Derived from data by the inventory tool. No new camera system — these
are coordinates for the existing walk/fly modes.

| ID | Kind | Lon, Lat | Height m | Note |
|---|---|---|---|---|
| MAH002-CAM-01 | aerial | 80.180805, 28.965535 | 220 | Grid centre (inside the MAH-001 disc), looking down over the full 5-lane grid. |
| MAH002-CAM-02 | aerial | 80.179814, 28.967217 | 90 | NW corner oblique (Street Number 5 × Airport Rd) looking SE down the lanes. |
| MAH002-CAM-03 | aerial | 80.181797, 28.963854 | 90 | SE corner oblique (Street-1 × southern road) looking NW over the grid. |
| MAH002-CAM-04 | street | 80.182053, 28.965092 | 1.7 | Street level on सडक १ (Street-1) at its northernmost snapshot vertex, walk third-person south down the lane. |
| MAH002-CAM-05 | street | 80.181747, 28.965101 | 1.7 | Street level on अस्पताल रोड (probable RAM SHAH PATH-2 spine), walk third-person east toward Hospital Link. |
| MAH002-CAM-06 | street | 80.181951, 28.963567 | 2.5 | Junction MAH002-JN-001 (degree 4: residential, आँखा अस्पताल मार्ग, सडक १). |

---

## 10. People and vehicles in the zone (engine evidence)

Computed with the app's own traffic formulas over the snapshot (the
inventory tool reproduces `traffic.ts` boost/want logic):

- Walkable length in zone: **2,350 m**; expected pedestrians at peak
  profile: **≈133** in the zone.
- Drivable length in zone: **2,184 m**; expected vehicles: moto ≈211,
  tempu ≈95, bicycle ≈28, car ≈14, truck ≈3.5, bus 0 (residential
  lanes carry no bus mix).
- Headless build of the full snapshot (agent clone, after this round):
  walkers by current position — disc 70, **lanes zone 90**, outside
  145 (total 478); vehicles total 734. Before this round (no zone in
  Traffic): lanes 48. The zone is populated, not empty.
- Building frontage distance (footprint vertex → nearest road
  centreline) for zone buildings: min 0, p25 3.8 m, median 5.4 m, p75
  7.6 m, max 34.6 m — walkers keep to the footpath line
  (width/2 + 0.3…0.9 m ≈ 3.6–4.2 m on 6.6 m lanes), inside the
  frontage for the median building.
- People are the existing rigged/instanced humans: adult proportions,
  two skin tones, varied everyday clothing (bazaar palette on zone
  paths), feet on ground, riders on motos/tempos/bicycles. Per the
  standing rule they stay as real humans as far as the engine allows;
  none were removed or abstracted.

---

## 11. Sources, confidence, unresolved uncertainty

**Sources**
- Snapshot: `public/snapshots/bhimdatta.json` (OSM + Overture-derived,
  bundled; 1,825 buildings, 182 roads, 721 trees, 2 POIs in bbox).
- Imagery study 2026-11-30: Google Maps satellite 17–19z, Google Earth
  1/17/2025, Street View Sep 2024 (boundary corners, lane pattern,
  spine, shopfront character).
- `GOOGLE-EARTH-CATALOGUE-2026-11-29.md` (street furniture, poles,
  gates, kerbs observed at ground level).

**Confidence**
- Lane pattern, names (सडक १–५ ↔ Street-1…5), bounds: **high**
  (imagery + data agree).
- Zone rectangle: **medium** (derived from data centrelines; ±25–50 m
  vs. imagery corners — see §1.2 honesty note).
- Building footprints/positions: **high** (data). Heights/floors:
  **low** (all heuristic; levels derived).
- अस्पताल रोड = RAM SHAH PATH-2 spine: **probable, unverified**.
- आँखा अस्पताल मार्ग = southern boundary road: **probable,
  unverified**.

**UNVERIFIED (recorded, not invented)**
- Local names of the 2 unnamed internal E–W roads (Vg Fitness/Kumari
  Bank road; Oasis Montessori road) and of the southern boundary road.
- RAM SHAH PATH / BHANU PATH label referents on the Airport Rd
  corridor.
- "Galli No. 4" / "Galli No. 5" as road names (business names
  reference them; no road carries them in data or imagery labels).
- Exact lane widths (imagery estimates ~5–6 m carriageway; snapshot
  says 6.6 m for every road including the spine — the spine's true
  ~9–11 m width is not in the data, so the rendered spine is narrower
  than reality).
- One-way rules on any lane.
- MINI MARKET physical form (west of Street Number 5, outside grid).
- Building heights beyond heuristic samples; shop/business identities
  (snapshot buildings are untagged).
- Any change after Sep 2024 / Jan 2025 imagery.
- Street-1's northern half geometry in the snapshot (absent from
  snapshot; present in streamed OSM).
