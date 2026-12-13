import * as THREE from 'three';
import { compassLabel } from './compass';
import { skyWarmth } from './envRealism';
export { compassLabel } from './compass';

export interface SunState {
  /** Unit vector pointing towards the sun in scene space (x east, y up, z south). */
  direction: THREE.Vector3;
  altitudeDeg: number;
  azimuthDeg: number;
  /** 0 = full day, 1 = deep night. */
  night: number;
  /** Compass label of the sun bearing, e.g. "Southeast". */
  compass: string;
  /**
   * Realism Round 5: unit vector towards the moon (same scene space) and
   * its illuminated fraction (0 = new, 1 = full). Computed astronomy, the
   * same class as the sun position — the night key light and the sky's
   * moon disc now share one real direction instead of a fixed vector.
   */
  moonDirection: THREE.Vector3;
  moonIllumination: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const RAD = Math.PI / 180;

/**
 * Sun position (same algorithm as the SunCalc library, after
 * https://aa.quae.nl/en/reken/zonpositie.html). Azimuth is in radians from
 * south, positive towards west; altitude in radians above the horizon.
 */
export function sunPosition(date: Date, lat: number, lon: number): { azimuth: number; altitude: number } {
  const d = date.getTime() / 86_400_000 - 0.5 + 2_440_588 - 2_451_545;
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  const e = RAD * 23.4397;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const lw = -lon * RAD;
  const phi = lat * RAD;
  const H = RAD * (280.16 + 360.9856235 * d) - lw - ra;
  return {
    azimuth: Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)),
    altitude: Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)),
  };
}

export function sunState(date: Date, lat: number, lon: number): SunState {
  const { azimuth: az, altitude: alt } = sunPosition(date, lat, lon);
  const ch = Math.cos(alt);
  const direction = new THREE.Vector3(-Math.sin(az) * ch, Math.sin(alt), Math.cos(az) * ch).normalize();
  const bearing = ((az * 180) / Math.PI + 180 + 360) % 360; // from north, clockwise
  const moon = moonPosition(date, lat, lon);
  const mch = Math.cos(moon.altitude);
  return {
    direction,
    altitudeDeg: (alt * 180) / Math.PI,
    azimuthDeg: bearing,
    night: 1 - smooth(-0.1, 0.12, Math.sin(alt)),
    compass: compassLabel(bearing),
    moonDirection: new THREE.Vector3(-Math.sin(moon.azimuth) * mch, Math.sin(moon.altitude), Math.cos(moon.azimuth) * mch).normalize(),
    moonIllumination: moonIllumination(date),
  };
}

/**
 * Moon position (same algorithm family as SunCalc, after
 * https://aa.quae.nl/en/reken/hemelpositie.html): geocentric ecliptic
 * coordinates → equatorial → horizontal. Azimuth/altitude conventions
 * match sunPosition above. Accuracy ~0.3° — plenty for a sky disc and a
 * key-light direction; no parallax correction (recorded in the QC note).
 */
export function moonPosition(date: Date, lat: number, lon: number): { azimuth: number; altitude: number } {
  const d = date.getTime() / 86_400_000 - 0.5 + 2_440_588 - 2_451_545;
  const L = RAD * (218.316 + 13.176396 * d); // mean longitude
  const M = RAD * (134.963 + 13.064993 * d); // mean anomaly
  const F = RAD * (93.272 + 13.22935 * d); // mean distance from ascending node
  const lonE = L + RAD * 6.289 * Math.sin(M); // ecliptic longitude
  const latE = RAD * 5.128 * Math.sin(F); // ecliptic latitude
  const e = RAD * 23.4397;
  const ra = Math.atan2(Math.sin(lonE) * Math.cos(e) - Math.tan(latE) * Math.sin(e), Math.cos(lonE));
  const dec = Math.asin(Math.sin(latE) * Math.cos(e) + Math.cos(latE) * Math.sin(e) * Math.sin(lonE));
  const lw = -lon * RAD;
  const phi = lat * RAD;
  const H = RAD * (280.16 + 360.9856235 * d) - lw - ra;
  return {
    azimuth: Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)),
    altitude: Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)),
  };
}

