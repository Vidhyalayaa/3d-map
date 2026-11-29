import { BHIMDATTA_REGION } from './regions';

/**
 * Region selected for startup and examples. Phase 1 selects Bhimdatta
 * (Mahendranagar), Kanchanpur; LEGACY_REGION in ./regions preserves the
 * original Vietnam startup (Én Nam, TP. Hồ Chí Minh) and Hanoi example.
 * Default location when the browser position is unavailable: the centre
 * of the active region's example bbox.
 */
export const ACTIVE_REGION = BHIMDATTA_REGION;
export const DEFAULT_LOCATION = ACTIVE_REGION.defaultLocation;

/** The example button's area: the active region's example bbox. */
export const EXAMPLE_BBOX = ACTIVE_REGION.exampleBBox;

/** Half size of the area pre-selected around a location, in metres. */
export const DEFAULT_AREA_HALF_M = ACTIVE_REGION.defaultAreaHalfM ?? 400;

/**
 * Root of the deployed app (where heights/, wards/, snapshots/ and sw.js live). The OSM app is
 * served from <root>/openstreetmap/ since v0.0.5, the Google version from <root>/.
 */
export const APP_ROOT: string =
  typeof location === 'undefined' ? './' : new URL(/\/openstreetmap\/?$/.test(new URL('.', location.href).pathname) ? '../' : './', location.href).href;
