import type { BBox, LngLat } from '../data/types';

/**
 * WGS84 metres per degree at a latitude (standard series expansions, accurate
 * to ~0.01%). The previous fixed constants (110,574 / 111,320·cos) are the
 * equatorial values: at Mahendranagar's 29°N they compressed north–south
 * distances by ~0.24% (≈55 m at the district's far edge).
 */
export function metersPerDegLat(lat: number): number {
  const phi = (lat * Math.PI) / 180;
  return 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi) - 0.0023 * Math.cos(6 * phi);
}

export function metersPerDegLon(lat: number): number {
  const phi = (lat * Math.PI) / 180;
  return 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi);
}

/**
 * Local equirectangular projection centred on the bbox. Good enough for the
 * few-km² areas this app builds. Three.js convention: x = east, z = south, y = up.
 */
export class LocalProjection {
  readonly lon0: number;
  readonly lat0: number;
  /** Metres per degree of longitude/latitude at the centre latitude. */
  readonly kx: number;
  readonly ky: number;

  constructor(bbox: BBox) {
    this.lon0 = (bbox.west + bbox.east) / 2;
    this.lat0 = (bbox.south + bbox.north) / 2;
    this.kx = metersPerDegLon(this.lat0);
    this.ky = metersPerDegLat(this.lat0);
  }

  /** Returns [x, z] in meters. */
  project([lon, lat]: LngLat): [number, number] {
    return [(lon - this.lon0) * this.kx, -(lat - this.lat0) * this.ky];
  }

  unproject(x: number, z: number): LngLat {
    return [x / this.kx + this.lon0, -z / this.ky + this.lat0];
  }
}

export function bboxSizeMeters(b: BBox): { width: number; depth: number } {
  const lat0 = (b.south + b.north) / 2;
  return {
    width: (b.east - b.west) * metersPerDegLon(lat0),
    depth: (b.north - b.south) * metersPerDegLat(lat0),
  };
}

export function bboxAreaKm2(b: BBox): number {
  const { width, depth } = bboxSizeMeters(b);
  return (width * depth) / 1e6;
}

export function bboxAround(lon: number, lat: number, halfMeters = 400): BBox {
  const dLat = halfMeters / metersPerDegLat(lat);
  const dLon = halfMeters / metersPerDegLon(lat);
  return { south: lat - dLat, north: lat + dLat, west: lon - dLon, east: lon + dLon };
}

/** Signed area of a ring in projected (x, z) space. */
export function ringArea(ring: [number, number][]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  }
  return a / 2;
}

export function pointInRing(x: number, z: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
