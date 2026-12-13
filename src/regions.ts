import type { BBox } from './data/types';

/** Serializable region settings shared by browser, worker and data tools. */
export interface RegionProfile {
  /** Stable slug, independent of the display name. */
  readonly id: string;
  readonly name: string;
  readonly defaultLocation: Readonly<{ lat: number; lon: number; label: string }>;
  readonly exampleBBox: Readonly<BBox>;
  readonly defaultAreaHalfM?: number;
  /** Place-name sorting/formatting locale; the UI remains English. */
  readonly labelLocale: string;
  readonly drivingSide: 'left' | 'right';
}

/** Preserve the original startup and Hanoi example until Phase 1 selects Bhimdatta. */
export const LEGACY_REGION: RegionProfile = {
  id: 'vietnam-demo',
  name: 'Vietnam examples',
  defaultLocation: { lat: 10.73776, lon: 106.67637, label: 'En Nam – 101 Chau Thi Hoa' },
  exampleBBox: { south: 20.9992, west: 105.8152, north: 21.0068, east: 105.8238 },
  defaultAreaHalfM: 400,
  labelLocale: 'vi',
  drivingSide: 'right',
};

/**
 * Bhimdatta (Mahendranagar), Kanchanpur — the Phase 1 region.
 * The default location is the centre of the shared bazaar bbox below
 * (28.9640, 80.1780); the town centre point was verified against
 * Nominatim's Bhimdatta, Kanchanpur result (28.9666, 80.1785).
 * Nepal drives on the left. The snapshot data ID is `bhimdatta`.
 */
export const BHIMDATTA_REGION: RegionProfile = {
  id: 'bhimdatta',
  name: 'Bhimdatta (Mahendranagar), Kanchanpur',
  defaultLocation: { lat: 28.9548, lon: 80.1777, label: 'Far Western University, Mahendranagar, Kanchanpur' },
  exampleBBox: { south: 28.9508, west: 80.1737, north: 28.9588, east: 80.1817 },
  defaultAreaHalfM: 450,
  labelLocale: 'en',
  drivingSide: 'left',
};
