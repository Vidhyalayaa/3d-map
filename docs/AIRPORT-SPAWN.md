# Mahendranagar Airport takeoff anchor

Verified 29 November 2026 using the live [OpenStreetMap map API](https://api.openstreetmap.org/api/0.6/map?bbox=80.14,28.957,80.155,28.97).

- [Runway way 27281293](https://www.openstreetmap.org/way/27281293), version 2: `aeroway=runway`, `surface=ground`, `width=30`.
- Its two mapped endpoints are 28.9568024 N, 80.1475412 E and 28.9646475 N, 80.1456200 E.
- The gameplay spawn is their midpoint: **28.96072495 N, 80.1465806 E**. It faces the northwestern runway end, a calculated true bearing of **347.906188 degrees**. This is geometry-derived, not the published magnetic runway designation.
- [Aerodrome way 256826445](https://www.openstreetmap.org/way/256826445), version 6, identifies the surrounding airport as Mahendranagar Airport / VNMN / XMG. The midpoint lies inside this mapped airport area. The nearest building vertex in this OSM response is approximately 83 m away; runtime collision checks still apply to other building sources.

The [CAAN airport profile](https://caanepal.gov.np/storage/app/media/MAHENDRANAGAR%20AIRPORT-New.pdf), edited 12 February 2020, identifies VNMN/XMG in Kanchanpur and runway 17/35, 884 m × 30 m. Its printed aerodrome reference point is 28°57′48″N, 80°09′53″E, which conflicts with the mapped runway longitude. The game therefore uses the actual OSM runway midpoint rather than that reference point or a search-result centroid.

The spawn is a gameplay takeoff position on the mapped runway, not a claim that an official helipad exists there. Local scene altitude is ground-relative; the CAAN published elevation is not added to the flat map terrain. OSM source data © OpenStreetMap contributors, ODbL.
