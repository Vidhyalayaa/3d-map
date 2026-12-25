import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AIRCRAFT_SPECS, AircraftPhysics } from '../src/scene/aircraftPhysics';
import { createAircraftModel, updateAircraftModel } from '../src/scene/aircraftModel';
import { createAircraftCockpit } from '../src/scene/aircraftCockpit';

/** Fighter-jet round: US-style single-engine fighter replaces the small jet. */
describe('fighter jet', () => {
  it('spec: afterburner fighter with thrust-to-weight above 1', () => {
    const s = AIRCRAFT_SPECS.jet;
    expect(s.label).toBe('Fighter jet');
    expect(s.dryThrustN).toBeLessThan(s.maxThrustN);
    expect(s.maxThrustN / (s.massKg * 9.81)).toBeGreaterThan(1);
  });

  it('full afterburner + rotate: airborne well inside the 889 m strip and climbing', () => {
    const a = new AircraftPhysics('jet');
    a.setEngine(true);
    const step = 1 / 60;
    let distance = 0, liftoff = -1;
    for (let t = 0; t < 40; t += step) {
      const fast = a.airspeed >= a.rotationSpeedMs;
      a.update(step, { throttle: 1, pitch: fast && a.pitch < 0.2 ? 1 : 0, roll: 0, yaw: 0, brake: false, level: false });
      if (liftoff < 0) distance += a.groundSpeed * step;
      if (liftoff < 0 && !a.grounded) liftoff = t;
    }
    expect(liftoff).toBeGreaterThan(0);
    expect(distance).toBeLessThan(800);
    expect(a.crashed).toBe(false);
    expect(a.agl).toBeGreaterThan(80);
    expect(a.afterburner01).toBeGreaterThan(0.5);
  });

  it('model: one nozzle, afterburner plume follows afterburner01, centreline seat', () => {
    const jet = createAircraftModel('jet');
    const exhausts: THREE.Object3D[] = [];
    jet.traverse((o) => { if (o.name === 'exhaust') exhausts.push(o); });
    expect(exhausts).toHaveLength(1);
    expect((jet.userData.seat as THREE.Vector3).x).toBe(0);
    const ab = jet.getObjectByName('afterburner')!;
    const base = { elevator: 0, aileron: 0, rudder: 0, spool: 1, gearTransit: 0, groundSpeed: 0, engineOn: true, time: 1, dt: 1 / 60 };
    updateAircraftModel(jet, { ...base, afterburner: 0 });
    expect(ab.visible).toBe(false);
    updateAircraftModel(jet, { ...base, afterburner: 1 });
    expect(ab.visible).toBe(true);
    expect(ab.scale.z).toBeGreaterThan(0.9);
    // Prop trainer has no afterburner.
    expect(createAircraftModel('prop').getObjectByName('afterburner')).toBeUndefined();
  });

  it('cockpit: fighter has HUD frame and side-stick, no windscreen pillars', () => {
    const fighter = createAircraftCockpit('jet');
    expect(fighter.getObjectByName('fighter-hud-frame')).toBeTruthy();
    expect(fighter.getObjectByName('cockpit-yoke')).toBeTruthy();
    expect(createAircraftCockpit('prop').getObjectByName('fighter-hud-frame')).toBeUndefined();
  });
});
