import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  WHEEL_R, applyTint, applyVehicleDetail, vehicleGeometry,
} from '../src/scene/traffic';
import { VEHICLE_KINDS, type VehicleKind } from '../src/scene/trafficModel';

// Vehicle Round 2 — real-world quality vehicles (close-range detail).
// Everything here is fragment-shader detail in applyVehicleDetail plus
// three small geometry additions (car/truck antenna fins, truck exhaust
// stack, bus roof AC pod) funded by tempu canopy posts becoming
// crossed-quad fins. Shared instanced models per kind — no per-photograph
// reconstruction; variation is parametric (instance hash).

const fakeShader = () => ({
  vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <color_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
  fragmentShader: '#include <common>\n#include <color_fragment>\nvoid main() {}',
  uniforms: {} as Record<string, unknown>,
});

function compiled(kind: VehicleKind, limbs: boolean) {
  const mat = applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), kind, limbs);
  const s = fakeShader();
  mat.onBeforeCompile(s as never, undefined as never);
  mat.dispose();
  return s;
}

const tris = (g: THREE.BufferGeometry) => (g.getIndex() ? g.getIndex()!.count : g.getAttribute('position').count) / 3;

describe('Vehicle Round 2 — fresnel environment glass + clearcoat paint', () => {
  it('vertex captures the instance-aware view normal; fragment builds fresnel', () => {
    const s = compiled('car', true);
    expect(s.vertexShader).toContain('vVehViewNormal = transformedNormal;');
    expect(s.fragmentShader).toContain('pow(1.0 - abs(dot(normalize(vVehViewNormal), vDir)), 3.0)');
    // Environment reflection gradient on glass (sky top / ground bounce).
    expect(s.fragmentShader).toContain('uVehSkyZenith * 0.60'); // R96 live sky, was hardcoded day-blue
    expect(s.fragmentShader).toContain('0.22 + 0.70 * fres');
    // Metallic flake is fwidth-faded (Quality Round 2 band-limiting rule).
    expect(s.fragmentShader).toContain('flakeFade');
  });
});

describe('Vehicle Round 2 — body detail systems (car)', () => {
  it('arch recesses, panel gaps, badge, fuel cap, indicator, exhaust, wipers', () => {
    const s = compiled('car', true);
    for (const token of ['archIn', 'archAa', 'archLip', 'hoodGap', 'trunkGap', 'badge', 'fcD', 'sInd', 'soot', 'wiper', 'swheel']) {
      expect(s.fragmentShader, token).toContain(token);
    }
  });

  it('arch radius clears the tyre (no clipping through the body)', () => {
    const s = compiled('car', true);
    const m = s.fragmentShader.match(/archIn = 1\.0 - smoothstep\(([0-9.]+)/);
    expect(m, 'arch radius literal').not.toBeNull();
    expect(parseFloat(m![1])).toBeGreaterThan(WHEEL_R.car);
  });

  it('driver silhouette only in moving traffic; parked cars stay empty', () => {
    const moving = compiled('car', true).fragmentShader;
    const parked = compiled('car', false).fragmentShader;
    expect(moving).toContain('swheel');
    expect(moving).toContain('dHeadS');
    expect(parked).not.toContain('swheel');
    expect(parked).not.toContain('dHeadS');
    // Parked vehicles still get the body/wheel detail systems.
    expect(parked).toContain('archIn');
    expect(parked).toContain('lug');
  });
});

describe('Vehicle Round 2 — wheels (all kinds)', () => {
  it('brake disc, lug nuts, second sidewall ring, contact patch, scuff', () => {
    for (const kind of VEHICLE_KINDS) {
      const s = compiled(kind, true);
      for (const token of ['disc', 'lug', 'ring2', 'contact', 'scuff', 'tyreZone']) {
        expect(s.fragmentShader, `${kind}:${token}`).toContain(token);
      }
    }
  });
});

describe('Vehicle Round 2 — per-kind systems', () => {
  it('bus: passenger heads at hash-occupied seats; truck: driver + soot', () => {
    const bus = compiled('bus', true).fragmentShader;
    expect(bus).toContain('pHead');
    expect(bus).toContain('seatI');
    const truck = compiled('truck', true).fragmentShader;
    expect(truck).toContain('swheel');
    expect(truck).toContain('soot');
  });

  it('moto: exhaust pipe/muffler + cooling fins, no glass systems; bicycle minimal', () => {
    const moto = compiled('moto', true).fragmentShader;
    expect(moto).toContain('pipe');
    expect(moto).toContain('muff');
    expect(moto).toContain('fins');
    expect(moto).not.toContain('swheel');
    expect(moto).not.toContain('archIn');
    const bike = compiled('bicycle', true).fragmentShader;
    expect(bike).not.toContain('archIn');
    expect(bike).not.toContain('swheel');
  });
});

describe('Vehicle Round 2 — geometry additions inside the same meshes', () => {
  it('per-kind triangle counts (antenna fins, AC pod, exhaust stack, tempu fin posts)', () => {
    // Vehicle Completion re-pin (see detailRound4 for the breakdown):
    // mirrors + interiors added, bicycle wheels 6-segment, tempu reshaped.
    // Realism Round 6 re-pin: moto −26 net (6-seg wheels, leg fins, contact quad),
    // truck +2 (contact quad), bicycle +10 (hair + contact quad), tempu
    // +2 net (6-seg front wheel, driver hair cap, contact quad).
    expect(tris(vehicleGeometry('moto'))).toBe(396);
    // Realism Round 7 re-pin (Part A): car/bus/truck wheel caps 8→6 segs
    // (band stays 8; fragment circle-clip keeps caps round) — −8 per kind.
    expect(tris(vehicleGeometry('car'))).toBe(518); // sedan variant + door panel (Completion R3) − 8 (R7 caps)
    expect(tris(vehicleGeometry('bus'))).toBe(528); // + interior benches − 8 (R7 caps)
    expect(tris(vehicleGeometry('truck'))).toBe(554); // + cab interior + contact quad (R6) − 8 (R7 caps)
    expect(tris(vehicleGeometry('bicycle'))).toBe(272); // 6-segment wheels + hair + contact quad (R6) + rider arms − leg fins (People Realism)
    expect(tris(vehicleGeometry('tempu'))).toBe(438); // Bajaj RE reshape + driver hair + contact quad (R6) + driver arms + passenger hair fins (People Realism)
  });

  it('car antenna fin and bus AC pod reach their roof lines; tyres still touch y=0', () => {
    const car = vehicleGeometry('car');
    car.computeBoundingBox();
    expect(car.boundingBox!.max.y).toBeGreaterThan(1.68); // fin top 1.69
    const bus = vehicleGeometry('bus');
    bus.computeBoundingBox();
    expect(bus.boundingBox!.max.y).toBeGreaterThan(3.15); // AC pod top 3.22
    for (const kind of VEHICLE_KINDS) {
      const g = vehicleGeometry(kind);
      g.computeBoundingBox();
      expect(Math.abs(g.boundingBox!.min.y), `${kind} ground contact`).toBeLessThan(0.002);
      g.dispose();
    }
  });

  it('truck exhaust stack stands behind the cab on the +x side', () => {
    const g = vehicleGeometry('truck');
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    let found = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (x > 0.98 && x < 1.12 && z > 1.43 && z < 1.57 && y > 2.5) found++;
    }
    expect(found).toBeGreaterThan(0);
    g.dispose();
  });
});
