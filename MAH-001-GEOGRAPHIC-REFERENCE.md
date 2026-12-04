# MAH-001 — Central Mahendranagar Bazaar: Geographic Reference

**Area:** MAH-001, Central Mahendranagar Bazaar (first area of the 20-area
Mahendranagar reconstruction project; deepens AREA-001 from
`AREA-PROGRESS.md`). **Status:** see `MAH-001-QC-REPORT.md`.
**Generated:** 2026-11-30 by `tools/mah001-inventory.ts` from the bundled
snapshot `public/snapshots/bhimdatta.json` (created 2026-11-28, source
"OSM + Overture"), using the exact app pipeline
(`clipCityToBBox` → `LocalProjection` → `bazaarCentre`). Regenerate with:

```
npx tsx tools/mah001-inventory.ts > inventory.json
```

Nothing in this document is invented. Every coordinate, road, building and
tree below comes from the dataset; anything the data cannot establish is
labelled **UNVERIFIED** or recorded as absent.

## 1. Boundary definition

The MAH-001 boundary is the bazaar band computed by `src/scene/bazaar.ts`:
a 150 m radius disc around the bazaar core centre. The centre is **computed
from the data, never hardcoded**: candidates are marketplace POIs (none in
this snapshot) or vertices of galli-named roads (सडक २–५ / Street-N /
Galli), scored by building count inside 150 m, then refined to the centroid
of the buildings in the winning disc. The band is only accepted when at
least 120 buildings fall inside it (291 do).

| Item | Value |
|---|---|
| Centre (WGS84) | **80.180141 E, 28.965177 N** |
| Centre (world XZ, snapshot frame) | 208.73, −130.49 |
| Radius | 150 m |
| Circle north extreme | 80.180141, 28.966531 |
| Circle south extreme | 80.180141, 28.963824 |
| Circle east extreme | 80.181680, 28.965177 |
| Circle west extreme | 80.178603, 28.965177 |
| Northernmost band feature | lat 28.966499 |
| Southernmost band feature | lat 28.963867 |
| Easternmost band feature | lon 80.181657 |
| Westernmost band feature | lon 80.178624 |
| Snapshot bbox | south 28.9604, west 80.1739, north 28.9676, east 80.1821 |

**Boundary evidence and its limits**

