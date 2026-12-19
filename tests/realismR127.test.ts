import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { npcWiperSweepFor } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const colorMode = readFileSync(new URL('../src/scene/colorMode.ts', import.meta.url), 'utf8');
const cityScene = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');

describe('R127 — NPC windscreen wiper sweep (vehicles/weather)', () => {
  it('dry or trace rain keeps blades parked', () => {
    for (const rain of [0, 0.02, 0.04]) {
      for (const t of [0, 0.7, 3.1, 19.4]) expect(npcWiperSweepFor(rain, t, 0.3)).toBe(0);
    }
  });

  it('heavy rain sweeps through a full bounded arc', () => {
    let max = 0;
    for (let t = 0; t < 4; t += 0.02) max = Math.max(max, npcWiperSweepFor(1, t, 0));
    expect(max).toBeGreaterThan(1.0);
    expect(max).toBeLessThanOrEqual(1.15);
  });

  it('drizzle is intermittent: parked pauses inside the cycle', () => {
    let parked = 0, sweeping = 0;
    for (let t = 0; t < 60; t += 0.02) {
      if (npcWiperSweepFor(0.08, t, 0) === 0) parked++; else sweeping++;
    }
    expect(parked).toBeGreaterThan(sweeping); // long pause, short sweep
    expect(sweeping).toBeGreaterThan(0);
  });

  it('heavy rain pauses far less than drizzle', () => {
    const parkedShare = (rain: number) => {
      let parked = 0, n = 0;
      for (let t = 0; t < 10; t += 0.02) { n++; if (npcWiperSweepFor(rain, t, 0) === 0) parked++; }
      return parked / n;
    };
    expect(parkedShare(1)).toBeLessThan(parkedShare(0.08) / 2);
  });

  it('per-vehicle phase desyncs a queue', () => {
    const angles = [0, 0.25, 0.5, 0.75].map((ph) => npcWiperSweepFor(0.8, 1.3, ph));
    expect(new Set(angles.map((a) => a.toFixed(3))).size).toBeGreaterThan(2);
  });

  it('hostile input is safe and bounded', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(npcWiperSweepFor(bad, 1, 0)).toBe(0);
      const a = npcWiperSweepFor(0.9, bad, bad);
      expect(Number.isFinite(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1.15);
    }
    expect(npcWiperSweepFor(5, 1, 0)).toBeLessThanOrEqual(1.15); // rain clamped
  });

  it('shader mirrors the pure constants and gates on moving traffic', () => {
    expect(traffic).toContain('float wRate = 0.35 + 0.85 * uVehRain;');
    expect(traffic).toContain('float wDuty = 0.35 + 0.65 * min(1.0, uVehRain * 1.6);');
    expect(traffic).toContain('wiperAng = 1.15 * wTri * wTri * (3.0 - 2.0 * wTri);');
    expect(traffic).toContain('vehdetail-r96-r113-r127-r129');
    // swept sector clears the R96 runnels
    expect(traffic).toContain('(1.0 - 0.85 * vehCleared)');
  });

  it('live rain uniform is shared and driven per frame (not wetness)', () => {
    expect(colorMode).toContain('uRain: { value: 0 }');
    expect(cityScene).toContain('visualUniforms.uRain.value = this.weather.rain;');
    expect(traffic).toContain('shader.uniforms.uVehRain = visualUniforms.uRain;');
    expect(traffic).toContain('shader.uniforms.uVehTime = visualUniforms.uTime;');
  });
});
