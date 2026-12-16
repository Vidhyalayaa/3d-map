import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  PAINT_PARAMS, horizonReflection, archShadow, panelShade,
} from '../src/scene/vehicleRealism';
import { createDriveVehicle } from '../src/scene/driveVehicles';

const names = (root: THREE.Object3D) => {
  const out: string[] = [];
  root.traverse((o) => out.push(o.name));
  return out;
};

describe('R106 vehicles look more real', () => {
  it('horizon reflection peaks on vertical panels, sky on roofs', () => {
    expect(horizonReflection(0.08, 0.6)).toBeGreaterThan(horizonReflection(-0.8, 0.6));
    expect(horizonReflection(1, 0.8)).toBeGreaterThan(horizonReflection(0.2, 0.1));
    expect(horizonReflection(NaN, Infinity)).toBeGreaterThanOrEqual(0);
    expect(horizonReflection(5, 5)).toBeLessThanOrEqual(1);
  });
  it('arch shadow deepest at crown, zero at lip, hostile-safe', () => {
    expect(archShadow(0)).toBeGreaterThan(archShadow(0.6));
    expect(archShadow(1)).toBe(0);
    expect(archShadow(NaN)).toBe(0);
  });
  it('panel shade rolls highlight across mid-panel', () => {
    expect(panelShade(0.5)).toBeGreaterThan(panelShade(0));
    expect(panelShade(0.5)).toBeGreaterThan(panelShade(1));
    expect(panelShade(NaN)).toBeGreaterThan(0.85);
  });
  it('paint sharper clearcoat than R104', () => {
    expect(PAINT_PARAMS.roughness).toBeLessThanOrEqual(0.32);
    expect(PAINT_PARAMS.clearcoatRoughness).toBeLessThanOrEqual(0.07);
    expect(PAINT_PARAMS.envMapIntensity).toBeGreaterThanOrEqual(1.5);
  });
  it('drive car carries R106 physical details both sides', () => {
    const n = names(createDriveVehicle('car'));
    for (const k of ['r106-rain-visor', 'r106-mirror-indicator',
      'r106-bumper-rub-front', 'r106-bumper-rub-rear',
      'r106-door-edge-guard', 'r106-sill-scuff']) {
      expect(n.filter((x) => x === k).length).toBe(2);
    }
  });
  it('bus gets rubbing strips/mirror indicators, no rain visor', () => {
    const n = names(createDriveVehicle('bus'));
    expect(n).toContain('r106-bumper-rub-front');
    expect(n).not.toContain('r106-rain-visor');
  });
});