- The named galli roads inside the band are सडक २ (Sadak 2), सडक ३, सडक ४,
  सडक ५ and अस्पताल रोड (Hospital Road) — 5 named streets among 34 road
  segments. The galli grid plus the surrounding wall-to-wall tube-house
  blocks define the bazaar core in the data (catalogue: "tight grid,
  blocks ~30–50 m, almost no setback, continuous shopfronts").
- The disc boundary is a **working reconstruction boundary**, not a legal
  or municipal boundary. Whether the real bazaar's commercial extent
  matches the 150 m disc exactly is **UNVERIFIED** — no boundary polygon
  exists in OSM/Overture for "Mahendranagar Bazaar", and none is invented
  here. The disc is what the engine uses for band-gated detail.
- Band membership for buildings in this inventory uses the vertex-average
  centroid of the outer ring (the same rule `bazaarCentre` uses). The
  engine's shopfront signal uses the min-area-rectangle centre instead;
  the two can differ by a few metres for irregular footprints, so a
  building at the disc edge may be inventoried here but not shop-treated
  in the engine, or vice versa. Both rules are documented; neither is
  hidden.

## 2. Road inventory (MAH001-RD-001 … MAH001-RD-034)

34 road segments intersect the band; 1,981.7 m of road lies inside it.
All are class `residential`, width 6.6 m, 2 lanes, no `surface` tag in the
snapshot (surface is therefore **UNVERIFIED** per segment; the engine
infers paved/dirt from class and width — see `roads.ts`). No bridges,
tunnels or layers occur in the band. 15 of the 34 segments cross the
boundary (listed in §7).

| ID | Name | Class | Width (m) | Lanes | Surface | Length (m) | In band (m) | Crosses boundary | Source ID |
|---|---|---|---|---|---|---|---|---|---|
| MAH001-RD-001 | सडक ४ | residential | 6.6 | 2 | — | 167.2 | 151.3 | yes | overture/c9155510-f5d6-4785-8bfd-0287540aeebb/0/11841/6813 |
| MAH001-RD-002 | सडक ३ | residential | 6.6 | 2 | — | 171.2 | 141.4 | yes | overture/e884f0bc-010b-4579-8174-c45d2efe4921/0/11841/6813 |
| MAH001-RD-003 | सडक ४ | residential | 6.6 | 2 | — | 96.9 | 96.9 | no | overture/bb33cf4e-70f3-4315-af22-d0ae60c1a3cb/0/11841/6813 |
| MAH001-RD-004 | — | residential | 6.6 | 2 | — | 94.4 | 94.4 | no | overture/21ffbf07-7721-418c-991d-ed6556e5a925/0/11841/6813 |
| MAH001-RD-005 | सडक ३ | residential | 6.6 | 2 | — | 94.3 | 94.3 | no | overture/699a9a4e-bb3b-4950-becb-daa9b70872c8/0/11841/6813 |
| MAH001-RD-006 | — | residential | 6.6 | 2 | — | 93.3 | 93.3 | no | overture/7c9e00ad-306e-49b7-b56b-bbf30802e71f/0/11841/6813 |
| MAH001-RD-007 | सडक ५ | residential | 6.6 | 2 | — | 81.4 | 81.4 | no | overture/fdfb612a-3cc2-477b-8431-7586c915717c/0/11841/6813 |
| MAH001-RD-008 | सडक २ | residential | 6.6 | 2 | — | 171.4 | 79.4 | yes | overture/b05f17e4-f72c-47a0-9477-7cedd6a8fc47/0/11841/6813 |
| MAH001-RD-009 | सडक २ | residential | 6.6 | 2 | — | 92.7 | 78.7 | yes | overture/5f166349-9ff2-46cc-9b9f-19cd36452473/0/11841/6813 |
| MAH001-RD-010 | — | residential | 6.6 | 2 | — | 69.8 | 69.8 | no | overture/62cb36cc-c6de-4398-9224-008b3d0d7513/0/11841/6813 |
| MAH001-RD-011 | सडक ५ | residential | 6.6 | 2 | — | 69.5 | 69.5 | no | overture/c5ff1fde-5683-4867-94ab-a7168b585118/0/11841/6813 |
| MAH001-RD-012 | — | residential | 6.6 | 2 | — | 157.6 | 67.8 | yes | overture/ec814778-b7c4-41ac-998d-7cdee7289a5a/0/11841/6813 |
| MAH001-RD-013 | — | residential | 6.6 | 2 | — | 65.7 | 65.7 | no | overture/5f3b3618-9123-4da5-ba6e-797fdc2a2beb/0/11841/6813 |
| MAH001-RD-014 | अस्पताल रोड | residential | 6.6 | 2 | — | 64.4 | 64.4 | no | overture/a4eb335a-1d1d-48d0-8a80-8b72123b282d/0/11841/6813 |
| MAH001-RD-015 | — | residential | 6.6 | 2 | — | 132 | 60.6 | yes | overture/3144944d-e39e-44a6-9140-e1e05455050c/0/11841/6813 |
| MAH001-RD-016 | सडक ५ | residential | 6.6 | 2 | — | 83.4 | 56.8 | yes | overture/6673dc39-c636-4503-aa3a-233eeb4fd64a/0/11841/6813 |
| MAH001-RD-017 | सडक ४ | residential | 6.6 | 2 | — | 77.7 | 51.8 | yes | overture/19435dfe-89fe-404b-8cee-d55d7035f3a2/0/11841/6813 |
| MAH001-RD-018 | — | residential | 6.6 | 2 | — | 81.2 | 51.5 | yes | overture/d34b051b-178a-4cad-bcf9-66a685e2b805/0/11841/6813 |
| MAH001-RD-019 | — | residential | 6.6 | 2 | — | 173.5 | 48.9 | yes | overture/998073d2-a079-4a19-b5df-f0b95389386c/0/11841/6813 |
| MAH001-RD-020 | — | residential | 6.6 | 2 | — | 136.3 | 42.8 | yes | overture/83b738eb-3cd3-4889-bd77-4d12e26b2d4e/0/11841/6813 |
| MAH001-RD-021 | सडक ५ | residential | 6.6 | 2 | — | 79.2 | 40.6 | yes | overture/d1283c39-87f4-401a-ae7e-596de35b4431/0/11841/6813 |
| MAH001-RD-022 | सडक ३ | residential | 6.6 | 2 | — | 81.8 | 37.9 | yes | overture/c575ef89-6b89-4852-a616-45be127f457b/0/11841/6813 |
| MAH001-RD-023 | — | residential | 6.6 | 2 | — | 33.5 | 33.5 | no | overture/7c4d3542-d293-47c5-8c21-89b29e2129c0/0/11841/6813 |
| MAH001-RD-024 | अस्पताल रोड | residential | 6.6 | 2 | — | 33 | 33 | no | overture/9b845ca3-6d51-4ad2-9e5b-79e773da2649/0/11841/6813 |
| MAH001-RD-025 | — | residential | 6.6 | 2 | — | 31.9 | 31.9 | no | overture/36d8f214-81b9-4d36-b4f6-409a8fe2f0bb/0/11841/6813 |
| MAH001-RD-026 | अस्पताल रोड | residential | 6.6 | 2 | — | 30.4 | 30.4 | no | overture/a1ac384d-46c7-4da4-870a-3f0ed42115ce/0/11841/6813 |
| MAH001-RD-027 | — | residential | 6.6 | 2 | — | 29.6 | 29.6 | no | overture/ad6defdf-4867-4327-816b-55b6346f8ca6/0/11841/6813 |
| MAH001-RD-028 | — | residential | 6.6 | 2 | — | 28.8 | 28.8 | no | overture/871b2eeb-24d2-40f0-ad5e-dfaf30e847e8/0/11841/6813 |
| MAH001-RD-029 | अस्पताल रोड | residential | 6.6 | 2 | — | 28.3 | 28.3 | no | overture/1bb694ad-4047-413e-9507-4599849d96d2/0/11841/6813 |
| MAH001-RD-030 | अस्पताल रोड | residential | 6.6 | 2 | — | 28.3 | 28.3 | no | overture/7e8fe4c9-190c-471b-8594-1200fff87fee/0/11841/6813 |
| MAH001-RD-031 | — | residential | 6.6 | 2 | — | 28.3 | 28.3 | no | overture/8ba9de2b-af99-4eb8-8127-e558ccddf849/0/11841/6813 |
| MAH001-RD-032 | सडक ५ | residential | 6.6 | 2 | — | 27.5 | 27.5 | no | overture/e1ebe2a8-2b87-400d-8a97-a34bc9350b8f/0/11841/6813 |
| MAH001-RD-033 | अस्पताल रोड | residential | 6.6 | 2 | — | 29.4 | 22.5 | yes | overture/8ef626c9-8bc6-4e4e-8d95-685f2246dacf/0/11841/6813 |
| MAH001-RD-034 | — | residential | 6.6 | 2 | — | 31 | 20.4 | yes | overture/87cfa1e1-ce87-462a-9205-6c59a4428c13/0/11841/6813 |

## 3. Building inventory (MAH001-BLD-001 … MAH001-BLD-291)

291 buildings have their centroid inside the band. Ordered by distance
from the band centre. Levels marked `*` are derived from height ÷ 3.3 m
(the dataset carries no `levels` field for these buildings).

**Dataset facts that bound what can be claimed:**

- Every band building is untagged (`kind: "yes"`) — the snapshot carries
  **no shop names, no business types, no retail tags** inside MAH-001.
  Which of these buildings are shops is therefore **UNVERIFIED** per
  building; the engine treats wall-to-wall tube houses fronting a street
  (front edge ≤ 10 m from a road centreline) as shopfronts, following the
  catalogue evidence that the bazaar gallis are continuous shopfronts.
  160 of the 291 meet that signal (259 are tube archetype by rectangle
  centre; 23 villa, 9 generic by centroid count).
- Heights: 290 of 291 are **heuristic** (estimated by the data pipeline,
  not measured); 1 is OSM-sourced. Height range 6.6–16.5 m, median
  13.2 m. The catalogue describes the bazaar as 2–4 storeys; the
  heuristic assigns up to 5 levels (85 buildings) — treat upper-floor
  counts as **low confidence**.
- Roofs: 182 flat, 102 gabled, 7 hipped (from data). Roof colours come
  from the satellite palette (royal-blue tin ~40%, flat concrete ~30%,
  rust/terracotta ~15%, silver ~10% — catalogue).

| ID | Lon | Lat | Footprint (m²) | Height (m) | Levels | Archetype | Roof | Height source | Dist from centre (m) | Source ID |
|---|---|---|---|---|---|---|---|---|---|---|
| MAH001-BLD-001 | 80.180092 | 28.96522 | 36.5 | 13.2 | 4* | tube | flat | heuristic | 6.7 | overture/e27e9371-9207-4724-bce4-b37069b4db4c |
| MAH001-BLD-002 | 80.17999 | 28.965234 | 42.4 | 13.2 | 4* | tube | flat | heuristic | 16 | overture/1149bb5c-4f95-41f3-b61f-1f78dbcc24c5 |
| MAH001-BLD-003 | 80.180012 | 28.965289 | 110.2 | 13.2 | 4* | tube | flat | heuristic | 17.7 | overture/57cd36a8-e5f5-4454-a4e9-1cfb51743c3b |
| MAH001-BLD-004 | 80.18035 | 28.965253 | 124.7 | 16.5 | 5* | tube | gabled | heuristic | 22 | overture/fb3c894d-1a6c-4379-8fdc-135e5cb702b4 |
| MAH001-BLD-005 | 80.179976 | 28.965039 | 305 | 9.9 | 3* | villa | hipped | heuristic | 22.3 | overture/8f38200e-1922-434d-aa58-26c20600f421 |
| MAH001-BLD-006 | 80.18001 | 28.965367 | 127.2 | 9.9 | 3* | tube | gabled | heuristic | 24.6 | overture/c33f2f72-8196-487f-8a89-a58841e97010 |
| MAH001-BLD-007 | 80.180275 | 28.964979 | 85.1 | 9.9 | 3* | tube | gabled | heuristic | 25.5 | overture/7347ae82-234f-424f-8e26-1ef729d23197 |
| MAH001-BLD-008 | 80.1804 | 28.965041 | 40.1 | 13.2 | 4* | tube | flat | heuristic | 29.5 | overture/0c2d9e76-5ed6-45e1-9d10-aafb6f4dd992 |
| MAH001-BLD-009 | 80.180285 | 28.965412 | 9.6 | 13.2 | 4* | tube | flat | heuristic | 29.6 | overture/c816c5c5-35b8-45c7-956b-07d06a66f6f0 |
| MAH001-BLD-010 | 80.180318 | 28.965412 | 7.4 | 16.5 | 5* | tube | flat | heuristic | 31.2 | overture/e7731a7f-5e89-4b93-a442-6424740bb03b |
| MAH001-BLD-011 | 80.180024 | 28.965442 | 116.5 | 13.2 | 4* | tube | gabled | heuristic | 31.5 | overture/8f53b26f-c5d5-43a9-b6a0-0cacb5b7a7de |
| MAH001-BLD-012 | 80.179995 | 28.964917 | 113.4 | 13.2 | 4* | tube | flat | heuristic | 32.2 | overture/fba9ea2c-6064-4f16-810e-3c49fbe9a0e8 |
| MAH001-BLD-013 | 80.180353 | 28.965407 | 5 | 9.9 | 3* | tube | gabled | heuristic | 32.7 | overture/27a00952-a6cf-4a61-8535-2658150ac199 |
| MAH001-BLD-014 | 80.18032 | 28.96492 | 11.4 | 9.9 | 3* | tube | gabled | heuristic | 33.4 | overture/61109619-d623-4053-8d11-4caf4764cba8 |
| MAH001-BLD-015 | 80.180386 | 28.965407 | 5.8 | 13.2 | 4* | tube | flat | heuristic | 34.8 | overture/7cb6a378-3d1f-4be6-a464-a2be631c3bcf |
| MAH001-BLD-016 | 80.180111 | 28.965498 | 24.5 | 9.9 | 3* | tube | flat | heuristic | 35.7 | overture/7b457bd5-5dcd-4946-ae7b-72e47c5101ef |
| MAH001-BLD-017 | 80.180414 | 28.965407 | 5 | 16.5 | 5* | tube | flat | heuristic | 36.8 | overture/33f761e6-d8ce-48d7-882c-b15728489805 |
| MAH001-BLD-018 | 80.180397 | 28.964933 | 65.7 | 9.9 | 3* | tube | flat | heuristic | 36.8 | overture/10a35eb3-8b73-4798-bdd9-97f845ea6df1 |
| MAH001-BLD-019 | 80.179766 | 28.965263 | 66.3 | 16.5 | 5* | tube | gabled | heuristic | 37.8 | overture/ef87ea1d-5ea5-4966-8951-40e91e4fff66 |
| MAH001-BLD-020 | 80.180284 | 28.964855 | 136.7 | 9.9 | 3* | tube | gabled | heuristic | 38.3 | overture/82cfcf03-86c1-44a6-bce0-6e841ad2a5d2 |
| MAH001-BLD-021 | 80.179997 | 28.965505 | 72.4 | 13.2 | 4* | tube | gabled | heuristic | 39 | overture/b1120c0d-b2b0-46d4-9f70-8c19c7539530 |
| MAH001-BLD-022 | 80.180541 | 28.965237 | 14.4 | 16.5 | 5* | tube | flat | heuristic | 39.4 | overture/5dbe7967-ede6-419d-965b-dfbf53b659a8 |
| MAH001-BLD-023 | 80.179781 | 28.965351 | 92.2 | 16.5 | 5* | tube | gabled | heuristic | 40.1 | overture/fc006521-8f5a-471a-ad91-31fbfa57a707 |
| MAH001-BLD-024 | 80.180548 | 28.965072 | 52.2 | 13.2 | 4* | tube | flat | heuristic | 41.3 | overture/4c896e94-bd24-4f4b-bfc2-9ef87e3137ba |
| MAH001-BLD-025 | 80.179962 | 28.964839 | 128.5 | 9.9 | 3* | tube | flat | heuristic | 41.4 | overture/18b84afc-afa6-4643-bc62-9085aac488ef |
| MAH001-BLD-026 | 80.180401 | 28.965489 | 185.6 | 13.2 | 4* | tube | flat | heuristic | 42.7 | overture/2c895a1d-c65a-4aaa-b67c-a457ac4b89b1 |
| MAH001-BLD-027 | 80.180036 | 28.965566 | 119.9 | 13.2 | 4* | tube | gabled | heuristic | 44.3 | overture/c185ba93-0b8b-4399-9655-9628f39cb2a6 |
| MAH001-BLD-028 | 80.179695 | 28.965066 | 183.9 | 13.2 | 4* | tube | gabled | heuristic | 45.2 | overture/52ca7b85-9ac8-4a2f-909c-e5d062936f7c |
| MAH001-BLD-029 | 80.180256 | 28.96478 | 51.5 | 9.9 | 3* | tube | gabled | heuristic | 45.4 | overture/d7913c9b-0a9b-40e6-b5b0-c149c8b04998 |
| MAH001-BLD-030 | 80.179675 | 28.965278 | 47.4 | 9.9 | 3* | tube | gabled | heuristic | 46.8 | overture/76b4c4c6-bd34-4b6e-a91c-ab8f8fbee5cd |
| MAH001-BLD-031 | 80.179978 | 28.964774 | 68.7 | 13.2 | 4* | tube | flat | heuristic | 47.5 | overture/d9a7f81f-480f-41ec-8670-2fc8ca894c8e |
| MAH001-BLD-032 | 80.179738 | 28.964934 | 34.9 | 9.9 | 3* | tube | flat | heuristic | 47.7 | overture/18828964-7b56-4310-8110-989938b1669d |
| MAH001-BLD-033 | 80.180467 | 28.964843 | 15.2 | 16.5 | 5* | tube | flat | heuristic | 48.8 | overture/93ab8f62-e92c-4db0-acc6-0d4983899f11 |
| MAH001-BLD-034 | 80.180647 | 28.965242 | 13 | 13.2 | 4* | tube | flat | heuristic | 49.8 | overture/c0b25396-ada1-42c9-b625-2d84cfa21145 |
| MAH001-BLD-035 | 80.179746 | 28.965463 | 191 | 9.9 | 3* | tube | gabled | heuristic | 49.9 | overture/726238a1-abbb-43f0-82bb-365d6de57397 |
| MAH001-BLD-036 | 80.179666 | 28.965357 | 93.4 | 16.5 | 5* | tube | gabled | heuristic | 50.5 | overture/70824fd1-461b-47cf-9d2f-655e3d849299 |
| MAH001-BLD-037 | 80.180538 | 28.96548 | 13.2 | 13.2 | 4* | tube | flat | heuristic | 51.1 | overture/d1e43daf-f3c4-463f-a2d7-ced9673d6d3d |
| MAH001-BLD-038 | 80.180031 | 28.965634 | 104.6 | 16.5 | 5* | tube | gabled | heuristic | 51.8 | overture/040a4bff-4c96-476c-8333-d2c955e286b4 |
| MAH001-BLD-039 | 80.180613 | 28.964923 | 210.4 | 9.9 | 3* | generic | flat | heuristic | 53.9 | overture/38d09e29-6d2c-44ee-8962-09335c73b9f4 |
| MAH001-BLD-040 | 80.179623 | 28.964998 | 41.4 | 13.2 | 4* | tube | gabled | heuristic | 54.3 | overture/d60b3bd7-775a-4f34-b013-ce28025cac42 |
| MAH001-BLD-041 | 80.180296 | 28.964706 | 142.4 | 9.9 | 3* | tube | gabled | heuristic | 54.4 | overture/cfc606c4-9dff-4127-a03d-016fa6f08212 |
| MAH001-BLD-042 | 80.18069 | 28.965038 | 207.1 | 9.9 | 3* | villa | hipped | heuristic | 55.7 | overture/f7bdcf87-a319-4e0b-97fa-97036b97acf2 |
| MAH001-BLD-043 | 80.179631 | 28.964928 | 95.7 | 9.9 | 3* | tube | flat | heuristic | 56.9 | overture/6ab88436-e30f-4b92-ae5c-4a03b2521988 |
| MAH001-BLD-044 | 80.179757 | 28.965573 | 221.2 | 6.6 | 2* | generic | hipped | heuristic | 57.7 | overture/7f6e0e51-2287-4299-bcc1-d14e2936dd04 |
| MAH001-BLD-045 | 80.18032 | 28.965684 | 88.2 | 9.9 | 3* | tube | flat | heuristic | 58.7 | overture/dba3b0cc-8b6b-42f9-b6d2-70eb898b7a0f |
| MAH001-BLD-046 | 80.179943 | 28.964671 | 120.6 | 13.2 | 4* | tube | flat | heuristic | 59.4 | overture/12192a94-e47d-4d06-a59f-6d4e7b6d423b |
| MAH001-BLD-047 | 80.180709 | 28.965376 | 21.8 | 16.5 | 5* | tube | flat | heuristic | 59.5 | overture/ccd314b3-df1f-4095-be2d-a06a5e3d2719 |
| MAH001-BLD-048 | 80.180605 | 28.964827 | 127.3 | 13.2 | 4* | tube | flat | heuristic | 59.6 | overture/122ce421-4f58-43ca-8130-0f634949a9f0 |
| MAH001-BLD-049 | 80.180629 | 28.96551 | 51.8 | 9.9 | 3* | tube | flat | heuristic | 60.1 | overture/035f2110-0518-41d7-8beb-5d2a2618d137 |
| MAH001-BLD-050 | 80.180045 | 28.965719 | 171.4 | 9.9 | 3* | tube | gabled | heuristic | 60.7 | overture/817cdcf6-22e9-4c55-9321-56ffb08fc945 |
| MAH001-BLD-051 | 80.180309 | 28.964618 | 148.8 | 16.5 | 5* | tube | flat | heuristic | 64.1 | overture/2cdac277-2742-401b-b2a9-d436bad765e0 |
| MAH001-BLD-052 | 80.18061 | 28.96559 | 64.3 | 16.5 | 5* | tube | gabled | heuristic | 64.6 | overture/5124c143-8e1e-4b1b-9d1b-8fba65a05bfa |
| MAH001-BLD-053 | 80.180727 | 28.965463 | 38.1 | 13.2 | 4* | tube | flat | heuristic | 65.3 | overture/01d51b02-4c54-4f91-ba33-17e7602e75ec |
| MAH001-BLD-054 | 80.180587 | 28.964735 | 192.8 | 16.5 | 5* | tube | flat | heuristic | 65.5 | overture/2a925419-fabb-4b3b-a4d9-6f6b08dc0afd |
| MAH001-BLD-055 | 80.179985 | 28.964595 | 72 | 9.9 | 3* | tube | flat | heuristic | 66.4 | overture/a23e5cf0-3c10-452f-bd36-52ac9b3e05fe |
| MAH001-BLD-056 | 80.180441 | 28.965728 | 60.5 | 16.5 | 5* | tube | gabled | heuristic | 67.7 | overture/ed99f974-854d-4a33-b03f-74f18e5c55f0 |
| MAH001-BLD-057 | 80.179745 | 28.965686 | 234.1 | 9.9 | 3* | generic | gabled | heuristic | 68.3 | overture/96cc8e09-f973-4261-84ab-bd436c95f47b |
| MAH001-BLD-058 | 80.1801 | 28.965817 | 65.5 | 16.5 | 5* | tube | flat | heuristic | 71 | overture/4245c1cc-11d9-4051-8f7b-242fcf408710 |
| MAH001-BLD-059 | 80.180709 | 28.965583 | 107.7 | 9.9 | 3* | tube | flat | heuristic | 71.3 | overture/09f389f2-882c-49c6-abd5-af019be0409e |
| MAH001-BLD-060 | 80.180361 | 28.965799 | 79.9 | 9.9 | 3* | tube | flat | heuristic | 72.1 | overture/b6dac6c3-44b4-48e7-8456-68627676a62c |
| MAH001-BLD-061 | 80.179426 | 28.965364 | 153.3 | 6.6 | 2* | villa | flat | heuristic | 72.7 | overture/e96ee348-bfd8-4177-bfd5-72f0d5bc28b5 |
| MAH001-BLD-062 | 80.179648 | 28.96468 | 124.1 | 16.5 | 5* | tube | gabled | heuristic | 73.1 | overture/2a9a577b-c4f1-4706-ab4a-78a0280a01f0 |
| MAH001-BLD-063 | 80.180589 | 28.965712 | 39.1 | 13.2 | 4* | tube | gabled | heuristic | 73.5 | overture/06307452-a17f-461e-bf72-72fc5da26fcb |
| MAH001-BLD-064 | 80.179929 | 28.964531 | 111.2 | 13.2 | 4* | tube | flat | heuristic | 74.6 | overture/513d46e0-761b-4739-8e73-12233a367bd0 |
| MAH001-BLD-065 | 80.180575 | 28.96462 | 106.6 | 16.5 | 5* | tube | flat | heuristic | 74.8 | overture/2673f516-2b2c-41d5-aafc-1fb8dba12784 |
| MAH001-BLD-066 | 80.180281 | 28.964503 | 178.3 | 16.5 | 5* | tube | flat | heuristic | 76 | overture/4b7088f8-2541-4730-9867-14111de0efb0 |
| MAH001-BLD-067 | 80.180328 | 28.96585 | 31.8 | 9.9 | 3* | tube | flat | heuristic | 76.7 | overture/0279d6f9-e967-498a-a989-b25b6533662b |
| MAH001-BLD-068 | 80.180932 | 28.965228 | 87.3 | 16.5 | 5* | tube | gabled | heuristic | 77.3 | overture/b87e285d-b8a2-428e-b464-a1a81b2d1d9a |
| MAH001-BLD-069 | 80.179347 | 28.965144 | 123.2 | 16.5 | 5* | tube | flat | heuristic | 77.6 | overture/1ddec58e-7cd6-4e7d-9a57-8017d7b333a5 |
| MAH001-BLD-070 | 80.179757 | 28.965793 | 191.6 | 9.9 | 3* | tube | gabled | heuristic | 77.8 | overture/50ab1500-48f8-49e9-ac18-f47fa695b292 |
| MAH001-BLD-071 | 80.179344 | 28.965064 | 134.4 | 9.9 | 3* | tube | gabled | heuristic | 78.7 | overture/ec1c5a10-8b9f-4b5d-9ca2-9c11194a8f98 |
| MAH001-BLD-072 | 80.180685 | 28.965705 | 65 | 9.9 | 3* | tube | gabled | heuristic | 78.9 | overture/b4d2346c-feb6-4615-a8af-57aeecd917a7 |
| MAH001-BLD-073 | 80.180409 | 28.96585 | 16.6 | 13.2 | 4* | tube | flat | heuristic | 79 | overture/486552a6-3107-488a-8c7a-4530908c0ec4 |
| MAH001-BLD-074 | 80.180473 | 28.965841 | 27.4 | 16.5 | 5* | tube | flat | heuristic | 80.3 | overture/f1e822ee-0c06-4e0a-9b05-1870ab9ba89b |
| MAH001-BLD-075 | 80.179344 | 28.964981 | 197.7 | 16.5 | 5* | tube | gabled | heuristic | 80.8 | overture/af9c2363-4e20-4190-9b0e-18ca253cfd51 |
| MAH001-BLD-076 | 80.179345 | 28.965404 | 80.7 | 9.9 | 3* | tube | flat | heuristic | 81.6 | overture/42c3942e-219d-4aae-840d-3cd598f7aa5d |
| MAH001-BLD-077 | 80.180956 | 28.964989 | 248.1 | 9.9 | 3* | villa | gabled | heuristic | 82.1 | overture/cdf2de77-20da-47ac-b76c-7a0cbf7d17a7 |
| MAH001-BLD-078 | 80.179631 | 28.964588 | 136.1 | 16.5 | 5* | tube | flat | heuristic | 82.1 | overture/00ac9839-8531-4e3e-8874-cabed111a0c3 |
| MAH001-BLD-079 | 80.180889 | 28.964833 | 82.2 | 13.2 | 4* | tube | flat | heuristic | 82.2 | overture/1ade2020-96ba-42e7-a089-0aa1ea70a1f9 |
| MAH001-BLD-080 | 80.179922 | 28.964449 | 163.1 | 13.2 | 4* | tube | gabled | heuristic | 83.5 | overture/54cdbb86-68d8-415a-be5c-c4a1049e1024 |
| MAH001-BLD-081 | 80.179301 | 28.965326 | 55.6 | 13.2 | 4* | tube | flat | heuristic | 83.6 | overture/57246e18-b3c0-4b48-8f76-f26c5ca62754 |
| MAH001-BLD-082 | 80.180865 | 28.964764 | 56.4 | 9.9 | 3* | tube | flat | heuristic | 84.1 | overture/7cf185d1-e933-4b28-8cea-459159868e5e |
| MAH001-BLD-083 | 80.180441 | 28.96589 | 35.5 | 13.2 | 4* | tube | flat | heuristic | 84.2 | overture/bc2fad66-ebf6-4b0e-b7e2-624b2da75331 |
| MAH001-BLD-084 | 80.180993 | 28.965308 | 111.7 | 16.5 | 5* | tube | flat | heuristic | 84.2 | overture/167caf8f-a4f0-4c3b-95d1-8db1c68fb568 |
| MAH001-BLD-085 | 80.180065 | 28.965936 | 271.2 | 9.9 | 3* | villa | flat | heuristic | 84.4 | overture/d0e545bb-dda7-4ad3-b9bc-f880e4535487 |
| MAH001-BLD-086 | 80.179764 | 28.965866 | 79.5 | 16.5 | 5* | tube | flat | heuristic | 84.8 | overture/1edc0fcc-3491-4f2f-830e-ce7de037f0f3 |
| MAH001-BLD-087 | 80.180623 | 28.965815 | 42.3 | 9.9 | 3* | tube | gabled | heuristic | 84.8 | overture/9b739768-aaa8-4460-a3e5-665a538ded6b |
| MAH001-BLD-088 | 80.180988 | 28.965367 | 115.7 | 16.5 | 5* | tube | flat | heuristic | 85.1 | overture/819f8623-1341-413e-97a2-85b7401f459c |
| MAH001-BLD-089 | 80.179335 | 28.965475 | 65.2 | 16.5 | 5* | tube | flat | heuristic | 85.3 | overture/9063ec9d-e185-416f-89ff-91289e6f91d3 |
| MAH001-BLD-090 | 80.179337 | 28.96487 | 179 | 16.5 | 5* | tube | flat | heuristic | 85.5 | overture/b81ad47c-ae2f-4d2a-b12b-0a94e9b00c84 |
| MAH001-BLD-091 | 80.180564 | 28.964502 | 189.5 | 6.6 | 2* | villa | flat | heuristic | 85.5 | overture/0108a272-6b15-4d0f-ba1f-c055c087d78a |
| MAH001-BLD-092 | 80.179463 | 28.965668 | 60.9 | 13.2 | 4* | tube | gabled | heuristic | 85.6 | overture/1d79fc85-2947-4d10-94ce-cf1e77d9602e |
| MAH001-BLD-093 | 80.180988 | 28.965421 | 121.9 | 13.2 | 4* | tube | gabled | heuristic | 86.8 | overture/07bb67da-6bda-478d-9a61-a5767ccf2ac9 |
| MAH001-BLD-094 | 80.180963 | 28.965482 | 59.1 | 13.2 | 4* | tube | gabled | heuristic | 86.8 | overture/8de6f023-81a8-4ace-9fc8-d19c3a22e2dd |
| MAH001-BLD-095 | 80.179387 | 28.965595 | 218.4 | 13.2 | 4* | generic | flat | heuristic | 86.9 | overture/e995dd22-b49b-4e5d-9811-bd129c91d52e |
| MAH001-BLD-096 | 80.180226 | 28.964394 | 159.5 | 6.6 | 2* | villa | flat | heuristic | 87.2 | overture/23c154af-7c9d-4410-8f04-5e85a16f4a02 |
| MAH001-BLD-097 | 80.179368 | 28.964778 | 48.6 | 13.2 | 4* | tube | gabled | heuristic | 87.4 | overture/58a28af8-e1fb-4f6e-b0b5-c920d2762773 |
| MAH001-BLD-098 | 80.181041 | 28.965228 | 92.4 | 13.2 | 4* | tube | flat | heuristic | 87.9 | overture/3936f969-bab2-49e9-9068-12a26dab211e |
| MAH001-BLD-099 | 80.179836 | 28.965929 | 42.3 | 16.5 | 5* | tube | flat | heuristic | 88.4 | overture/ab6a7dd8-7954-4524-94f5-0ffa30a98d3a |
| MAH001-BLD-100 | 80.18035 | 28.96596 | 55.1 | 6.6 | 2 | tube | gabled | osm | 89.1 | overture/6b361a23-b2a5-43b5-8a66-74aedb0fe362 |
| MAH001-BLD-101 | 80.180446 | 28.965939 | 36.3 | 9.9 | 3* | tube | flat | heuristic | 89.5 | overture/d780dc0b-43c7-406e-8ae0-5c7dd6ff74ab |
| MAH001-BLD-102 | 80.179668 | 28.96448 | 61.4 | 13.2 | 4* | tube | flat | heuristic | 90 | overture/0b1e1f26-9180-4df0-b199-a4b78cca8667 |
| MAH001-BLD-103 | 80.180749 | 28.965801 | 65 | 13.2 | 4* | tube | flat | heuristic | 91 | overture/2b30b501-9dff-406d-a611-a872253abd7f |
| MAH001-BLD-104 | 80.179738 | 28.96592 | 54 | 13.2 | 4* | tube | flat | heuristic | 91.3 | overture/68f22141-0036-4d40-bc2c-cf404cdf0fe5 |
| MAH001-BLD-105 | 80.179765 | 28.964406 | 14.6 | 13.2 | 4* | tube | gabled | heuristic | 93.1 | overture/83736630-a268-4d44-b89b-1847303c2ff1 |
| MAH001-BLD-106 | 80.180516 | 28.964401 | 147.7 | 16.5 | 5* | tube | flat | heuristic | 93.5 | overture/98eaed14-6f9c-4767-b3df-d0bca1d620c6 |
| MAH001-BLD-107 | 80.179364 | 28.965672 | 33.7 | 9.9 | 3* | tube | gabled | heuristic | 93.5 | overture/6aa8d428-0163-46ae-b461-ed235533e248 |
| MAH001-BLD-108 | 80.181007 | 28.965542 | 131.8 | 9.9 | 3* | tube | flat | heuristic | 93.6 | overture/e0361b9e-8b65-4813-81cf-6253c3e54f0f |
| MAH001-BLD-109 | 80.179567 | 28.964494 | 53.9 | 9.9 | 3* | tube | gabled | heuristic | 94.3 | overture/108663d9-7499-43f5-86b8-160e74260812 |
| MAH001-BLD-110 | 80.18098 | 28.965613 | 114.1 | 16.5 | 5* | tube | flat | heuristic | 94.9 | overture/bf909860-735d-4f64-a333-7663f1caff13 |
| MAH001-BLD-111 | 80.179274 | 28.964782 | 46.1 | 16.5 | 5* | tube | gabled | heuristic | 95.2 | overture/def74a0e-9b85-410a-b5d0-ece7ae6ad99c |
| MAH001-BLD-112 | 80.179419 | 28.96576 | 144.3 | 16.5 | 5* | tube | flat | heuristic | 95.5 | overture/b490254f-2cac-4da8-9d7a-382173ff139f |
| MAH001-BLD-113 | 80.181015 | 28.964782 | 43.9 | 16.5 | 5* | tube | flat | heuristic | 95.7 | overture/4d278fe1-56c9-41bf-b08d-5bf5b69be9d5 |
| MAH001-BLD-114 | 80.181066 | 28.965479 | 36.5 | 9.9 | 3* | tube | flat | heuristic | 96.1 | overture/1d3afe7c-c174-4005-b81a-dda295002f85 |
| MAH001-BLD-115 | 80.179758 | 28.965977 | 40.4 | 9.9 | 3* | tube | gabled | heuristic | 96.2 | overture/ce056eb2-29da-48fa-89d9-965887d3957a |
| MAH001-BLD-116 | 80.180629 | 28.965932 | 103.6 | 9.9 | 3* | tube | gabled | heuristic | 96.2 | overture/63283336-e23c-4786-bca7-0c09079e10fa |
| MAH001-BLD-117 | 80.179168 | 28.965329 | 66.3 | 16.5 | 5* | tube | flat | heuristic | 96.4 | overture/b715ae21-d9db-4da9-b3dc-4ad393a9df67 |
| MAH001-BLD-118 | 80.179313 | 28.964697 | 160.9 | 16.5 | 5* | tube | gabled | heuristic | 96.7 | overture/2a335d6a-4c10-4ecd-aeb4-1ef28f81bec1 |
| MAH001-BLD-119 | 80.179923 | 28.964321 | 118 | 16.5 | 5* | tube | gabled | heuristic | 97.3 | overture/39a35113-60c6-410d-85d5-2b9457ac3088 |
| MAH001-BLD-120 | 80.18098 | 28.964688 | 33.3 | 9.9 | 3* | tube | flat | heuristic | 98.1 | overture/63a6fcb7-1b9e-45da-933a-83264df36364 |
| MAH001-BLD-121 | 80.18089 | 28.964582 | 46.5 | 9.9 | 3* | tube | gabled | heuristic | 98.4 | overture/12d71785-9afa-49ec-b6a2-209d72dce7d4 |
| MAH001-BLD-122 | 80.180727 | 28.965902 | 49.4 | 16.5 | 5* | tube | flat | heuristic | 98.5 | overture/0716c77f-2993-4c74-bc72-dfb8f03313d4 |
| MAH001-BLD-123 | 80.179691 | 28.965986 | 22.8 | 16.5 | 5* | tube | flat | heuristic | 99.8 | overture/c7675dc5-e66d-47ca-9842-b233f97a12f0 |
| MAH001-BLD-124 | 80.179568 | 28.964422 | 72.7 | 13.2 | 4* | tube | gabled | heuristic | 100.7 | overture/44aa3a2f-84bf-4a36-a744-5ad8da5f5d6d |
| MAH001-BLD-125 | 80.179111 | 28.965078 | 132.6 | 9.9 | 3* | tube | flat | heuristic | 101.1 | overture/57a39292-8cf7-41e2-8fb2-7f177b496eae |
| MAH001-BLD-126 | 80.180517 | 28.964323 | 101.8 | 9.9 | 3* | tube | flat | heuristic | 101.6 | overture/d90da238-f9a0-465a-a17a-ad7f238abae7 |
| MAH001-BLD-127 | 80.180971 | 28.964616 | 44.6 | 9.9 | 3* | tube | gabled | heuristic | 102 | overture/323b6a39-2b85-46c7-8727-a00acb2077c3 |
| MAH001-BLD-128 | 80.181007 | 28.965697 | 38.1 | 13.2 | 4* | tube | gabled | heuristic | 102.1 | overture/d0ef4a2e-5e12-44c9-8e7c-0776c6417a19 |
| MAH001-BLD-129 | 80.17912 | 28.965421 | 43.8 | 16.5 | 5* | tube | flat | heuristic | 103.2 | overture/5bdfffdc-6fdc-45dd-b1ff-620f215a4609 |
| MAH001-BLD-130 | 80.180116 | 28.96611 | 77.5 | 9.9 | 3* | tube | flat | heuristic | 103.4 | overture/e005b5ff-033e-4b07-bd9e-92822218528e |
| MAH001-BLD-131 | 80.181184 | 28.964976 | 56 | 13.2 | 4* | tube | flat | heuristic | 104 | overture/688eefa4-6329-4538-8f3e-46656034d249 |
| MAH001-BLD-132 | 80.179099 | 28.964965 | 40.5 | 13.2 | 4* | tube | gabled | heuristic | 104.3 | overture/b7bd5db8-4483-408b-9604-01f59d185f4d |
| MAH001-BLD-133 | 80.180019 | 28.966113 | 68.4 | 9.9 | 3* | tube | flat | heuristic | 104.4 | overture/2f636e62-03c0-47c8-89db-ad29d74f5446 |
| MAH001-BLD-134 | 80.180741 | 28.965961 | 51.8 | 9.9 | 3* | tube | gabled | heuristic | 104.6 | overture/547c93d5-2614-44fb-a4f6-5d18d596a85d |
| MAH001-BLD-135 | 80.179298 | 28.96459 | 176.7 | 9.9 | 3* | tube | gabled | heuristic | 104.8 | overture/a96bdfd1-81bf-4d7c-b2c7-71f8917b25cf |
| MAH001-BLD-136 | 80.179079 | 28.965328 | 62.9 | 13.2 | 4* | tube | flat | heuristic | 104.9 | overture/0e36ec4b-65b8-45eb-b69c-36ad892d4fa8 |
| MAH001-BLD-137 | 80.180876 | 28.96448 | 190.1 | 6.6 | 2* | villa | gabled | heuristic | 105.4 | overture/51319122-ec78-4ad2-b228-90b1a0bfcb40 |
| MAH001-BLD-138 | 80.179118 | 28.964869 | 104 | 16.5 | 5* | tube | gabled | heuristic | 105.4 | overture/cbdd5a94-06d5-4a91-ab72-a8a0c69793ae |
| MAH001-BLD-139 | 80.180251 | 28.964231 | 301.8 | 9.9 | 3* | generic | flat | heuristic | 105.4 | overture/57f0d62b-70c2-46a9-a48c-6d46832f02da |
| MAH001-BLD-140 | 80.18101 | 28.965769 | 113.4 | 13.2 | 4* | tube | gabled | heuristic | 107.1 | overture/55e8fb42-1572-4a09-8500-b81257ac36ef |
| MAH001-BLD-141 | 80.179624 | 28.964325 | 148.4 | 6.6 | 2* | villa | flat | heuristic | 107.1 | overture/12049f54-ac9c-442c-8ebb-7c15bcf6cefa |
| MAH001-BLD-142 | 80.181165 | 28.964812 | 30.1 | 16.5 | 5* | tube | flat | heuristic | 107.7 | overture/51ff51af-e21e-4200-bff6-bea5ef608876 |
| MAH001-BLD-143 | 80.179832 | 28.966113 | 49.7 | 16.5 | 5* | tube | flat | heuristic | 108 | overture/cdbae3eb-f130-43d8-839f-4805c1b1a7cc |
| MAH001-BLD-144 | 80.181061 | 28.964632 | 46.4 | 9.9 | 3* | tube | flat | heuristic | 108.1 | overture/198547ea-364c-400c-9580-888c1422d5b5 |
| MAH001-BLD-145 | 80.181251 | 28.965217 | 258.9 | 6.6 | 2* | villa | flat | heuristic | 108.2 | overture/237727db-3472-403f-b108-451b7ea308b4 |
| MAH001-BLD-146 | 80.181093 | 28.965688 | 42 | 16.5 | 5* | tube | gabled | heuristic | 108.6 | overture/91363399-54b0-403f-8afb-820d72752849 |
| MAH001-BLD-147 | 80.179135 | 28.965607 | 158.3 | 9.9 | 3* | villa | hipped | heuristic | 109.1 | overture/c3050ff0-5991-497d-a94d-4d369da20ff8 |
| MAH001-BLD-148 | 80.181255 | 28.965335 | 203.7 | 9.9 | 3* | generic | hipped | heuristic | 109.9 | overture/96cd2710-f983-43b3-9af5-109a7b08538b |
| MAH001-BLD-149 | 80.179913 | 28.964205 | 140.6 | 13.2 | 4* | tube | gabled | heuristic | 110.1 | overture/3f4c86da-3cd1-4c6c-b8cb-b14bf1b9b4c0 |
| MAH001-BLD-150 | 80.179129 | 28.964735 | 153.5 | 9.9 | 3* | villa | flat | heuristic | 110.2 | overture/c395c668-dfe5-428c-8ef0-71fb2ac9d59e |
| MAH001-BLD-151 | 80.181152 | 28.964727 | 49.5 | 9.9 | 3* | tube | flat | heuristic | 110.4 | overture/138924c3-89ab-4bc5-9129-296d51f1dcf6 |
| MAH001-BLD-152 | 80.179009 | 28.96513 | 79.9 | 13.2 | 4* | tube | gabled | heuristic | 110.6 | overture/4f54a3bf-9ef9-441b-a994-673375614c69 |
| MAH001-BLD-153 | 80.179433 | 28.964397 | 52.3 | 9.9 | 3* | tube | flat | heuristic | 110.7 | overture/4dd548bc-8220-400f-a551-4dabff7dddb9 |
| MAH001-BLD-154 | 80.179524 | 28.964332 | 52 | 16.5 | 5* | tube | flat | heuristic | 111.4 | overture/5837fed8-a2df-4979-92fc-742b80bc6c01 |
| MAH001-BLD-155 | 80.179728 | 28.966118 | 37.6 | 9.9 | 3* | tube | flat | heuristic | 111.7 | overture/dbf7ac4d-2f0d-4cdd-b561-e930d5f20f43 |
| MAH001-BLD-156 | 80.179431 | 28.96597 | 205.1 | 13.2 | 4* | generic | flat | heuristic | 111.8 | overture/7ee18be7-1b5f-4b2c-b03d-da8dd2dc651d |
| MAH001-BLD-157 | 80.180522 | 28.964224 | 161.3 | 13.2 | 4* | tube | gabled | heuristic | 112 | overture/04813008-f610-48e6-b78d-ebbcad84cddf |
| MAH001-BLD-158 | 80.179709 | 28.964239 | 72.8 | 16.5 | 5* | tube | flat | heuristic | 112.2 | overture/981df209-1090-42e9-b0a0-78edfbed4eb5 |
| MAH001-BLD-159 | 80.180087 | 28.966191 | 100 | 9.9 | 3* | tube | gabled | heuristic | 112.4 | overture/2c5d1eae-e310-45d5-a633-3cb1abb9b0e5 |
| MAH001-BLD-160 | 80.17899 | 28.965053 | 70.2 | 9.9 | 3* | tube | flat | heuristic | 113.1 | overture/f9e5cdf1-981d-421e-bcbf-64e1e170a0fe |
| MAH001-BLD-161 | 80.178995 | 28.964989 | 22.5 | 13.2 | 4* | tube | flat | heuristic | 113.7 | overture/598428ee-b525-4690-aa88-50cb0db09a1f |
| MAH001-BLD-162 | 80.180715 | 28.966071 | 186.2 | 13.2 | 4* | tube | gabled | heuristic | 113.7 | overture/db13855b-e255-4917-a1a2-dda5ebbb5716 |
| MAH001-BLD-163 | 80.181268 | 28.965449 | 287.4 | 9.9 | 3* | villa | flat | heuristic | 113.9 | overture/e352d344-a9c1-4763-b9ee-8b4d4195311a |
| MAH001-BLD-164 | 80.18087 | 28.964374 | 112.7 | 16.5 | 5* | tube | gabled | heuristic | 113.9 | overture/9a4c3ec1-c091-4436-be76-d8dbb2b4aefa |
| MAH001-BLD-165 | 80.17903 | 28.96486 | 31.6 | 16.5 | 5* | tube | flat | heuristic | 113.9 | overture/40c91271-2135-49bd-8cd7-b69d98a2b1fd |
| MAH001-BLD-166 | 80.179132 | 28.965696 | 66.3 | 13.2 | 4* | tube | flat | heuristic | 113.9 | overture/b59593dc-72de-42f1-8f82-5778dbf34888 |
| MAH001-BLD-167 | 80.181028 | 28.965851 | 207.8 | 9.9 | 3* | generic | flat | heuristic | 114.2 | overture/1c9aae91-095d-44cd-a1e7-d90cbf360f97 |
| MAH001-BLD-168 | 80.179628 | 28.964237 | 21.4 | 13.2 | 4* | tube | flat | heuristic | 115.6 | overture/d80fe3e9-af73-474c-843e-544dec365f07 |
| MAH001-BLD-169 | 80.179485 | 28.966047 | 20.6 | 16.5 | 5* | tube | flat | heuristic | 115.7 | overture/d5940b4d-6aba-44e0-89b1-9d234045963d |
| MAH001-BLD-170 | 80.179349 | 28.9644 | 35.6 | 13.2 | 4* | tube | flat | heuristic | 115.7 | overture/5d962fb4-9790-4038-83a8-7d6a8fb9f257 |
| MAH001-BLD-171 | 80.181212 | 28.96472 | 29.5 | 9.9 | 3* | tube | gabled | heuristic | 116 | overture/955efa57-4ca0-4fa0-94d6-7fa3abd83e44 |
| MAH001-BLD-172 | 80.181307 | 28.964966 | 97.5 | 13.2 | 4* | tube | gabled | heuristic | 116 | overture/97108a2d-a272-448f-926a-ef3c1495e484 |
| MAH001-BLD-173 | 80.180256 | 28.964132 | 63.5 | 9.9 | 3* | tube | flat | heuristic | 116.3 | overture/ba334271-35f2-4fcf-9433-2ee90c449a05 |
| MAH001-BLD-174 | 80.180971 | 28.965937 | 41 | 9.9 | 3* | tube | flat | heuristic | 116.7 | overture/d3998986-740b-4902-988d-84c8cc79263a |
| MAH001-BLD-175 | 80.17978 | 28.966181 | 76.8 | 16.5 | 5* | tube | flat | heuristic | 116.7 | overture/69a5a56e-4894-43b2-a253-3c5871e50abc |
| MAH001-BLD-176 | 80.18128 | 28.964837 | 174.6 | 9.9 | 3* | villa | flat | heuristic | 117.2 | overture/4c4f238e-52b3-4561-9f24-0b17a35fc74f |
| MAH001-BLD-177 | 80.180363 | 28.966223 | 32.5 | 16.5 | 5* | tube | flat | heuristic | 118 | overture/922f3cae-ab33-4e48-ba37-90c5938825f4 |
| MAH001-BLD-178 | 80.181149 | 28.964586 | 90.4 | 13.2 | 4* | tube | flat | heuristic | 118.1 | overture/f7863d19-9aba-4c70-90da-7e0dcb204356 |
| MAH001-BLD-179 | 80.180653 | 28.966144 | 25.6 | 16.5 | 5* | tube | gabled | heuristic | 118.1 | overture/ebc13605-ba38-4fd6-aaaf-b1b97b230a21 |
| MAH001-BLD-180 | 80.180464 | 28.964147 | 74.3 | 16.5 | 5* | tube | gabled | heuristic | 118.4 | overture/6d49ca77-fd56-4a1a-beee-eb508e16f7f7 |
| MAH001-BLD-181 | 80.179934 | 28.964123 | 96 | 13.2 | 4* | tube | flat | heuristic | 118.6 | overture/1e23b2cf-8eea-4943-b14e-8bfb6e2c5bc9 |
| MAH001-BLD-182 | 80.18046 | 28.966219 | 46.7 | 9.9 | 3* | tube | gabled | heuristic | 119.5 | overture/6e28d94c-a997-47e4-a846-8dbfcd968593 |
| MAH001-BLD-183 | 80.181286 | 28.965567 | 184.4 | 13.2 | 4* | tube | flat | heuristic | 119.6 | overture/280149ff-f038-4ac9-a33d-d3cb86010aa5 |
| MAH001-BLD-184 | 80.17955 | 28.96423 | 63.9 | 16.5 | 5* | tube | gabled | heuristic | 119.8 | overture/826f8f72-9338-4c9d-abc1-dcdf5b4e845e |
| MAH001-BLD-185 | 80.179812 | 28.964135 | 37.6 | 9.9 | 3* | tube | flat | heuristic | 120 | overture/1d120f43-4318-4771-99f0-9b9c7183112a |
| MAH001-BLD-186 | 80.179213 | 28.964456 | 43.9 | 9.9 | 3* | tube | gabled | heuristic | 120.8 | overture/8d660173-523f-49c7-8700-06be8fa80994 |
| MAH001-BLD-187 | 80.180859 | 28.964286 | 139.6 | 9.9 | 3* | tube | flat | heuristic | 121.1 | overture/7b75f095-edf9-4c97-9aff-2ea8777a3a2f |
| MAH001-BLD-188 | 80.17939 | 28.966047 | 60.2 | 13.2 | 4* | tube | gabled | heuristic | 121.1 | overture/3f040c6f-02be-4b08-adc6-168612475b27 |
| MAH001-BLD-189 | 80.180088 | 28.966269 | 60 | 9.9 | 3* | tube | gabled | heuristic | 121.1 | overture/67aa3427-38b4-4598-800f-be77800aaa68 |
| MAH001-BLD-190 | 80.178939 | 28.964891 | 38.1 | 13.2 | 4* | tube | gabled | heuristic | 121.4 | overture/db73c906-c0e1-4e41-a1ca-3e1c74d1bf52 |
| MAH001-BLD-191 | 80.178893 | 28.965126 | 51.9 | 13.2 | 4* | tube | gabled | heuristic | 121.8 | overture/fa076357-87cd-47fc-952b-98302a5ff637 |
| MAH001-BLD-192 | 80.178934 | 28.965482 | 137.9 | 9.9 | 3* | villa | flat | heuristic | 122.5 | overture/8d8f7502-35f4-49e1-ab1e-eeb88b9c2559 |
| MAH001-BLD-193 | 80.179773 | 28.966239 | 76.9 | 16.5 | 5* | tube | flat | heuristic | 123 | overture/42762825-d83b-4823-9acf-701bc8c2a0e2 |
| MAH001-BLD-194 | 80.180765 | 28.966145 | 35 | 16.5 | 5* | tube | flat | heuristic | 123.2 | overture/f255ba89-cdc3-4e9a-8963-2bd85ed0334d |
| MAH001-BLD-195 | 80.181232 | 28.965746 | 47.4 | 16.5 | 5* | tube | gabled | heuristic | 123.6 | overture/73a2601c-aa3c-40b2-b404-cf2e30b7142a |
| MAH001-BLD-196 | 80.180206 | 28.964062 | 138.4 | 16.5 | 5* | tube | flat | heuristic | 123.8 | overture/87bb2e28-8f82-424b-b798-985a13086755 |
| MAH001-BLD-197 | 80.181146 | 28.964475 | 38.2 | 9.9 | 3* | tube | flat | heuristic | 125.1 | overture/e1ee4f8e-1109-4269-94f1-918c83593714 |
| MAH001-BLD-198 | 80.179597 | 28.964152 | 94.5 | 16.5 | 5* | tube | flat | heuristic | 125.4 | overture/1e1fe47d-284e-4d8a-afe0-23fdbd67f5fc |
| MAH001-BLD-199 | 80.178993 | 28.964667 | 161.5 | 16.5 | 5* | tube | flat | heuristic | 125.4 | overture/d5c190fc-708a-403f-8702-50aead4cac0d |
| MAH001-BLD-200 | 80.178872 | 28.964977 | 76.6 | 13.2 | 4* | tube | flat | heuristic | 125.7 | overture/d0ac6792-8675-40b7-b2a2-63b614170b6b |
| MAH001-BLD-201 | 80.181114 | 28.965922 | 14.2 | 16.5 | 5* | tube | flat | heuristic | 125.7 | overture/dfaf7a03-d39a-42a0-94bf-9e7a25510c75 |
| MAH001-BLD-202 | 80.180794 | 28.964193 | 71.2 | 13.2 | 4* | tube | gabled | heuristic | 126.3 | overture/d296275d-3e30-43d9-adf1-44c9e4cfe7f0 |
| MAH001-BLD-203 | 80.179871 | 28.964063 | 27.9 | 16.5 | 5* | tube | flat | heuristic | 126.3 | overture/8c899ee2-51ef-49cd-8ffc-4e6126d86235 |
| MAH001-BLD-204 | 80.179277 | 28.964327 | 113.7 | 16.5 | 5* | tube | gabled | heuristic | 126.4 | overture/d127db9f-734a-4353-89f3-9864db7633c6 |
| MAH001-BLD-205 | 80.180723 | 28.9662 | 109.6 | 13.2 | 4* | tube | flat | heuristic | 126.7 | overture/00876638-7f72-4f4b-80fd-ec7030b12f5d |
| MAH001-BLD-206 | 80.181265 | 28.964591 | 122 | 6.6 | 2* | villa | flat | heuristic | 127.3 | overture/8d32826d-14b2-4a25-981a-f34522ea1db1 |
| MAH001-BLD-207 | 80.180124 | 28.966328 | 57.6 | 16.5 | 5* | tube | flat | heuristic | 127.5 | overture/e7e03d16-6c9d-45e2-a911-6883630e5e80 |
| MAH001-BLD-208 | 80.179457 | 28.966169 | 164.5 | 9.9 | 3* | tube | flat | heuristic | 128.6 | overture/791ae103-a283-4127-b00e-89c1095cdff8 |
| MAH001-BLD-209 | 80.180984 | 28.966072 | 67.8 | 16.5 | 5* | tube | flat | heuristic | 128.8 | overture/7d228158-d3b1-4fdd-a30b-f0e681355e48 |
| MAH001-BLD-210 | 80.179958 | 28.964022 | 66.7 | 9.9 | 3* | tube | flat | heuristic | 129.3 | overture/de25176a-c2e3-445a-ae51-3f2de941f823 |
| MAH001-BLD-211 | 80.178851 | 28.964866 | 17 | 13.2 | 4* | tube | flat | heuristic | 130.4 | overture/1ae8096a-f79c-4c79-bbea-ecaae82b956d |
| MAH001-BLD-212 | 80.180422 | 28.966329 | 156.5 | 13.2 | 4* | tube | flat | heuristic | 130.5 | overture/5a04947f-5f1f-481e-a1ca-9d859c4615d1 |
| MAH001-BLD-213 | 80.179768 | 28.966326 | 103.5 | 16.5 | 5* | tube | flat | heuristic | 132.5 | overture/e1a0b05e-0b65-40d6-8b5c-bcfccddf9c2b |
| MAH001-BLD-214 | 80.178971 | 28.964565 | 28.1 | 13.2 | 4* | tube | flat | heuristic | 132.7 | overture/ffae155d-77bf-4c40-88dc-30df92de053b |
| MAH001-BLD-215 | 80.178875 | 28.964738 | 20.4 | 16.5 | 5* | tube | gabled | heuristic | 132.8 | overture/f9cf59aa-99a7-4130-a4e8-a4d69f5e1fac |
| MAH001-BLD-216 | 80.181132 | 28.964355 | 42.1 | 13.2 | 4* | tube | gabled | heuristic | 132.8 | overture/c7e3bb5b-e216-4b3b-864c-fb3ebf52b0d3 |
| MAH001-BLD-217 | 80.181335 | 28.965755 | 40.8 | 16.5 | 5* | tube | gabled | heuristic | 132.8 | overture/f67f6f1a-6c3e-4ade-88f1-d9863e21ca56 |
| MAH001-BLD-218 | 80.181094 | 28.966039 | 27 | 16.5 | 5* | tube | gabled | heuristic | 133.2 | overture/9e5f9fe6-d73b-4edd-b4be-f0a8bdd224bf |
| MAH001-BLD-219 | 80.179572 | 28.964081 | 136.3 | 9.9 | 3* | tube | flat | heuristic | 133.6 | overture/40ccafa5-1c91-449c-aba5-0c0dd7690bd1 |
| MAH001-BLD-220 | 80.1813 | 28.965823 | 143.4 | 13.2 | 4* | tube | gabled | heuristic | 133.6 | overture/de512c82-a749-437d-ac30-f4afc2219001 |
| MAH001-BLD-221 | 80.180801 | 28.964119 | 93.9 | 9.9 | 3* | tube | flat | heuristic | 133.7 | overture/5bc5578d-36ca-4c76-b422-6227d059da28 |
| MAH001-BLD-222 | 80.181267 | 28.964487 | 71.6 | 13.2 | 4* | tube | flat | heuristic | 133.8 | overture/ac481c66-fb28-4bed-96a5-8e9490047080 |
| MAH001-BLD-223 | 80.181238 | 28.965904 | 60.6 | 13.2 | 4* | tube | gabled | heuristic | 133.8 | overture/7c031322-c4e0-4ffc-9652-9fc621ef3d9e |
| MAH001-BLD-224 | 80.180503 | 28.964013 | 192.6 | 9.9 | 3* | villa | flat | heuristic | 133.8 | overture/40a55874-89c3-4ed4-a164-97df97b7a106 |
| MAH001-BLD-225 | 80.179717 | 28.964028 | 43 | 13.2 | 4* | tube | flat | heuristic | 134 | overture/729d77ab-d145-4f85-9e3b-0a2d7c395cf0 |
| MAH001-BLD-226 | 80.180753 | 28.966265 | 70.5 | 9.9 | 3* | tube | flat | heuristic | 134.5 | overture/0f1d847f-6093-4bec-a04b-4a2ac64ad5a5 |
| MAH001-BLD-227 | 80.180134 | 28.963954 | 26.1 | 9.9 | 3* | tube | gabled | heuristic | 135.6 | overture/4385a9ab-257c-4c3a-b750-c51cf9771d45 |
| MAH001-BLD-228 | 80.180181 | 28.966402 | 37.2 | 9.9 | 3* | tube | flat | heuristic | 135.7 | overture/507d39ce-5128-4f24-9b5f-d47934729de1 |
| MAH001-BLD-229 | 80.179458 | 28.96625 | 123.7 | 16.5 | 5* | tube | flat | heuristic | 136.3 | overture/a494c973-cf70-44e5-b72c-e7d7e2540954 |
| MAH001-BLD-230 | 80.180114 | 28.966407 | 40.9 | 9.9 | 3* | tube | flat | heuristic | 136.4 | overture/bc4792e7-9c48-4499-9c73-d4e1d5a3c4c8 |
| MAH001-BLD-231 | 80.179266 | 28.964213 | 314.2 | 6.6 | 2* | villa | flat | heuristic | 136.7 | overture/50943999-0d51-4701-9f07-5bced3dc187c |
| MAH001-BLD-232 | 80.178783 | 28.96549 | 30.5 | 13.2 | 4* | tube | flat | heuristic | 136.8 | overture/2c0e4b01-c382-41a8-825d-1840590f01ae |
| MAH001-BLD-233 | 80.178738 | 28.965121 | 65.5 | 13.2 | 4* | tube | flat | heuristic | 137 | overture/6269cfaa-d8b4-40c2-9992-f3481a9da158 |
| MAH001-BLD-234 | 80.180245 | 28.963939 | 49.5 | 13.2 | 4* | tube | flat | heuristic | 137.7 | overture/81b81e4a-a10b-4e78-9193-69a2609be9b4 |
| MAH001-BLD-235 | 80.181538 | 28.964987 | 125.9 | 6.6 | 2* | villa | gabled | heuristic | 137.8 | overture/68d9ab02-3822-4d1a-a3a3-1864be03c441 |
| MAH001-BLD-236 | 80.179837 | 28.963961 | 54 | 9.9 | 3* | tube | flat | heuristic | 138.1 | overture/c2f53c43-9269-48e4-8646-ade3820712ca |
| MAH001-BLD-237 | 80.178923 | 28.965813 | 21.1 | 9.9 | 3* | tube | flat | heuristic | 138.1 | overture/12f1989b-d516-4617-a08d-18fe3121bb69 |
| MAH001-BLD-238 | 80.180647 | 28.966342 | 62.5 | 13.2 | 4* | tube | flat | heuristic | 138.2 | overture/9b400683-fe2e-4c81-b96a-c2ed269fa597 |
| MAH001-BLD-239 | 80.178738 | 28.96535 | 26.9 | 16.5 | 5* | tube | flat | heuristic | 138.2 | overture/8b196025-5ddc-4c03-95bf-4dbe44639f9d |
| MAH001-BLD-240 | 80.180036 | 28.966421 | 44.4 | 16.5 | 5* | tube | flat | heuristic | 138.3 | overture/bce8fe0a-b1d0-416c-816d-1e6667c7b140 |
| MAH001-BLD-241 | 80.18152 | 28.964883 | 99.4 | 9.9 | 3* | tube | flat | heuristic | 138.3 | overture/d4e10555-45c2-4350-9a4d-4b4fc48d6036 |
| MAH001-BLD-242 | 80.178732 | 28.965016 | 61.1 | 16.5 | 5* | tube | gabled | heuristic | 138.5 | overture/10b5c007-5a45-48eb-afe0-6ec20415a757 |
| MAH001-BLD-243 | 80.17874 | 28.965395 | 19.4 | 16.5 | 5* | tube | gabled | heuristic | 138.7 | overture/cfab36ee-7bce-4244-ad4e-91e5f43213ec |
| MAH001-BLD-244 | 80.179186 | 28.966113 | 198 | 6.6 | 2* | villa | hipped | heuristic | 139.4 | overture/47108d8e-be71-46a8-8b23-d0def4a30786 |
| MAH001-BLD-245 | 80.17963 | 28.964 | 36 | 13.2 | 4* | tube | flat | heuristic | 139.7 | overture/47bf2295-77fa-4f97-8413-1a5c2c1b339a |
| MAH001-BLD-246 | 80.18127 | 28.964398 | 98.3 | 13.2 | 4* | tube | flat | heuristic | 139.9 | overture/55c629d7-b5eb-4620-96da-cd7af48149fe |
| MAH001-BLD-247 | 80.179118 | 28.96429 | 182 | 13.2 | 4* | tube | flat | heuristic | 140.1 | overture/6ada0f98-aabe-49e8-9efa-9735e39330a0 |
| MAH001-BLD-248 | 80.179029 | 28.964377 | 75.3 | 13.2 | 4* | tube | flat | heuristic | 140.1 | overture/4ef7e5c1-7196-456c-9c13-799ffcb4717a |
| MAH001-BLD-249 | 80.180425 | 28.966418 | 149.7 | 9.9 | 3* | tube | flat | heuristic | 140.3 | overture/a19ca6b2-02d3-4b14-90f5-82844826683b |
| MAH001-BLD-250 | 80.179025 | 28.965979 | 644.4 | 13.2 | 4* | generic | flat | heuristic | 140.5 | overture/1df10980-0202-46cf-b303-513b79320fe9 |
| MAH001-BLD-251 | 80.178789 | 28.964736 | 25 | 16.5 | 5* | tube | flat | heuristic | 140.6 | overture/e03735c1-e689-4a75-971f-0ca3c3a86639 |
| MAH001-BLD-252 | 80.180379 | 28.963925 | 30.9 | 9.9 | 3* | tube | flat | heuristic | 140.8 | overture/b15bfab8-3fd3-4e0b-9787-6327bbf499af |
| MAH001-BLD-253 | 80.178832 | 28.964639 | 106.2 | 16.5 | 5* | tube | flat | heuristic | 140.9 | overture/95722035-1c35-4529-badc-30fbfc649b3b |
| MAH001-BLD-254 | 80.18112 | 28.966118 | 34.6 | 13.2 | 4* | tube | gabled | heuristic | 141.2 | overture/5da86f9c-67fe-4ad8-88f8-5ea8983b8b6c |
| MAH001-BLD-255 | 80.179481 | 28.966312 | 41.9 | 13.2 | 4* | tube | gabled | heuristic | 141.3 | overture/313a8d4d-4cc5-4b2d-a017-7acee967c537 |
| MAH001-BLD-256 | 80.181344 | 28.965897 | 87 | 13.2 | 4* | tube | flat | heuristic | 141.7 | overture/2f76cf7c-91fe-4fa4-ad89-325fdde36638 |
| MAH001-BLD-257 | 80.181596 | 28.9652 | 113.4 | 9.9 | 3* | tube | flat | heuristic | 141.8 | overture/a0b97dc6-30dc-48a9-ac85-1123853b6d4e |
| MAH001-BLD-258 | 80.180957 | 28.964118 | 58.6 | 13.2 | 4* | tube | gabled | heuristic | 141.8 | overture/ddd33bd4-feaa-4d48-b02b-8fe9ec31a82d |
| MAH001-BLD-259 | 80.178947 | 28.964446 | 30.8 | 9.9 | 3* | tube | flat | heuristic | 141.9 | overture/d847eb6d-5017-4e45-8eb4-49875d57b738 |
| MAH001-BLD-260 | 80.179528 | 28.964008 | 92.4 | 16.5 | 5* | tube | gabled | heuristic | 142.7 | overture/05bf733d-0b86-4d38-b1d1-05b00e854667 |
| MAH001-BLD-261 | 80.180759 | 28.966355 | 111.3 | 9.9 | 3* | tube | flat | heuristic | 143.7 | overture/2a115e69-98be-464f-8430-2898e163116a |
| MAH001-BLD-262 | 80.179884 | 28.963899 | 20.7 | 13.2 | 4* | tube | flat | heuristic | 143.9 | overture/11fa5568-337c-4aee-992d-a6c0fbede071 |
| MAH001-BLD-263 | 80.180202 | 28.963876 | 117.1 | 13.2 | 4* | tube | gabled | heuristic | 144.3 | overture/5324ac87-f30c-4a84-a8ec-c7d914a6b2ac |
| MAH001-BLD-264 | 80.181206 | 28.964272 | 135.9 | 9.9 | 3* | tube | flat | heuristic | 144.3 | overture/363d0518-c3f2-4e49-b469-12b15b40a0bd |
| MAH001-BLD-265 | 80.178841 | 28.965805 | 34.4 | 16.5 | 5* | tube | flat | heuristic | 144.6 | overture/3ab660d7-5051-4ac0-9a2b-58f7c7351a76 |
| MAH001-BLD-266 | 80.178708 | 28.965523 | 50.2 | 13.2 | 4* | tube | flat | heuristic | 144.9 | overture/1f32bf75-442b-494b-b885-beb6d921a6d8 |
| MAH001-BLD-267 | 80.181049 | 28.966216 | 160.4 | 13.2 | 4* | tube | gabled | heuristic | 145.2 | overture/11c1aa74-5605-49b0-aebc-98d383c193ed |
| MAH001-BLD-268 | 80.180883 | 28.96404 | 49.2 | 13.2 | 4* | tube | gabled | heuristic | 145.4 | overture/f9365c03-fec5-45f6-b1db-26e1a2e0ab8c |
| MAH001-BLD-269 | 80.181481 | 28.96459 | 34.9 | 13.2 | 4* | tube | flat | heuristic | 145.9 | overture/08782222-55d4-4a09-8cbf-b74377c95278 |
| MAH001-BLD-270 | 80.17927 | 28.964104 | 62.7 | 13.2 | 4* | tube | flat | heuristic | 146.2 | overture/f66d51aa-f619-4b58-9a7d-f171b04a5246 |
| MAH001-BLD-271 | 80.180094 | 28.966499 | 150.2 | 16.5 | 5* | tube | gabled | heuristic | 146.5 | overture/c535bef2-f34f-48f8-82e8-5a1b5cfc39d4 |
| MAH001-BLD-272 | 80.181573 | 28.965582 | 95.9 | 9.9 | 3* | tube | gabled | heuristic | 146.6 | overture/6b7c4f4d-519f-4fad-8fc4-edf8f60b2d0b |
| MAH001-BLD-273 | 80.179785 | 28.963889 | 87.6 | 9.9 | 3* | tube | flat | heuristic | 146.9 | overture/7ce5854f-adc5-46fd-850c-45131589de1b |
| MAH001-BLD-274 | 80.181047 | 28.964117 | 51.4 | 16.5 | 5* | tube | gabled | heuristic | 147 | overture/fa253f67-870d-41b1-890d-5097df1797bc |
| MAH001-BLD-275 | 80.178724 | 28.965631 | 21.8 | 13.2 | 4* | tube | flat | heuristic | 147 | overture/29ac8a93-6f46-4d4e-83c6-69c64156a862 |
| MAH001-BLD-276 | 80.180812 | 28.963987 | 70.9 | 9.9 | 3* | tube | flat | heuristic | 147.3 | overture/8f312d5d-b0af-4b2b-8288-1e47fd402263 |
| MAH001-BLD-277 | 80.181567 | 28.964737 | 148.3 | 13.2 | 4* | tube | flat | heuristic | 147.3 | overture/816c60df-552e-4ffc-a117-83c135756a40 |
| MAH001-BLD-278 | 80.178645 | 28.965377 | 31.3 | 13.2 | 4* | tube | flat | heuristic | 147.5 | overture/00978a69-ce1f-4d62-89be-70fb4f4616a2 |
| MAH001-BLD-279 | 80.178751 | 28.965712 | 46.3 | 9.9 | 3* | tube | gabled | heuristic | 147.9 | overture/3a0353ab-e8b6-4156-9b0d-9bb5732f7403 |
| MAH001-BLD-280 | 80.179073 | 28.966127 | 45.9 | 13.2 | 4* | tube | gabled | heuristic | 148.1 | overture/ba7dc396-a2f2-4938-90a8-2f6af062dafe |
| MAH001-BLD-281 | 80.178624 | 28.965119 | 42 | 16.5 | 5* | tube | flat | heuristic | 148.1 | overture/60036348-ab13-4e1d-ad72-fa00e467ff0c |
| MAH001-BLD-282 | 80.179797 | 28.96648 | 298.5 | 6.6 | 2* | villa | flat | heuristic | 148.2 | overture/abec129d-eeda-479f-bf87-f20f96030aaf |
| MAH001-BLD-283 | 80.180449 | 28.966489 | 127.2 | 16.5 | 5* | tube | gabled | heuristic | 148.4 | overture/10198fa3-3984-4e24-9945-918e2e20abbb |
| MAH001-BLD-284 | 80.17885 | 28.964463 | 35.6 | 13.2 | 4* | tube | gabled | heuristic | 148.7 | overture/c998b905-0680-4259-b349-03455e5e3dfc |
| MAH001-BLD-285 | 80.178624 | 28.965027 | 72.2 | 16.5 | 5* | tube | flat | heuristic | 148.9 | overture/ddc4bff7-a572-4c92-a628-0e057edf9e3c |
| MAH001-BLD-286 | 80.181554 | 28.964661 | 87.3 | 9.9 | 3* | tube | gabled | heuristic | 149.1 | overture/5dd9d385-b48d-48f0-ac3a-8426a5ed98c9 |
| MAH001-BLD-287 | 80.181657 | 28.96499 | 60.4 | 9.9 | 3* | tube | flat | heuristic | 149.2 | overture/9071414e-b98f-4cf3-a62b-139b43e3e326 |
| MAH001-BLD-288 | 80.181641 | 28.965458 | 286.9 | 9.9 | 3* | villa | hipped | heuristic | 149.4 | overture/9064fa01-a476-43be-a5ed-c93fd0c1cc39 |
| MAH001-BLD-289 | 80.180507 | 28.963867 | 136.4 | 6.6 | 2* | villa | flat | heuristic | 149.5 | overture/6fba345c-7ddb-4bb6-bac0-7d92daa555cf |
| MAH001-BLD-290 | 80.178921 | 28.964354 | 97.3 | 16.5 | 5* | tube | flat | heuristic | 149.9 | overture/c4efa466-1deb-495e-b553-6250f97aba84 |
| MAH001-BLD-291 | 80.179545 | 28.963931 | 143.9 | 16.5 | 5* | tube | flat | heuristic | 149.9 | overture/4594ecd9-123c-4def-bc70-d72ce755bc26 |

## 4. Junction inventory (MAH001-JN-001 … MAH001-JN-015)

15 junctions (segment-end degree ≥ 3, the same rule the engine uses for
speed breakers and crossing placement) lie inside the band. The busiest
are the अस्पताल रोड × सडक ४ and अस्पताल रोड × सडक ३ crossings.

| ID | Lon | Lat | Degree | Roads |
|---|---|---|---|---|
| MAH001-JN-001 | 80.180159 | 28.965186 | 4 | अस्पताल रोड, सडक ४ |
| MAH001-JN-002 | 80.180819 | 28.965158 | 4 | अस्पताल रोड, सडक ३ |
| MAH001-JN-003 | 80.180218 | 28.966059 | 4 | residential, सडक ४ |
| MAH001-JN-004 | 80.179923 | 28.966054 | 4 | residential |
| MAH001-JN-005 | 80.180889 | 28.966007 | 4 | residential, सडक ३ |
| MAH001-JN-006 | 80.179558 | 28.965223 | 4 | residential, अस्पताल रोड, सडक ५ |
| MAH001-JN-007 | 80.181447 | 28.965125 | 4 | अस्पताल रोड, सडक २ |
| MAH001-JN-008 | 80.179274 | 28.965871 | 4 | residential |
| MAH001-JN-009 | 80.179848 | 28.965205 | 3 | residential, अस्पताल रोड |
| MAH001-JN-010 | 80.181109 | 28.965144 | 3 | residential, अस्पताल रोड |
| MAH001-JN-011 | 80.181178 | 28.965984 | 3 | residential |
| MAH001-JN-012 | 80.179494 | 28.964491 | 3 | residential, सडक ५ |
| MAH001-JN-013 | 80.179231 | 28.965242 | 3 | residential |
| MAH001-JN-014 | 80.179617 | 28.965848 | 3 | residential, सडक ५ |
| MAH001-JN-015 | 80.179623 | 28.966096 | 3 | residential, सडक ५ |

## 5. Tree inventory (MAH001-TR-001 … MAH001-TR-014)

14 real OSM tree positions fall inside the band. Species are not tagged in the data — the engine renders generic Terai crowns (mango-type at ~35% of positions). Species per tree: **UNVERIFIED**.

| ID | Lon | Lat |
|---|---|---|
| MAH001-TR-001 | 80.180553 | 28.96555 |
| MAH001-TR-002 | 80.180811 | 28.965505 |
| MAH001-TR-003 | 80.18022 | 28.965856 |
| MAH001-TR-004 | 80.179482 | 28.964634 |
| MAH001-TR-005 | 80.178985 | 28.965302 |
| MAH001-TR-006 | 80.178932 | 28.964817 |
| MAH001-TR-007 | 80.178825 | 28.965322 |
| MAH001-TR-008 | 80.178859 | 28.965608 |
| MAH001-TR-009 | 80.181433 | 28.964729 |
| MAH001-TR-010 | 80.178881 | 28.965752 |
| MAH001-TR-011 | 80.181083 | 28.964196 |
| MAH001-TR-012 | 80.180012 | 28.963888 |
| MAH001-TR-013 | 80.178767 | 28.965768 |
| MAH001-TR-014 | 80.180055 | 28.963831 |

## 6. POIs, areas, waterways, utilities

**POIs inside the band: none in the snapshot.** The snapshot's only two
POIs sit outside MAH-001:

| POI | Kind | Lon | Lat | Distance from centre |
|---|---|---|---|---|
| Madann Chowk (`ofm/poi/11840/6813/2`) | attraction | 80.179601 | 28.967518 | 264.7 m (north) |
| Central Park (`manual/poi-central-park`) | park | 80.178180 | 28.963205 | 290.4 m (south-west) |

Consequences (data-limited, recorded honestly):

- No marketplace/cafe/restaurant POI anchors exist in the snapshot band,
  so cafe seating and POI-clustered vendor carts cannot anchor there in
  the snapshot world; vendor carts anchor to tube-house frontages
  instead. The streamed world carries live OSM tags and the same anchor
  logic covers it there.
- No area polygons (grass/park/forest/plaza) fall inside the band.
- **Waterways: none in the band.** The three snapshot waterways all lie
  east of the snapshot bbox (lon ≥ 80.1822); the nearest is 383 m from
  the band centre. No river, canal, bridge or culvert is reconstructed
  inside MAH-001 — correctly, per the data.
- **Utilities:** no power-line or pole positions exist in the source
  data. Poles/wires/transformers are placed by the engine along real
  road centrelines (denser inside the band, per the catalogue's
  "tangled overhead wires extremely prominent at ground level"). Their
  exact real positions are **UNVERIFIED**; their existence and density
  in the bazaar are catalogue-verified.
- Hand pumps: kept in the scene by explicit user instruction
  (2026-11-29), although the imagery catalogue did not observe them.
  Recorded here so the exception is never mistaken for ground truth.

## 7. Neighbouring areas and shared-boundary notes

- **AREA-002 Central Park + surroundings** is the nearest completed
  neighbour: park centre (star plaza) at 80.178232, 28.963059 —
  **299.6 m south-west** of the MAH-001 centre. The park's 120 m
  surroundings band and the MAH-001 disc do **not** overlap
  (299.6 m > 150 m + 120 m = 270 m; gap ≈ 30 m). No objects are shared
  between the two bands; the streets between them carry the standard
  (non-band) treatment.
- **15 of the 34 road segments cross the MAH-001 boundary** (marked
  "yes" in §2), including the सडक ४ and सडक २ through-segments and
  अस्पताल रोड. Roads, traffic and pedestrians continue across the
  boundary without a seam in the engine; only the band-gated detail
  density (shopfronts, wires, vendors, people density) steps down
  outside the disc. The step is gradual in effect because detail is
  per-building/per-path, not a hard wall.
- **Madann Chowk** (264.7 m north) is the nearest named place; the
  catalogue places the bazaar's densest blocks around Mama Bhanja
  Chowk. Whether Madann Chowk and Mama Bhanja Chowk are the same
  junction under different names is **UNVERIFIED** from the data on
  hand — the names are recorded as found, not merged.
- North of the band the snapshot bbox ends at lat 28.9676; the bus park
  (28.9719, 80.1790, AREA-003) and NH01 corridor lie beyond the snapshot
  and are covered by the streamed world, not this inventory.

## 8. Camera waypoints (for future flythrough use)

Derived from band data (centre, longest galli segment, busiest
junctions). Existing camera modes work in the band: walk
(first/third person), fly, helicopter, jet, tuk-tuk, bike, race, map;
day/golden-hour/night via the 24 h sun cycle. No new camera system was
built.

| ID | Kind | Lon | Lat | Height (m) | Note |
|---|---|---|---|---|---|
| MAH001-CAM-01 | aerial | 80.180141 | 28.965177 | 180 | Band centre, looking down/north over the galli grid |
| MAH001-CAM-02 | aerial | 80.181065 | 28.964365 | 90 | SE quadrant oblique toward centre (golden-hour approach) |
| MAH001-CAM-03 | street | 80.180159 | 28.965186 | 1.7 | Street level on सडक ४ (galli), walk third-person |
| MAH001-CAM-04 | street | 80.180159 | 28.965186 | 1.7 | End of सडक ४ segment, junction approach |
| MAH001-CAM-05 | street | 80.180819 | 28.965158 | 2.5 | Junction MAH001-JN-002 (degree 4: अस्पताल रोड, सडक ३) |
| MAH001-CAM-06 | aerial | 80.179013 | 28.965538 | 60 | West edge oblique toward centre (night approach over lit gallis) |

## 9. People and vehicles in the band (engine evidence)

Computed with the app's own traffic formulas over the real band paths
(1,981.8 m walkable / drivable road inside the band), at peak profile,
before the global caps (700 pedestrians / 2,400 vehicles desktop) and
hour-of-day scaling:

| Measure | Before MAH-001 deep pass | After |
|---|---|---|
| Pedestrian slots on band paths | ≈ 40 | **≈ 99** |
| Vehicles on band paths | ≈ 203 | **≈ 304** (moto 182, tempu 82, bicycle 24, car 12, truck 3, bus 0) |
| Rigged-cast street routes touching the band | 0 of 4 | **4 of 4** (band routes sorted first) |
| Pedestrian footpath line on 6.6 m gallis | 4.0–5.1 m from centreline | **3.6–4.2 m** (measured frontages: median 7.0 m, 25th pct 4.2 m) |

Standing rule (user, 2026-11-30): *"i know human isnt possible but you
need to keep them as real human"* — people stay in the scene and read as
real humans as far as this engine allows: adult proportions
(1.73 m base, head ≈ 1:6.7, height variation 0.92–1.08×, build
0.9–1.12×), two skin tones across the local range, varied everyday
clothing colours (wider palette in the band), walking speed
1.1–1.6 m/s, feet on the ground plane, riders seated on
motos/bicycles/tempus. Faces are not detailed at this scale — engine
limit, stated plainly. The rigged cast (9 characters, heights
1.64–1.90 m) walks park paths plus up to 4 street routes; MAH-001 makes
those routes prefer the bazaar. PeopleManager walkers keep to the road
centreline ±0.55 m with building colliders active (they turn around
rather than clip through walls).

## 10. Sources, confidence, unresolved uncertainty

| Feature | Source | Date | Confidence | Unresolved uncertainty |
|---|---|---|---|---|
| Building footprints (291) | Overture/OSM via snapshot | 2026-11-28 | High (positions) | Footprints are upstream data; individual outline errors possible |
| Building heights/levels | Heuristic (290), OSM (1) | 2026-11-28 | **Low** | Up to 5 levels assigned where catalogue says 2–4 storeys |
| Road geometry/names | OSM via snapshot | 2026-11-28 | High | 29 of 34 segments unnamed in data |
| Road surface | — (no tags) | — | **UNVERIFIED** | Engine infers paved/dirt from class+width |
| Trees (14) | OSM via snapshot | 2026-11-28 | Medium | Species UNVERIFIED; canopy-inferred only |
| Shopfront treatment | Google Earth catalogue 2026-11-29 + tube/frontage signal | 2026-11-29 | Medium | Per-building shop use UNVERIFIED (no retail tags) |
| Poles/wires density | Catalogue (ground-level observation) | 2026-11-29 | Medium | Exact pole positions UNVERIFIED (placed along real roads) |
| Bazaar boundary disc | Computed (`bazaar.ts`) | 2026-11-30 | Medium | Real commercial extent UNVERIFIED; disc is the working boundary |
| Madann vs Mama Bhanja Chowk | Snapshot POI + catalogue | 2026-11-28/29 | **UNVERIFIED** | Possibly the same junction; not merged without evidence |
| People/vehicle counts | App traffic model over real paths | 2026-11-30 | Medium | Model estimates, not counted traffic; hour/cap scaling applies |

**UNVERIFIED items summary:** real bazaar boundary extent; per-building
shop use and all business names (none invented); building heights/levels
(heuristic); road surfaces; tree species; exact pole positions; Madann
Chowk = Mama Bhanja Chowk identity. Everything else above is traced to
the dataset or the 2026-11-29 Google Earth catalogue.
