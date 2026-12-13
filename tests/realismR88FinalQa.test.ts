/**
 * Round 88 — final QA/optimization over realism rounds 85–87 +
 * core systems. Higgsfield NOT available (no connector/skill) —
 * never claimed; in-engine procedural detail only.
 * Regression tests for every defect fixed this round, plus
 * full-experience probes: vehicles all kinds, characters all
 * archetypes, environment, drive/ride/fly/swim/climb,
 * menus/save, weather, NPC.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ENV_PATCH, facadeFinish, kerbWear, patchEnvDetail, shopfrontProfile, skyWarmth, treeCharacter } from '../src/scene/envRealism';
import { lighting } from '../src/scene/sun';
import { CAST_AUDIT_R86, castVariation } from '../src/scene/castRealism';
import { NEPALI_CAST } from '../src/scene/nepaliCast';
import { VEHICLE_AUDIT_R85, vehicleVariationR85 } from '../src/scene/traffic';
import { createDriveVehicle } from '../src/scene/driveVehicles';
import { createRideVehicle } from '../src/scene/rideVehicles';
import { DRIVE_PROFILES, type DriveKind } from '../src/scene/vehicleDrive';
import { SwimState, currentPush, swimBodyPose, swimEyeY, waterPace } from '../src/scene/swimClimb';
import { WeatherSystem, WEATHER_STATES } from '../src/scene/weather';
import { assessAircraftTouchdown, AIRCRAFT_SPECS, rotationSpeed } from '../src/scene/aircraftPhysics';
import { assessTouchdown, rotorTipClearance } from '../src/scene/helicopterPhysics';
import { dayPlanFor, planAt } from '../src/scene/npcLife';
import { freshGameState, menuTransition, restoreGameState } from '../src/scene/gameSystems';
import { parseSave, serializeSave, type SaveGame } from '../src/scene/damage';

const finite = (v: number) => expect(Number.isFinite(v)).toBe(true);
const shaderText = (m: THREE.Material) => {
  const sh = {
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>',
    uniforms: {} as Record<string, unknown>,
  };
  m.onBeforeCompile(sh as never, null as never);
  return sh.vertexShader + sh.fragmentShader;
};

describe('R88 defect regressions', () => {
  it('skyWarmth/lighting never produce NaN or out-of-range values', () => {
    for (const [alt, cloud] of [[NaN, NaN], [Infinity, 2], [-Infinity, -1], [2, 2], [60, -1], [90, 1], [-90, 0]] as const) {
      const w = skyWarmth(alt, cloud);
      for (const v of [w.dusk, w.horizonWarm, w.zenithDeep]) {
        finite(v); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1);
      }
    }
    // Normal dusk behaviour unchanged.
    expect(skyWarmth(1, 0).horizonWarm).toBeGreaterThan(0.8);
    expect(skyWarmth(60, 0).zenithDeep).toBeGreaterThan(0.8);
    const L = lighting({ altitudeDeg: NaN, night: NaN } as never, NaN);
    for (const c of [L.sky, L.sunColor, L.hemiSky, L.hemiGround]) {
      finite(c.r); finite(c.g); finite(c.b);
    }
    finite(L.sunIntensity); finite(L.hemiIntensity);
    const L2 = lighting({ altitudeDeg: 30, night: 5 } as never, 7);
    finite(L2.sky.r); expect(L2.sunIntensity).toBeGreaterThanOrEqual(0);
  });

  it('patchEnvDetail rejects invalid variants and double-patch (no broken GLSL)', () => {
    for (const v of [NaN, 1.5, -3, 0, 999, Infinity]) {
      const m = new THREE.MeshLambertMaterial();
      patchEnvDetail(m, v);
      expect(m.userData.envDetail).toBeUndefined();
      expect(shaderText(m)).not.toContain('vEnvKind');
    }
    const m = new THREE.MeshLambertMaterial();
    patchEnvDetail(m, ENV_PATCH.boxes);
    patchEnvDetail(m, ENV_PATCH.ac); // second variant must not chain
    const text = shaderText(m);
    expect(text.match(/varying vec3 vEnvWPos/g)).toHaveLength(2); // 1 vertex + 1 fragment, not 4
    expect(text).toContain('vEnvKind = aDetailKind');
    expect(m.userData.envDetail).toBe(ENV_PATCH.boxes);
    // Every valid variant still patches exactly once.
    for (const v of Object.values(ENV_PATCH)) {
      const mm = new THREE.MeshLambertMaterial();
      patchEnvDetail(mm, v);
      expect(shaderText(mm).match(/varying vec3 vEnvWPos/g)).toHaveLength(2);
    }
  });

  it('castVariation survives unknown/null archetype and non-finite seed', () => {
    for (const bad of [{ id: 'bogus', age: 'adult' }, null, undefined]) {
      const v = castVariation(bad as never, 3);
      finite(v.heightScale); finite(v.buildScale); finite(v.phase);
      expect(v.skinHex).toMatch(/^#[0-9a-f]{6}$/);
    }
    for (const seed of [NaN, Infinity, -Infinity, -7, 1.9]) {
      const v = castVariation(NEPALI_CAST[0], seed);
      finite(v.heightScale); expect(v.heightScale).toBeGreaterThan(0.9);
    }
  });

  it('swim helpers stay finite on NaN depth/flow/phase', () => {
    finite(waterPace('wade', NaN, false));
    finite(waterPace('swim', NaN, true));
    const pose = swimBodyPose('swim', NaN, NaN, NaN);
    for (const v of Object.values(pose)) finite(v);
    finite(swimBodyPose('wade', NaN, NaN, NaN).rootY);
    finite(swimEyeY(NaN, NaN));
    const push = currentPush({ flowX: NaN, flowZ: Infinity } as never, 'swim');
    finite(push.x); finite(push.z);
    const s = new SwimState();
    expect(s.update({ depth: NaN } as never, 0.016, 1).mode).toBe('dry');
    expect(s.depth).toBe(0);
    expect(s.update({ depth: 2 } as never, NaN, NaN).mode).toBe('swim');
  });

  it('weather rand NaN/>1 cannot poison timers or lightning', () => {
    for (const rand of [() => NaN, () => 5, () => -2]) {
      const w = new WeatherSystem(rand);
      w.set('storm', true);
      for (let i = 0; i < 600; i++) {
        for (const e of w.update(1)) {
          finite(e.flashPeak); expect(e.flashPeak).toBeLessThanOrEqual(0.35);
          finite(e.thunderGain); finite(e.distanceM);
        }
      }
      for (const v of [w.cloud, w.rain, w.fog, w.wind, w.wet, w.flash, w.gust]) finite(v);
    }
  });

  it('NaN touchdown is never classified gentle (aircraft + helicopter)', () => {
    expect(assessAircraftTouchdown(NaN, 0, 0, 0, true).kind).toBe('crash');
    expect(assessAircraftTouchdown(-0.5, NaN, 0, 0, true).damage).toBe(1);
    expect(assessTouchdown(NaN, 0, 0).kind).toBe('crash');
    expect(assessTouchdown(-0.5, 0, Infinity).damage).toBe(1);
    // Normal gentle arrivals unchanged.
    expect(assessAircraftTouchdown(-0.5, 0, 0, 0, true).kind).toBe('gentle');
    expect(assessTouchdown(-0.5, 0, 0).kind).toBe('gentle');
    finite(rotorTipClearance(NaN, NaN, NaN));
  });
});

describe('R88 full-experience probes (R85–R87 + core)', () => {
  it('vehicles: every drive kind grounded/finite, audit + variation bounded', () => {
    expect(VEHICLE_AUDIT_R85).toHaveLength(16);
    for (const kind of Object.keys(DRIVE_PROFILES) as DriveKind[]) {
      const v = createDriveVehicle(kind, '#888888');
      const box = new THREE.Box3().setFromObject(v);
      expect(box.min.y, kind).toBeGreaterThanOrEqual(-0.02);
      finite(box.max.y); expect(box.max.y, kind).toBeGreaterThan(0.5);
    }
    for (const kind of ['tuktuk', 'bike'] as const) {
      const v = createRideVehicle(kind);
      const box = new THREE.Box3().setFromObject(v);
      expect(box.min.y, kind).toBeGreaterThanOrEqual(-0.02);
      finite(box.max.y);
    }
    for (const seed of [0, 1, -3, NaN, Infinity, 1e9]) {
      const v = vehicleVariationR85(seed);
      for (const x of Object.values(v)) finite(x);
      expect(v.rimStyle).toBeGreaterThanOrEqual(0);
      expect(v.rimStyle).toBeLessThanOrEqual(2);
    }
  });

  it('characters: all 12 archetypes vary finitely, neighbours differ', () => {
    expect(CAST_AUDIT_R86).toHaveLength(13);
    expect(NEPALI_CAST).toHaveLength(12);
    for (const a of NEPALI_CAST) {
      const v1 = castVariation(a, 10);
      const v2 = castVariation(a, 11);
      for (const v of [v1, v2]) {
        finite(v.heightScale); finite(v.buildScale); finite(v.phase);
        expect(v.heightScale).toBeGreaterThan(0.9);
        expect(v.heightScale).toBeLessThan(1.1);
      }
      expect(JSON.stringify(v1)).not.toBe(JSON.stringify(v2));
    }
  });

  it('environment: seeded profiles finite at extremes, plain-sign honesty', () => {
    for (const seed of [0, -1, NaN, Infinity, 1e12]) {
      const f = facadeFinish(seed); finite(f.bandHue);
      const s = shopfrontProfile(seed);
      expect(s.awningStripes).toBeGreaterThanOrEqual(6);
      finite(s.signFade);
      const k = kerbWear(seed); finite(k.grime); finite(k.chip);
    }
    const t = treeCharacter(NaN, Infinity);
    for (const v of [...t.tint, ...t.bark, t.crownW, t.crownH]) finite(v);
  });

  it('fly/swim/weather/NPC core smoke stays bounded', () => {
    for (const cls of ['prop', 'jet'] as const) {
      const vr = rotationSpeed(AIRCRAFT_SPECS[cls]);
      finite(vr); expect(vr).toBeGreaterThan(10);
    }
    const s = new SwimState();
    expect(s.update({ depth: 0.5 } as never, 0.1, 1).mode).toBe('wade');
    expect(s.update({ depth: 2 } as never, 0.1, 1).mode).toBe('swim');
    expect(s.update(null, 0.1, 1).mode).toBe('dry');
    for (const state of WEATHER_STATES) {
      const w = new WeatherSystem(() => 0.5);
      w.set(state);
      for (let i = 0; i < 120; i++) w.update(1);
      expect(w.cloud).toBeGreaterThanOrEqual(0); expect(w.cloud).toBeLessThanOrEqual(1);
      finite(w.fogScale()); finite(w.trafficCaution());
    }
    for (const a of NEPALI_CAST) {
      const plan = dayPlanFor(a.id, 7);
      for (const hour of [0, 6, 12, 18, 23.9, NaN, 99]) {
        expect(planAt(plan, hour)).toBeTruthy();
      }
    }
  });

  it('menus/save round-trip and corrupt-save tolerance', () => {
    const g = freshGameState();
    expect(menuTransition({ screen: 'main', returnTo: 'main', slotMode: 'load' } as never, { type: 'resume' } as never).screen).toBe('none');
    const restored = restoreGameState(JSON.parse(JSON.stringify(g)));
    expect(restored).toBeTruthy();
    expect(restoreGameState(null as never)).toBeTruthy();
    expect(restoreGameState({ character: { archetype: 'bogus' } } as never).character.archetype)
      .toBe('hoodieYouth');
    const save = {
      version: 1, savedAt: 1, player: { x: 5, z: 6, yaw: 0, mode: 'walk' },
      vehicle: null, interiors: null, inventory: [], wallet: 777,
      wantedHeat: 0, hour: 10, greetings: [], errand: null,
      stats: { errandsDone: 0, repairs: 0, explosions: 0 },
    } as unknown as SaveGame;
    expect(parseSave(serializeSave(save))?.wallet).toBe(777);
    expect(parseSave('not json')).toBeNull();
    expect(parseSave('')).toBeNull();
  });
});
