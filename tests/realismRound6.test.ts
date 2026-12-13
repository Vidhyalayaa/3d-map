import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { generateDemoCity } from '../src/data/demo';
import { buildCity } from '../src/scene/buildCity';
import { slabGeometry } from '../src/scene/landscape';
import { patchWaterGlint } from '../src/scene/visualPatches';
import { realUniforms, waterMaterial } from '../src/scene/realistic';
import { visualUniforms } from '../src/scene/colorMode';
import {
  applyTint, applyVehicleDetail, carVariantGeometry, vehicleGeometry, walkerGeometry,
} from '../src/scene/traffic';
import type { VehicleKind } from '../src/scene/trafficModel';

const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** Count vertices matching a predicate over (x, y, z, nx, ny, nz). */
const countVerts = (g: THREE.BufferGeometry, pred: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => boolean) => {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  let c = 0;
  for (let i = 0; i < p.count; i++) if (pred(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i))) c++;
  return c;
};

/** Count vertices whose vertex colour matches a hex (linear-space compare). */
const countColoured = (g: THREE.BufferGeometry, hex: string, pred: (y: number) => boolean) => {
  const c = new THREE.Color(hex);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  let n = 0;
  for (let i = 0; i < p.count; i++) {
    // 0.002 tolerance: hair colours are exact; the near-black blue glass
    // (#10141c) sits 0.003+ away in g/b and must not count as hair.
    if (pred(p.getY(i)) && Math.abs(col.getX(i) - c.r) < 0.002 && Math.abs(col.getY(i) - c.g) < 0.002 && Math.abs(col.getZ(i) - c.b) < 0.002) n++;
  }
  return n;
};

const fakeShader = () => ({
  vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <color_vertex>\n#include <begin_vertex>\n#include <defaultnormal_vertex>\n#include <project_vertex>',
  fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>\n#include <lights_fragment_end>\n#include <opaque_fragment>\nvoid main() {}',
  uniforms: {} as Record<string, unknown>,
});

const compile = (mat: THREE.Material) => {
  const s = fakeShader();
  mat.onBeforeCompile(s as never, undefined as never);
  return s;
};

describe('REALISM ROUND 6 — Part A: budget freeing', () => {
  it('ground slab is two groups / 12 tris with the same surfaces as the old box', () => {
    const g = slabGeometry(660, 660);
    expect(tris(g)).toBe(12);
    expect(g.groups).toHaveLength(2);
    expect(g.groups[0]).toMatchObject({ start: 0, count: 6, materialIndex: 0 });
    expect(g.groups[1]).toMatchObject({ start: 6, count: 30, materialIndex: 1 });
    // Top face (group 0) at y −0.01 facing up; base at −6.01.
    expect(countVerts(g, (_x, y, _z, _nx, ny) => Math.abs(y + 0.01) < 1e-6 && ny > 0.9)).toBe(6);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeCloseTo(-6.01, 5);
    expect(g.boundingBox!.max.y).toBeCloseTo(-0.01, 5);
    expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeCloseTo(660, 3);
  });

  it('demo ground mesh carries two materials (was six draw calls)', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const ground = group.getObjectByName('ground') as THREE.Mesh;
    expect(Array.isArray(ground.material)).toBe(true);
    expect((ground.material as THREE.Material[]).length).toBe(2);
    expect(tris(ground.geometry as THREE.BufferGeometry)).toBe(12);
  });

  it('trunks are 6-tri (3-sided open cylinders)', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const trunks = group.getObjectByName('trunks') as THREE.InstancedMesh;
    expect(trunks).toBeTruthy();
    expect(tris(trunks.geometry)).toBe(6);
  });

  it('sky dome uses 12×8 segments (168 tris; R92 reclaim, was 16×10/288)', () => {
    const src = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
    expect(src).toContain('SphereGeometry(8000, 12, 8)');
  });
});

