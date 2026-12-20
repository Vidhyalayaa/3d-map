import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cropStageFor } from '../src/scene/visualPatches';

const vp = readFileSync(new URL('../src/scene/visualPatches.ts', import.meta.url), 'utf8');
const real = readFileSync(new URL('../src/scene/realistic.ts', import.meta.url), 'utf8');

describe('R133 — field crop stages (vegetation)', () => {
  it('hash bands pick rows / stubble / fallow / green', () => {
    expect(cropStageFor(0.1, 0).stage).toBe('rows');
    expect(cropStageFor(0.4, 0).stage).toBe('stubble');
    expect(cropStageFor(0.58, 0).stage).toBe('fallow');
    expect(cropStageFor(0.9, 0).stage).toBe('green');
  });
  it('only the chosen stage carries strength', () => {
    const r = cropStageFor(0.1, 0);
    expect(r.rows).toBe(1); expect(r.stubble).toBe(0); expect(r.fallow).toBe(0);
    const g = cropStageFor(0.9, 0);
    expect(g.rows + g.stubble + g.fallow).toBe(0);
  });
  it('wet ground soaks stubble/fallow back, rows soften less', () => {
    expect(cropStageFor(0.4, 1).stubble).toBeCloseTo(0.25);
    expect(cropStageFor(0.58, 1).fallow).toBeCloseTo(0.3);
    expect(cropStageFor(0.1, 1).rows).toBeCloseTo(0.65);
  });
  it('row angle is one of four field bearings', () => {
    for (const h of [0, 0.13, 0.27, 0.33, 0.5, 0.99]) {
      const a = cropStageFor(h, 0).rowAngle / (Math.PI / 4);
      expect(Math.abs(a - Math.round(a))).toBeLessThan(1e-9);
      expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(4);
    }
  });
  it('hostile input is safe and defaults to plain green', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const s = cropStageFor(bad, bad);
      expect(s.stage).toBe('green');
      expect(Number.isFinite(s.rows + s.stubble + s.fallow + s.rowAngle)).toBe(true);
    }
  });
  it('stylised shader mirrors stages, park/scrub/plantation excluded', () => {
    expect(vp).toContain('cropFieldM = greenish * (1.0 - meadowMask) * (1.0 - parkMask) * (1.0 - scrubMask) * (1.0 - plantMask)'); // R148 meadow excluded too
    expect(vp).toContain('vpHash(cropCell + 311.0)');
    expect(vp).toContain('groundToneR149');
  });
  it('real-mode shader mirrors the same cells and thresholds', () => {
    expect(real).toContain('rHash(cropCell + 311.0)');
    expect(real).toContain('step(cropH, 0.34)');
    expect(real).toContain('cropFieldM = fieldM * (1.0 - plantMask)');
    expect(real).toContain('real133-');
  });
  it('no uninterpolated template fragments in new shader code', () => {
    for (const src of [vp, real]) {
      const i = src.indexOf('ROUND 133 crop-stage');
      expect(i).toBeGreaterThan(0);
      expect(src.slice(i, i + 2200).replaceAll('${MEADOW_GREEN}', '')).not.toContain('${'); // R148 intended interpolation only
    }
  });
});
