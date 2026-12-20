import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  DustDevil, dustDevilFeed, dustDevilStrength,
  type DustDevilEnv, type GroundKind,
} from '../src/scene/envInteractions';

const explore = readFileSync(new URL('../src/scene/explore.ts', import.meta.url), 'utf8');
const envSrc = readFileSync(new URL('../src/scene/envInteractions.ts', import.meta.url), 'utf8');

// Dry Terai afternoon, light-moderate wind: devil weather.
const DRY: DustDevilEnv = {
  night: 0, wet: 0.02, rain: 0, wind01: 0.4, gust: 1.1, storm: 0,
};
const dirt = () => ({ kind: 'dirt' as GroundKind, height: 0 });
const player = { x: 0, z: 0 };
const wind = { x: 2.2, z: 0.8 };

function run(devil: DustDevil, env: DustDevilEnv, seconds: number,
  groundAt = dirt) {
  const emits: { x: number; y: number; z: number; vx: number; vy: number; vz: number }[] = [];
  for (let t = 0; t < seconds; t += 0.1) {
    devil.update(0.1, env, player, groundAt,
      (x, y, z, vx, vy, vz) => emits.push({ x, y, z, vx, vy, vz }), wind);
  }
  return emits;
}

describe('R138 — dust devils in dry wind (streets & ground)', () => {
  it('forms only in dry daylight: night, wet ground and rain kill it', () => {
    expect(dustDevilStrength(DRY)).toBeGreaterThan(0.5);
    expect(dustDevilStrength({ ...DRY, night: 1 })).toBe(0);
    expect(dustDevilStrength({ ...DRY, wet: 0.9 })).toBe(0);
    expect(dustDevilStrength({ ...DRY, rain: 0.5 })).toBe(0);
  });

  it('needs light-moderate wind: calm and storm both give nothing', () => {
    expect(dustDevilStrength({ ...DRY, wind01: 0.02 })).toBeLessThan(0.05);
    expect(dustDevilStrength({ ...DRY, wind01: 1, storm: 1 })).toBe(0);
    expect(dustDevilStrength({ ...DRY, gust: 1.5 }))
      .toBeGreaterThan(dustDevilStrength({ ...DRY, gust: 0.6 }));
  });

  it('feeds on loose ground, weakly on dusty paving, never on mud/water', () => {
    expect(dustDevilFeed('dirt')).toBe(1);
    expect(dustDevilFeed('soil')).toBe(1);
    expect(dustDevilFeed('gravel')).toBeGreaterThan(dustDevilFeed('asphalt'));
    expect(dustDevilFeed('asphalt')).toBeGreaterThan(0);
    expect(dustDevilFeed('mud')).toBe(0);
    expect(dustDevilFeed('water')).toBe(0);
  });

  it('spawns near the player after a cooldown and emits a rising spiral', () => {
    const devil = new DustDevil();
    const emits = run(devil, DRY, 40);
    expect(emits.length).toBeGreaterThan(100);
    // Column: base-heavy heights, upward velocity, tangential spin.
    const ys = emits.map((e) => e.y);
    expect(Math.min(...ys)).toBeLessThan(1);
    expect(Math.max(...ys)).toBeGreaterThan(4);
    expect(emits.every((e) => e.vy > 0)).toBe(true);
    expect(emits.some((e) => Math.hypot(e.vx, e.vz) > 3)).toBe(true);
    // Stands on a ring near the player, never on top of them.
    const near = emits.filter((e) => Math.hypot(e.x, e.z) < 70);
    expect(near.length).toBe(emits.length);
  });

  it('never forms at night or in rain, however long it runs', () => {
    for (const env of [{ ...DRY, night: 1 }, { ...DRY, rain: 0.6, wet: 0.9 }]) {
      const devil = new DustDevil();
      expect(run(devil, env, 90)).toHaveLength(0);
      expect(devil.active).toBe(false);
    }
  });

  it('will not stand on water/mud and dies when weather turns', () => {
    const wet = new DustDevil();
    expect(run(wet, DRY, 60, () => ({ kind: 'water' as GroundKind, height: 0 })))
      .toHaveLength(0);
    const devil = new DustDevil();
    run(devil, DRY, 30);
    expect(devil.active).toBe(true);
    run(devil, { ...DRY, rain: 0.7, wet: 0.95 }, 2);
    expect(devil.active).toBe(false);
    expect(devil.strength).toBe(0);
  });

  it('is rare and short-lived: one funnel, then a long quiet gap', () => {
    const devil = new DustDevil();
    let activeSeconds = 0;
    for (let t = 0; t < 180; t += 0.1) {
      devil.update(0.1, DRY, player, dirt, () => {}, wind);
      if (devil.active) activeSeconds += 0.1;
    }
    // At most a couple of 16-28 s funnels in three minutes.
    expect(activeSeconds).toBeGreaterThan(10);
    expect(activeSeconds).toBeLessThan(75);
  });

  it('hostile inputs stay finite; wiring reuses the pooled dust Points', () => {
    expect(dustDevilStrength({
      night: NaN, wet: Infinity, rain: -1, wind01: NaN, gust: NaN, storm: 9,
    })).toBe(0);
    const devil = new DustDevil();
    devil.update(NaN, DRY, player, dirt, () => {}, wind);
    devil.update(0.1, DRY, null, dirt, () => {}, wind);
    expect(devil.active).toBe(false);
    expect(explore).toContain('this.dustDevil.update(dt');
    expect(explore).toContain("this.envParticles.spawn('dust', x, y, z, vx, vy, vz, strength)");
    const r138 = envSrc.slice(envSrc.indexOf('ROUND 138'),
      envSrc.indexOf('Destructible props'));
    expect(r138).not.toContain('${'); // no shader/template placeholders
  });
});