/** Illuminated fraction of the moon's disc (0 = new, 1 = full), from the sun–moon elongation. */
export function moonIllumination(date: Date): number {
  const d = date.getTime() / 86_400_000 - 0.5 + 2_440_588 - 2_451_545;
  const sM = RAD * (357.5291 + 0.98560028 * d);
  const sL = sM + RAD * (1.9148 * Math.sin(sM) + 0.02 * Math.sin(2 * sM) + 0.0003 * Math.sin(3 * sM)) + RAD * 102.9372 + Math.PI;
  const mL = RAD * (218.316 + 13.176396 * d) + RAD * 6.289 * Math.sin(RAD * (134.963 + 13.064993 * d));
  const mB = RAD * 5.128 * Math.sin(RAD * (93.272 + 13.22935 * d));
  const elong = Math.acos(Math.max(-1, Math.min(1, Math.sin(0) * Math.sin(mB) + Math.cos(0) * Math.cos(mB) * Math.cos(sL - mL))));
  return (1 - Math.cos(elong)) / 2;
}

// ROUND 92: sky palette desaturated toward real Terai air — the old
// #9fd3f2/#f59a52/#101a3d read as cartoon blue/orange/navy.
const DAY_SKY = new THREE.Color('#a9c9e2');
const DUSK_SKY = new THREE.Color('#e2a06e');
const NIGHT_SKY = new THREE.Color('#161e33');
const DAY_SUN = new THREE.Color('#ffedd0');
const LOW_SUN = new THREE.Color('#ff9d5c');

/** Sky / fog colour, sun light colour and intensities for a sun state and cloud cover (0..1). */
export function lighting(s: SunState, cloudIn = 0) {
  // R88 QA: NaN/out-of-range cloud or night poisoned sky colours
  // and intensities with NaN; clamp to the documented 0..1 ranges.
  const cloud = Number.isFinite(cloudIn) ? Math.min(1, Math.max(0, cloudIn)) : 0;
  const night = Number.isFinite(s.night) ? Math.min(1, Math.max(0, s.night)) : 0;
  const altDeg = Number.isFinite(s.altitudeDeg) ? s.altitudeDeg : 45;
  const elev = Math.sin((altDeg * Math.PI) / 180);
  const dusk = Math.exp(-((elev - 0.02) ** 2) / 0.009);
  // ROUND 87: horizon warmth rides the shared skyWarmth curve
  // (cloud-damped dusk glow, deeper zenith at high sun) instead of
  // a flat dusk blend.
  const warm = skyWarmth(altDeg, cloud);
  const sky = NIGHT_SKY.clone().lerp(DAY_SKY, 1 - night).lerp(DUSK_SKY, warm.horizonWarm * 0.72);
  sky.lerp(new THREE.Color('#84aacd'), warm.zenithDeep * 0.18 * (1 - night));
  sky.lerp(new THREE.Color('#9aa3ad'), cloud * 0.45 * (1 - night));
  const sunColor = LOW_SUN.clone().lerp(DAY_SUN, smooth(0.05, 0.45, elev));
  return {
    sky,
    sunColor,
    // Overhaul Phase 1 (§21 lighting): a touch more sun against the
    // same hemisphere fill, so shadows and facade modelling read
    // crisper in daylight (the sunny-street reference feel) without
    // lifting the night or overcast balance.
    sunIntensity: Math.max(0, smooth(-0.02, 0.2, elev)) * 2.95 * (1 - cloud * 0.6),
    // ROUND 92: night hemisphere was 1.15 (73% of day) — a lifted
    // grey wash that flattened lamp pools. Day value unchanged
    // (1.57); night drops to 0.62 so moon + lamps model the scene.
    hemiIntensity: 0.62 + (1 - night) * 0.95,
    hemiSky: new THREE.Color('#b4cbe4').lerp(new THREE.Color('#4b5bb0'), night).lerp(new THREE.Color('#f2c9a0'), dusk * 0.3 * (1 - night)),
    hemiGround: new THREE.Color('#dcc7a0').lerp(new THREE.Color('#2b2540'), night).lerp(new THREE.Color('#e8a06a'), warm.horizonWarm * 0.35),
  };
}
