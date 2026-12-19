import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import {
  LARGE_VEHICLE_NEAR_R, LOD_SPLIT_KINDS, Traffic, VEHICLE_NEAR_R, WALKER_NEAR_R,
  vehicleGeometry, vehicleGeometryFar, vehicleLodFar, walkerGeometry,
  walkerGeometryFar, walkerLodFar,
} from '../src/scene/traffic';
import { CROWN_NEAR_R, crownGeometry as realCrown, crownLodFar } from '../src/scene/realistic';
import { crownGeometry as colorCrown } from '../src/scene/landscape';
import {
  classifyInteriorKind, clockHands, interiorHash, interiorProfile,
  interiorRoughness, tvPicture,
} from '../src/scene/interiorRealism';
import { browseMotion, occupantBlink } from '../src/scene/interiors';
import {
  airAbsorptionHz, dopplerRate, enginePutterDepth, enginePutterHz, passByGain,
  passByHz, rotorChopDepth, sanitizePan, spatialGain, spatialPan,
  worldGains, dynamicGains, SILENT_STATE,
} from '../src/scene/worldAudio';
import {
  chirpVariation, clampVolume, gainsForEnvironment, masterGainFor,
  smooth01, volumeToGain, wildlifePlan,
} from '../src/scene/ambientAudio';
import { greyBlendHex, lifeVariation } from '../src/scene/castRealism';
import {
  blinkAmount, closeUpPose, fidgetAt, gazeAt, listenerNod, mouthAmount,
  seatBlendStep, slopePitchFor, talkTurn,
} from '../src/scene/closeUpCharacter';
import { NEPALI_CAST } from '../src/scene/nepaliCast';
import {
  cloudDrift, gustFactorAt, lampFlickerFactor, thunderDelayS, thunderGain,
  wetBrakingFactor, wetGripFactor,
} from '../src/scene/weather';
import { mantlePose, swimBodyPose, waterPace } from '../src/scene/swimClimb';
import { dayPlanFor, planAt } from '../src/scene/npcLife';
import { restoreGameState, sanitizeSettings } from '../src/scene/gameSystems';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';

// ROUND 100 — performance/quality reclaim + FINAL QA (master-prompt
// pass finale). Audit: bus/truck/bicycle drew detailed models at
// every range (peak sim truck 60x554 + bicycle 119x272 + bus
// 17x528), LOD distance was ground distance to the view centre in
// map mode (near models at bench height), walkers had no far LOD,
// and real-mode crowns cost 111 vs 19 tris x ~1,982 trees at any
// camera distance. Hostile-input sweep over R97-R99 helpers + core
// found: unbounded audio modulation depths, blink stuck shut and
// NaN pose from hostile life objects — all fixed with regressions.

const tris = (g: THREE.BufferGeometry) =>
  (g.index ? g.index.count : g.getAttribute('position').count) / 3;
const bbox = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const BAD = [NaN, Infinity, -Infinity, -1e9, -100, -1, 0, 1e9, 1e300];
const finite = (v: unknown): boolean => {
  if (typeof v === 'number') return Number.isFinite(v);
  if (v && typeof v === 'object') return Object.values(v).every(finite);
  return true;
};

