/** Gameplay takeoff anchor at the midpoint of OSM runway way 27281293.
 * Heading is Three.js yaw in radians (aircraft forward is -Z).
 * bearingDegrees is the clockwise true geographic bearing.
 * See docs/AIRPORT-SPAWN.md for the source and coordinate discrepancy.
 */
export const MAHENDRANAGAR_AIRPORT = {
  name: 'Mahendranagar Airport',
  lat: 28.96072495,
  lon: 80.1465806,
  heading: (360 - 347.90618842101577) * Math.PI / 180,
  bearingDegrees: 347.90618842101577,
  sourceUrl: 'https://www.openstreetmap.org/way/27281293',
  runway: {
    width: 30,
    endpoints: [
      { lat: 28.9568024, lon: 80.1475412 },
      { lat: 28.9646475, lon: 80.1456200 },
    ],
  },
} as const;