describe('REALISM ROUND 6 — Part B: contact shadows', () => {
  const KINDS: VehicleKind[] = ['moto', 'car', 'bus', 'truck', 'bicycle', 'tempu'];

  it('every moving vehicle kind carries exactly one contact quad (6 up-facing verts under y 0.08)', () => {
    for (const kind of KINDS) {
      const g = vehicleGeometry(kind);
      expect(countVerts(g, (_x, y, _z, _nx, ny) => ny > 0.9 && y < 0.08), kind).toBe(6);
      g.dispose();
    }
    for (let v = 0; v < 4; v++) {
      const g = carVariantGeometry(v);
      expect(countVerts(g, (_x, y, _z, _nx, ny) => ny > 0.9 && y < 0.08), `car v${v}`).toBe(6);
      g.dispose();
    }
  });

  it('contact quads stay inside the body bounding box (dimension tests keep measuring bodywork)', () => {
    for (const kind of KINDS) {
      const g = vehicleGeometry(kind);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      const n = g.getAttribute('normal') as THREE.BufferAttribute;
      let qx = 0, qz = 0;
      for (let i = 0; i < p.count; i++) {
        if (n.getY(i) > 0.9 && p.getY(i) < 0.08) {
          qx = Math.max(qx, Math.abs(p.getX(i)));
          qz = Math.max(qz, Math.abs(p.getZ(i)));
        }
      }
      // Quad must not be the widest/longest part of the vehicle.
      expect(qx * 2, `${kind} quad width`).toBeLessThanOrEqual(b.max.x - b.min.x + 1e-6);
      expect(qz * 2, `${kind} quad length`).toBeLessThanOrEqual(b.max.z - b.min.z + 1e-6);
      g.dispose();
    }
  });

  it('detail shader clips the quad to an ellipse and darkens the centre', () => {
    const mat = applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }));
    applyVehicleDetail(mat, 'car', true, 0);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('vn.y > 0.9 && vp.y < 0.08');
    expect(s.fragmentShader).toContain('if (ce > 1.0 + caa) discard;');
    // REALISM ROUND 8 re-pin: centre darkening now eases 0.4 → 0.68 with
    // uVehNight (night softening); daytime value unchanged at 0.4.
    expect(s.fragmentShader).toContain('float cDark = mix(0.4, 0.68, uVehNight);');
    expect(s.fragmentShader).toContain('diffuseColor.rgb *= mix(1.8, cDark, cedge);');
  });

  it('walkers carry a contact disc at y 0.04 (2-tri diamond since People Realism)', () => {
    const g = walkerGeometry('#b07a52', false);
    expect(countVerts(g, (_x, y, _z, _nx, ny) => ny > 0.9 && Math.abs(y - 0.04) < 1e-6)).toBe(6);
    g.dispose();
  });
});

describe('REALISM ROUND 6 — Part B: hair on procedural heads', () => {
  it('walker heads wear a hair cap above the hairline, tagged with the head limb', () => {
    const g = walkerGeometry('#b07a52', false);
    // 8 tris = 24 verts of hair colour above y 1.55 (head top 1.73).
    // People Realism Round re-pin: +6 ponytail-fin verts above 1.55.
    // OVERHAUL PHASE 2 re-pin: +12 bun-fin hair verts above 1.55.
    expect(countColoured(g, '#241812', (y) => y > 1.55)).toBe(42);
    const limb = g.getAttribute('limb') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const hair = new THREE.Color('#241812');
    let tagged = 0;
    for (let i = 0; i < col.count; i++) {
      if (Math.abs(col.getX(i) - hair.r) < 0.002 && Math.abs(col.getZ(i) - hair.b) < 0.002 && limb.getX(i) === 6) tagged++;
    }
    expect(tagged).toBe(24); // hair yaws with the head
    g.dispose();
    const g2 = walkerGeometry('#8a5a3b', true);
    expect(countColoured(g2, '#120d0a', (y) => y > 1.55)).toBe(42); // Phase 2: + bun fin verts
    g2.dispose();
  });

  it('bicycle rider and tempu driver wear hair caps', () => {
    const bike = vehicleGeometry('bicycle', '#b07a52');
    expect(countColoured(bike, '#241812', (y) => y > 1.55)).toBe(24);
    bike.dispose();
    const tempu = vehicleGeometry('tempu', '#8a5a3b');
    // People Realism Round re-pin: driver cap (24) + both passenger
    // hair fins restored (2×12) = 48 hair verts above y 1.45.
    expect(countColoured(tempu, '#120d0a', (y) => y > 1.45)).toBe(48);
    tempu.dispose();
  });
});

describe('REALISM ROUND 6 — Part B: water glitter + wet banks', () => {
  it('shared glitter uniforms exist in both modes', () => {
    expect(visualUniforms.uGlitterDir.value).toBeInstanceOf(THREE.Vector3);
    expect(typeof visualUniforms.uGlitterAmt.value).toBe('number');
    expect(realUniforms.uGlitterDir.value).toBeInstanceOf(THREE.Vector3);
    expect(typeof realUniforms.uGlitterAmt.value).toBe('number');
  });

  it('stylised water computes view-dependent glitter and darkens the banks', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchWaterGlint(mat, true);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('uniform vec3 uGlitterDir;');
    expect(s.fragmentShader).toContain('vpGlitter = pow(max(dot(nW, hv), 0.0), 180.0)');
    expect(s.fragmentShader).toContain('outgoingLight += vec3(0.85, 0.92, 1.0) * vpGlitter * 1.5;');
    expect(s.fragmentShader).toContain('smoothstep(0.78, 1.0, abs(vLat))');
    expect(s.uniforms.uGlitterDir).toBe(visualUniforms.uGlitterDir);
    expect(s.uniforms.uGlitterAmt).toBe(visualUniforms.uGlitterAmt);
  });

  it('real-mode water mirrors the glitter and bank darkening', () => {
    const orig = new THREE.MeshStandardMaterial();
    orig.userData.waterFlow = 1;
    const mat = waterMaterial(orig);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('rGlitter = pow(max(dot(nW, hv), 0.0), 180.0)');
    expect(s.fragmentShader).toContain('outgoingLight += vec3(0.85, 0.92, 1.0) * rGlitter * 1.5;');
    expect(s.fragmentShader).toContain('smoothstep(0.78, 1.0, abs(vLat))');
    expect(s.uniforms.uGlitterDir).toBe(realUniforms.uGlitterDir);
  });
});
