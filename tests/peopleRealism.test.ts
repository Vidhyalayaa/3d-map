import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applyLimbMotion, applyTint, vehicleGeometry, walkerGeometry,
  VEHICLE_LIMBS, WALKER_LIMBS,
} from '../src/scene/traffic';
import { patchSkinSoft } from '../src/scene/humanModel';

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

const countTag = (g: THREE.BufferGeometry, tag: number) => {
  const limb = g.getAttribute('limb') as THREE.BufferAttribute;
  let n = 0;
  for (let i = 0; i < limb.count; i++) if (limb.getX(i) === tag) n++;
  return n;
};

const countColoured = (g: THREE.BufferGeometry, hex: string, pred: (x: number, y: number, z: number) => boolean) => {
  const c = new THREE.Color(hex);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  let n = 0;
  for (let i = 0; i < p.count; i++) {
    if (pred(p.getX(i), p.getY(i), p.getZ(i)) && Math.abs(col.getX(i) - c.r) < 0.002 && Math.abs(col.getY(i) - c.g) < 0.002 && Math.abs(col.getZ(i) - c.b) < 0.002) n++;
  }
  return n;
};

const DOTNL = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';

const fakeShader = () => ({
  vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <color_vertex>\n#include <begin_vertex>\n#include <defaultnormal_vertex>\n#include <project_vertex>',
  fragmentShader: `#include <common>\n#include <color_fragment>\n${DOTNL}\n#include <lights_fragment_end>\n#include <opaque_fragment>\nvoid main() {}`,
  uniforms: {} as Record<string, unknown>,
});

const compile = (mat: THREE.Material) => {
  const s = fakeShader();
  mat.onBeforeCompile(s as never, undefined as never);
  return s;
};

describe('People Realism Round — walker geometry', () => {
  // OVERHAUL PHASE 2 documented re-baseline: +48 tris of Nepali cast
  // accessory fins (tags 20-31, collapsed per archetype in shader).
  it('walker is 126 tris plain / 130 with backpack (cast fins + R130 umbrella)', () => {
    expect(tris(walkerGeometry('#b07a52', false))).toBe(126); // R130 umbrella +12
    expect(tris(walkerGeometry('#b07a52', true))).toBe(130); // R130 umbrella +12
  });

  it('arms split at the elbow: sleeve fins (tags 1/2) + skin forearm fins (tags 10/11)', () => {
    const g = walkerGeometry('#b07a52', false);
    expect(countTag(g, 1)).toBe(12); // sleeve fin: 4 tris
    expect(countTag(g, 2)).toBe(12);
    expect(countTag(g, 10)).toBe(12); // forearm fin: 4 tris
    expect(countTag(g, 11)).toBe(12);
    // Forearm fins carry the exact skin colour (bare arms / short sleeves).
    expect(countColoured(g, '#b07a52', (x, y) => Math.abs(x) > 0.2 && y > 0.85 && y < 1.2)).toBe(24);
    g.dispose();
  });

  it('ponytail fin (tag 12) sits at the back of the head in hair colour', () => {
    const g = walkerGeometry('#8a5a3b', false);
    expect(countTag(g, 12)).toBe(12);
    expect(countColoured(g, '#120d0a', (_x, y, z) => z < -0.1 && y > 1.35)).toBeGreaterThan(0);
    g.dispose();
  });
});

describe('People Realism Round — walker shaders', () => {
  it('cloth tint adds skin-tone ramp, hair variety, trouser hues, shoe band, wrap light', () => {
    const s = compile(applyTint(new THREE.MeshLambertMaterial(), true));
    expect(s.vertexShader).toContain('0.74 + floor(sHash * 5.0) * 0.12'); // skin ramp
    expect(s.vertexShader).toContain('hMul'); // hair colour shift
    expect(s.vertexShader).toContain('tShift'); // trouser hue family
    expect(s.fragmentShader).toContain('shoeCol'); // shoe/sandal band
    expect(s.fragmentShader).toContain('collar'); // hem/collar lines
    expect(s.fragmentShader).toContain('( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35'); // wrap
    expect(s.fragmentShader).not.toContain(DOTNL); // hard terminator replaced
  });

  it('non-cloth tint (vehicles) keeps the plain terminator and no skin ramp', () => {
    const s = compile(applyTint(new THREE.MeshLambertMaterial(), false));
    expect(s.vertexShader).not.toContain('sHash');
    expect(s.fragmentShader).toContain(DOTNL);
  });

  it('walker limb shader flexes elbows, nods the head, collapses the ponytail by hash', () => {
    const s = compile(applyLimbMotion(applyTint(new THREE.MeshLambertMaterial(), true), WALKER_LIMBS));
    expect(s.vertexShader).toContain('limb > 9.5 && limb < 11.5'); // forearm block
    expect(s.vertexShader).toContain('sin(aPhase * 2.0)'); // head nod
    expect(s.vertexShader).toContain('hsHash'); // ponytail selection
    expect(WALKER_LIMBS.elbows).toBe(true);
  });

  it('vehicle limb shader has no elbow block (kinds unchanged)', () => {
    const s = compile(applyLimbMotion(applyTint(new THREE.MeshLambertMaterial()), VEHICLE_LIMBS));
    expect(s.vertexShader).not.toContain('limb > 9.5');
    expect(VEHICLE_LIMBS.elbows).toBeFalsy();
  });
});

describe('People Realism Round — riders', () => {
  it('bicycle rider has arms reaching to the handlebar (272 tris, R90 tube frame)', () => {
    const g = vehicleGeometry('bicycle', '#b07a52');
    expect(tris(g)).toBe(272) // R90 tube frame + lofted rider;
    // Skin-coloured arm fins ahead of the torso, grip height ~1 m.
    expect(countColoured(g, '#b07a52', (_x, y, z) => z > 0.3 && y > 0.9 && y < 1.5)).toBeGreaterThan(0);
    g.dispose();
  });

  it('tempu driver has arms to the bar; passengers wear hair fins (438 tris, R90 loft)', () => {
    const g = vehicleGeometry('tempu', '#8a5a3b');
    expect(tris(g)).toBe(438) // R90 lofted body/cowl/canopy;
    expect(countColoured(g, '#8a5a3b', (_x, y, z) => z > 0.7 && y > 0.95 && y < 1.4)).toBeGreaterThan(0);
    g.dispose();
  });
});

describe('People Realism Round — rigged cast skin', () => {
  it('patchSkinSoft wraps direct light and floors roughness at 0.62 (R91)', () => {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.3 });
    patchSkinSoft(mat);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35');
    expect(mat.roughness).toBe(0.62); // ROUND 91 matte floor raised
    expect(mat.customProgramCacheKey()).toBe('cast-skin-wrap-pore'); // ROUND 91 pore noise
  });

  it('patchSkinSoft is idempotent and leaves rough skin alone', () => {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    patchSkinSoft(mat);
    const key = mat.customProgramCacheKey();
    patchSkinSoft(mat);
    expect(mat.roughness).toBe(0.85);
    expect(mat.customProgramCacheKey()).toBe(key);
  });
});
