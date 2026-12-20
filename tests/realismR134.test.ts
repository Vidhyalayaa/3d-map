import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DIESEL_EXHAUST_MAX_DIST_M, npcDieselExhaust } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const cityScene = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const explore = readFileSync(new URL('../src/scene/explore.ts', import.meta.url), 'utf8');

describe('R134 — NPC diesel exhaust (traffic/vehicles)', () => {
  it('bus pulling away exhales a dark visible puff', () => {
    const e = npcDieselExhaust('bus', 1.5, 1.4);
    expect(e.rate).toBeGreaterThan(20);
    expect(e.darkness).toBeGreaterThan(0.7);
    expect(e.opacity).toBeGreaterThan(0.4);
    expect(e.exitSpeed).toBeGreaterThan(3);
  });
  it('truck under hard acceleration exhales too', () => {
    const e = npcDieselExhaust('truck', 4, 1.5);
    expect(e.rate).toBeGreaterThan(15);
    expect(e.darkness).toBeGreaterThan(0.6);
  });
  it('petrol kinds never exhale diesel smoke', () => {
    for (const k of ['car', 'tempu', 'moto', 'bicycle'] as const) {
      expect(npcDieselExhaust(k, 1, 2).rate).toBe(0);
    }
  });
  it('idle, cruise and braking stay near-clear (no constant smoke)', () => {
    expect(npcDieselExhaust('bus', 0, 0).rate).toBe(0);
    expect(npcDieselExhaust('bus', 9, 0.1).rate).toBe(0);
    expect(npcDieselExhaust('truck', 6, -1.5).rate).toBe(0);
    expect(npcDieselExhaust('bus', 3, 0.3).rate).toBe(0);
  });
  it('pull-away reads stronger than the same accel at speed', () => {
    const slow = npcDieselExhaust('bus', 1, 1.4);
    const fast = npcDieselExhaust('bus', 13, 1.4);
    expect(slow.rate).toBeGreaterThan(fast.rate);
    expect(slow.darkness).toBeGreaterThan(fast.darkness);
    expect(fast.rate).toBeGreaterThan(0); // hard accel still puffs
  });
  it('gentle acceleration is a faint breath, not a cloud', () => {
    const e = npcDieselExhaust('bus', 2, 0.6);
    expect(e.rate).toBeGreaterThan(0);
    expect(e.opacity).toBeLessThan(0.35);
  });
  it('hostile input is safe and bounded', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const e = npcDieselExhaust('bus', bad, bad);
      expect(e.rate).toBe(0);
      expect(Number.isFinite(e.darkness)).toBe(true);
    }
    const e = npcDieselExhaust('truck', -5, 99);
    expect(e.rate).toBeLessThanOrEqual(30);
    expect(e.opacity).toBeLessThanOrEqual(0.62);
  });
  it('wiring: real outlet, pooled FX, distance + mode gate', () => {
    expect(DIESEL_EXHAUST_MAX_DIST_M).toBe(90);
    expect(traffic).toContain('if (ex.rate > 0 && !v.claimed && v.fade > 0.6 && this.onDieselExhaust)');
    expect(traffic).toContain('Math.abs(det.rearZ)');
    expect(cityScene).toContain('this.traffic.onDieselExhaust = (x, y, z, vx, vz, rate, darkness, opacity, dt) => {');
    expect(cityScene).toContain("if (this.exploration.mode === 'map') return;");
    expect(cityScene).toContain('if (dx * dx + dz * dz > 90 * 90) return;');
    expect(explore).toContain('this.fx.emitExhaust(x, y, z, vx, 0.25, vz, rate, darkness, opacity, dt);');
  });
});