function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}
const FIXTURE_PATHS = [
  path('r100/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
  path('r100/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
  path('r100/c', [[0, -200], [0, 0], [0, 200]], 'secondary', 10),
];

describe('R100 reclaim — bus/truck/bicycle far LOD', () => {
  it('all six kinds split; large kinds keep a 70 m near radius', () => {
    expect([...LOD_SPLIT_KINDS].sort()).toEqual(['bicycle', 'bus', 'car', 'moto', 'tempu', 'truck']);
    expect(LARGE_VEHICLE_NEAR_R).toBe(70);
    expect(vehicleLodFar('bus', 70)).toBe(false);
    expect(vehicleLodFar('bus', 71)).toBe(true);
    expect(vehicleLodFar('truck', 71)).toBe(true);
    expect(vehicleLodFar('bicycle', VEHICLE_NEAR_R)).toBe(false);
    expect(vehicleLodFar('bicycle', VEHICLE_NEAR_R + 1)).toBe(true);
    for (const k of ['moto', 'tempu', 'car', 'bicycle', 'bus', 'truck'] as const) {
      expect(vehicleLodFar(k, NaN)).toBe(false);
      expect(vehicleLodFar(k, -5)).toBe(false);
    }
  });

  it('far geometry lean, grounded, envelope preserved', () => {
    const pins = { bicycle: 114, bus: 220, truck: 200 } as const;
    for (const k of ['bicycle', 'bus', 'truck'] as const) {
      const far = vehicleGeometryFar(k);
      const near = vehicleGeometry(k);
      expect(tris(far), k).toBe(pins[k]);
      expect(tris(far)).toBeLessThan(tris(near) * 0.45);
      expect(Math.abs(bbox(far).min.y), k).toBeLessThan(0.02);
      const f = bbox(far), n = bbox(near);
      // Silhouette envelope: length/height within 6% of near.
      expect(Math.abs((f.max.z - f.min.z) - (n.max.z - n.min.z)) / (n.max.z - n.min.z), k).toBeLessThan(0.06);
      expect(Math.abs(f.max.y - n.max.y) / n.max.y, k).toBeLessThan(0.06);
      // Merged-attribute set intact for tint/limb/detail shaders.
      for (const attr of ['position', 'normal', 'color', 'tint', 'limb', 'pivot', 'pivotX']) {
        expect(far.getAttribute(attr), `${k}.${attr}`).toBeTruthy();
      }
    }
  });

  it('camera-distance routing: bench-height camera packs everything far', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    t.setHour(12.95);
    const centre = new THREE.Vector3(0, 0, 0);
    for (let i = 0; i < 5; i++) t.update(1 / 30, undefined, undefined, centre, 308, 660, new THREE.Vector3(0, 880, 0));
    let near = 0, far = 0;
    for (const [key, mesh] of t.bodies) {
      if (key.endsWith(':far')) far += mesh.count; else near += mesh.count;
    }
    expect(far).toBeGreaterThan(0);
    expect(near).toBe(0); // every vehicle >70 m from an 880 m camera
    // Walkers likewise all far (indices 4..7), none lost.
    const nearW = t.walkers.slice(0, 4).reduce((s, m) => s + (m?.count ?? 0), 0);
    const farW = t.walkers.slice(4).reduce((s, m) => s + (m?.count ?? 0), 0);
    expect(nearW).toBe(0);
    expect(farW).toBeGreaterThan(0);
    // Street-level camera at the centre: near models return.
    for (let i = 0; i < 5; i++) t.update(1 / 30, undefined, undefined, centre, 308, 660, new THREE.Vector3(0, 2, 0));
    let near2 = 0;
    for (const [key, mesh] of t.bodies) if (!key.endsWith(':far')) near2 += mesh.count;
    expect(near2).toBeGreaterThan(0);
  });
});

describe('R100 reclaim — walker far LOD', () => {
  it('radius, geometry pins, limb tags and envelope', () => {
    expect(WALKER_NEAR_R).toBe(60);
    expect(walkerLodFar(60)).toBe(false);
    expect(walkerLodFar(61)).toBe(true);
    expect(walkerLodFar(NaN)).toBe(false);
    expect(walkerLodFar(Infinity)).toBe(false);
    expect(tris(walkerGeometryFar('#8a5a3b', false))).toBe(78); // R130 umbrella +12
    expect(tris(walkerGeometryFar('#8a5a3b', true))).toBe(82); // R130 umbrella +12
    expect(tris(walkerGeometryFar('#8a5a3b', false))).toBeLessThan(tris(walkerGeometry('#8a5a3b', false)));
    const far = walkerGeometryFar('#8a5a3b', true);
    const limb = far.getAttribute('limb');
    const tags = new Set<number>();
    for (let i = 0; i < limb.count; i++) tags.add(limb.getX(i));
    // Legs/arms/head/bag + big-silhouette cast fins survive.
    for (const tag of [1, 2, 3, 6, 10, 11, 13, 20, 21, 23, 27, 30]) expect(tags.has(tag), `tag ${tag}`).toBe(true);
    const f = bbox(far), n = bbox(walkerGeometry('#8a5a3b', true));
    expect(Math.abs(f.max.y - n.max.y)).toBeLessThan(0.05);
    expect(Math.abs(f.min.y)).toBeLessThan(0.02);
  });
});

describe('R100 reclaim — real-mode crown distance LOD', () => {
  it('hysteresis helper + geometry cost ratio', () => {
    expect(CROWN_NEAR_R).toBe(150);
    expect(crownLodFar(100, false)).toBe(false);
    expect(crownLodFar(151, false)).toBe(true);
    expect(crownLodFar(140, true)).toBe(true); // inside hysteresis band
    expect(crownLodFar(120, true)).toBe(false);
    expect(crownLodFar(NaN, true)).toBe(true);
    expect(crownLodFar(NaN, false)).toBe(false);
    expect(tris(realCrown())).toBe(111);
    expect(tris(colorCrown())).toBe(19);
  });

  it('wiring: CityScene drives it, restore tears it down', () => {
    const city = src('../src/scene/CityScene.ts');
    expect(city).toContain('updateCrownLod(this.camera.position)');
    expect(city).toContain('this.camera.position);'); // traffic camPos
    const real = src('../src/scene/realistic.ts');
    expect(real).toContain('crowns-far');
    expect(real).toContain('teardownCrownLod(true)');
    expect(real).toContain('teardownCrownLod(false)');
  });
});

describe('R100 final QA — hostile-input sweeps (R97 interiors)', () => {
  it('interior helpers finite and bounded', () => {
    for (const b of BAD) {
      expect(interiorHash(b, b)).toBeGreaterThanOrEqual(0);
      expect(interiorHash(b, b)).toBeLessThanOrEqual(1);
      expect(finite(interiorProfile(b))).toBe(true);
      expect(finite(clockHands(b))).toBe(true);
      expect(finite(tvPicture(true, b))).toBe(true);
      const bm = browseMotion(b);
      expect(finite(bm)).toBe(true);
      expect(Math.abs(bm.offset)).toBeLessThanOrEqual(2);
      expect(occupantBlink(b, b)).toBeGreaterThanOrEqual(0);
      expect(occupantBlink(b, b)).toBeLessThanOrEqual(1);
      expect(typeof classifyInteriorKind({ r: b, g: b, b } as never)).toBe('string');
    }
    expect(classifyInteriorKind(null as never)).toBeTruthy();
    expect(interiorRoughness('nope' as never)).toBeGreaterThanOrEqual(0);
    expect(interiorRoughness('nope' as never)).toBeLessThanOrEqual(1);
  });
});

describe('R100 final QA — hostile-input sweeps (R98 sound)', () => {
  it('audio helpers finite and bounded; depth-clamp regressions', () => {
    for (const b of BAD) {
      for (const v of [
        spatialGain(b), spatialGain(b, b, b), spatialPan(b, b, b),
        airAbsorptionHz(b) / 20000, dopplerRate(b) - 1, sanitizePan(b),
        passByGain(b, b), passByHz('moto', b) / 5000, enginePutterHz(b) / 500,
        clampVolume(b), volumeToGain(b) / 2, masterGainFor(b, false) / 2,
        smooth01(b), chirpVariation(b).freqMul / 10,
      ]) expect(Number.isFinite(v)).toBe(true);
      expect(finite(gainsForEnvironment(b, b, b, b))).toBe(true);
      const wp = wildlifePlan(b, b, b);
      expect(Number.isFinite(wp.intervalS)).toBe(true);
      expect(wp.peak).toBeLessThanOrEqual(0.05);
      // Defect regressions: modulation depth can never exceed the
      // layer ceiling however hostile the gain input.
      expect(enginePutterDepth(b, b)).toBeGreaterThanOrEqual(0);
      expect(enginePutterDepth(b, b)).toBeLessThanOrEqual(0.22);
      expect(rotorChopDepth(b)).toBeGreaterThanOrEqual(0);
      expect(rotorChopDepth(b)).toBeLessThanOrEqual(0.35);
    }
    // Sane values unchanged by the clamps.
    expect(enginePutterDepth(0.4, 0)).toBeCloseTo(0.088, 10);
    expect(rotorChopDepth(0.4)).toBeCloseTo(0.14, 10);
    const nanState = { ...SILENT_STATE } as Record<string, unknown>;
    for (const k of Object.keys(nanState)) if (typeof nanState[k] === 'number') nanState[k] = NaN;
    expect(finite(worldGains(nanState as never))).toBe(true);
    expect(finite(dynamicGains(nanState as never))).toBe(true);
  });
});

describe('R100 final QA — hostile-input sweeps (R99 people)', () => {
  it('life/pose helpers finite; blink + pose regressions', () => {
    for (const a of NEPALI_CAST) {
      for (const b of BAD) {
        expect(finite(lifeVariation(a, b))).toBe(true);
      }
    }
    const life = lifeVariation(NEPALI_CAST[0], 7);
    for (const b of BAD) {
      expect(talkTurn(b, b)).toBeGreaterThanOrEqual(0);
      expect(talkTurn(b, b)).toBeLessThanOrEqual(1);
      expect(Math.abs(slopePitchFor(b, b))).toBeLessThanOrEqual(0.4);
      expect(seatBlendStep(b, b, b)).toBeGreaterThanOrEqual(0);
      expect(seatBlendStep(b, b, b)).toBeLessThanOrEqual(1);
      expect(/^#[0-9a-f]{6}$/i.test(greyBlendHex('#3a2a1a', b))).toBe(true);
      expect(finite(gazeAt(b, life))).toBe(true);
      expect(finite(fidgetAt(b, life))).toBe(true);
      expect(Number.isFinite(listenerNod(b, life))).toBe(true);
      expect(mouthAmount(b, life, b)).toBeGreaterThanOrEqual(0);
      expect(mouthAmount(b, life, b)).toBeLessThanOrEqual(1);
      // Hostile life object: pose finite, blink never stuck shut.
      const badLife = { ...life } as Record<string, unknown>;
      for (const k of Object.keys(badLife)) if (typeof badLife[k] === 'number') badLife[k] = b;
      const pose = closeUpPose(
        { time: 3, speed: 1, phase: 0.3, greeting: null, slope: 0.1 },
        undefined, badLife as never,
      );
      expect(finite(pose)).toBe(true);
      for (const t of [0, 1.3, 2.7, 5.1, 9.4]) {
        const blink = blinkAmount(t, badLife as never);
        expect(blink).toBeGreaterThanOrEqual(0);
        expect(blink).toBeLessThanOrEqual(1);
      }
      // Sane life pose unchanged in shape (finite, degree-scale).
      const sane = closeUpPose({ time: b === 0 ? 0 : 3, speed: 1, phase: 0.3, greeting: null }, undefined, life);
      expect(finite(sane)).toBe(true);
    }
    // Blink regression: NaN period used to return 1 forever.
    const nanLife = { ...life, blinkPeriod: NaN, blinkPhase: NaN };
    const samples = [0, 0.5, 1, 1.5, 2, 2.5, 3].map((t) => blinkAmount(t, nanLife));
    expect(samples.some((v) => v < 0.5)).toBe(true);
  });
});

describe('R100 final QA — core spot sweeps (weather/swim/NPC/save)', () => {
  it('finite and bounded under hostile inputs', () => {
    const plan = {
      kind: 'mantle' as const, fromX: 0, fromZ: 0, fromY: 0,
      topX: 0.5, topZ: 0, topY: 1, landX: 1, landZ: 0, landY: 0,
      height: 1, duration: 0.8,
    };
    for (const b of BAD) {
      expect(thunderGain(b)).toBeGreaterThanOrEqual(0);
      expect(thunderGain(b)).toBeLessThanOrEqual(1);
      expect(Number.isFinite(thunderDelayS(Math.min(Math.abs(b), 1e6)))).toBe(true);
      expect(finite(cloudDrift(b, b))).toBe(true);
      expect(Number.isFinite(gustFactorAt(b, b))).toBe(true);
      expect(Number.isFinite(lampFlickerFactor(b))).toBe(true);
      expect(wetGripFactor(b)).toBeGreaterThan(0);
      expect(wetBrakingFactor(b)).toBeGreaterThan(0);
      expect(waterPace('swim', b, true)).toBeGreaterThanOrEqual(0);
      expect(finite(swimBodyPose('swim', b, b, b))).toBe(true);
      expect(finite(mantlePose(plan, b))).toBe(true);
      expect(planAt(dayPlanFor('hoodieYouth' as never, b), b)).toBeTruthy();
    }
    for (const raw of [null, undefined, 42, 'x', [], { hour: NaN, money: Infinity }]) {
      expect(finite(restoreGameState(raw))).toBe(true);
      expect(finite(sanitizeSettings(raw))).toBe(true);
    }
  });
});
