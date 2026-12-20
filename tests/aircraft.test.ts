import { describe, expect, it, vi } from 'vitest';
import { Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CityData } from '../src/data/types';
import {
  AIRCRAFT_SPECS, AircraftPhysics, assessAircraftTouchdown,
  rotationSpeed, runwayGuidance, stallSpeed, type AircraftClass, type AircraftInput,
} from '../src/scene/aircraftPhysics';
import { createAircraftModel, updateAircraftModel } from '../src/scene/aircraftModel';
import {
  aircraftReadings, createAircraftCockpit, updateAircraftCockpit,
} from '../src/scene/aircraftCockpit';
import { aircraftAudioGain, aircraftHz } from '../src/scene/worldAudio';
import { Explore } from '../src/scene/explore';

const idle: AircraftInput = { throttle: 0, pitch: 0, roll: 0, yaw: 0 };
const run = (a: AircraftPhysics, seconds: number, input = idle) => {
  for (let t = 0; t < seconds; t += 1 / 60) a.update(1 / 60, input);
};

/** Full-throttle takeoff roll; returns liftoff distance. */
function takeoff(kind: AircraftClass): { a: AircraftPhysics; liftoffM: number } {
  const a = new AircraftPhysics(kind);
  a.setEngine(true);
  let dist = 0, liftoffM = 0;
  const prev = a.position.clone();
  for (let t = 0; t < 60; t += 1 / 60) {
    const pitch = a.grounded ? (a.airspeed > a.rotationSpeedMs ? 0.8 : 0) : 0.4;
    a.update(1 / 60, { ...idle, throttle: 1, pitch });
    dist += a.position.distanceTo(prev);
    prev.copy(a.position);
    if (a.grounded) liftoffM = dist;
    if (!a.grounded && a.agl > 30) break;
  }
  return { a, liftoffM };
}

describe('aircraft physics (Round 77)', () => {
  it('two handling classes: jet heavier, faster stall/rotation, slower spool', () => {
    expect(AIRCRAFT_SPECS.jet.massKg).toBeGreaterThan(AIRCRAFT_SPECS.prop.massKg);
    expect(stallSpeed(AIRCRAFT_SPECS.jet)).toBeGreaterThan(stallSpeed(AIRCRAFT_SPECS.prop) + 10);
    expect(rotationSpeed(AIRCRAFT_SPECS.jet)).toBeGreaterThan(rotationSpeed(AIRCRAFT_SPECS.prop));
    const prop = new AircraftPhysics('prop'); prop.setEngine(true); prop.throttle = 1;
    const jet = new AircraftPhysics('jet'); jet.setEngine(true); jet.throttle = 1;
    run(prop, 1); run(jet, 1);
    expect(prop.spool).toBeGreaterThan(jet.spool + 0.15); // spool lag differs
    expect(jet.spool).toBeGreaterThan(0.2);
  });

  it('both classes take off within the real 884 m strip and climb', () => {
    for (const kind of ['prop', 'jet'] as AircraftClass[]) {
      const { a, liftoffM } = takeoff(kind);
      expect(a.grounded).toBe(false);
      expect(a.agl).toBeGreaterThan(30);
      expect(liftoffM).toBeGreaterThan(60);
      expect(liftoffM).toBeLessThan(600); // inside 884 m with margin
      expect(a.airspeed).toBeGreaterThan(a.stallSpeedMs);
      expect(a.crashed).toBe(false);
    }
  });

  it('no rotation below Vr and no liftoff at taxi speed', () => {
    const a = new AircraftPhysics('prop');
    a.setEngine(true);
    run(a, 2.2, { ...idle, throttle: 1, pitch: 1 });
    expect(a.grounded).toBe(true);
    expect(a.pitch).toBeLessThan(0.03);
    expect(a.position.y).toBeCloseTo(AIRCRAFT_SPECS.prop.groundHeightM);
  });

  it('ground steering turns the nose; brakes stop the roll', () => {
    const a = new AircraftPhysics('prop');
    a.setEngine(true); a.throttle = 0.55; a.spool = 0.55;
    run(a, 4, idle);
    expect(a.groundSpeed).toBeGreaterThan(4);
    const yaw0 = a.yaw;
    run(a, 2, { ...idle, yaw: 1 }); // steer right
    expect(a.heading).toBeGreaterThan(3); // heading increases turning right
    expect(a.yaw).toBeLessThan(yaw0);
    a.throttle = 0;
    run(a, 6, { ...idle, brake: true });
    expect(a.groundSpeed).toBeLessThan(0.4);
    expect(a.grounded).toBe(true);
  });

  it('stall: warning precedes the break, nose drops, recovery by lowering nose', () => {
    const { a } = takeoff('prop');
    run(a, 8, { ...idle, throttle: -1, pitch: 0.05 });
    let warned = false;
    for (let t = 0; t < 30 && !a.stalled; t += 1 / 60) {
      a.update(1 / 60, { ...idle, throttle: -1, pitch: 0.95 });
      if (a.stallWarning) warned = true;
    }
    expect(warned).toBe(true);
    expect(a.stalled).toBe(true);
    expect(a.alpha).toBeGreaterThan(0.26);
    const pitchAtStall = a.pitch;
    run(a, 3, { ...idle, throttle: 1, pitch: -0.7 });
    expect(a.stalled).toBe(false);
    expect(a.pitch).toBeLessThan(pitchAtStall);
    expect(a.crashed).toBe(false);
  });

  it('surface authority scales with airspeed; bank makes a coordinated turn', () => {
    const slow = new AircraftPhysics('prop');
    slow.grounded = false; slow.position.y = 200;
    slow.velocity.set(0, 0, -17);
    run(slow, 1, { ...idle, roll: 1 });
    const fast = new AircraftPhysics('prop');
    fast.grounded = false; fast.position.y = 200;
    fast.velocity.set(0, 0, -55);
    run(fast, 1, { ...idle, roll: 1 });
    expect(Math.abs(fast.roll)).toBeGreaterThan(Math.abs(slow.roll) + 0.08);
    const h0 = fast.heading;
    run(fast, 5, { ...idle, roll: 0.55, pitch: 0.25, throttle: 1 });
    expect(fast.roll).toBeLessThan(-0.3); // banked right (scene convention)
    expect(fast.heading).toBeGreaterThan(h0 + 18); // turned right
  });

  it('gear: retract refused on ground, transit + drag in flight, gear-up damage', () => {
    const a = new AircraftPhysics('jet');
    expect(a.setGear(false)).toBe(false);
    expect(a.gearDown).toBe(true);
    const { a: flying } = takeoff('jet');
    expect(flying.setGear(false)).toBe(true);
    run(flying, 2, { ...idle, pitch: 0.2 });
    expect(flying.gearTransit).toBeGreaterThan(0.3);
    expect(flying.gearTransit).toBeLessThan(0.75); // still transiting
    run(flying, 4, { ...idle, pitch: 0.2 });
    expect(flying.gearTransit).toBeCloseTo(0);
    // Gear-up arrival damages but does not crash at low sink.
    const belly = new AircraftPhysics('prop');
    belly.grounded = false; belly.gearDown = false; belly.gearTransit = 0;
    belly.position.set(0, 26, 0);
    belly.velocity.set(0, -1.2, -stallSpeed(AIRCRAFT_SPECS.prop) * 1.3);
    for (let t = 0; t < 40 && !belly.grounded && !belly.crashed; t += 1 / 60) {
      belly.update(1 / 60, { ...idle, pitch: belly.agl < 7 ? 0.5 : 0 });
    }
    expect(belly.crashed).toBe(false);
    expect(belly.lastTouchdown).toBe('hard');
    expect(belly.damage).toBeGreaterThan(0.35);
  });

  it('touchdown classification gentle/firm/hard/crash', () => {
    expect(assessAircraftTouchdown(-0.8, 0.02, 0.08, 0.4, true).kind).toBe('gentle');
    expect(assessAircraftTouchdown(-2.4, 0.05, 0.05, 0.5, true).kind).toBe('firm');
    expect(assessAircraftTouchdown(-4.2, 0.1, 0.02, 1, true).kind).toBe('hard');
    expect(assessAircraftTouchdown(-7.5, 0, 0.05, 0, true).kind).toBe('crash');
    expect(assessAircraftTouchdown(-1, 0, 0.05, 0, false).damage).toBeGreaterThan(0.4);
    expect(assessAircraftTouchdown(-1, 0.7, 0.05, 0, true).kind).toBe('crash');
  });

  it('flare landing is gentle for both classes; never through the ground', () => {
    for (const kind of ['prop', 'jet'] as AircraftClass[]) {
      const a = new AircraftPhysics(kind);
      a.setEngine(true); a.throttle = 0.35; a.spool = 0.35;
      a.grounded = false;
      a.position.set(0, 60, 600);
      a.velocity.set(0, -2, -stallSpeed(AIRCRAFT_SPECS[kind]) * 1.35);
      let minY = Infinity;
      for (let t = 0; t < 40 && !a.grounded && !a.crashed; t += 1 / 60) {
        a.update(1 / 60, {
          ...idle,
          throttle: a.agl < 25 ? -1 : 0,
          pitch: a.agl < 9 ? 0.55 : 0.02, // flare
        });
        minY = Math.min(minY, a.position.y);
      }
      expect(a.crashed).toBe(false);
      expect(a.lastTouchdown).toBe('gentle');
      expect(a.damage).toBe(0);
      expect(minY).toBeGreaterThanOrEqual(AIRCRAFT_SPECS[kind].groundHeightM - 0.001);
    }
  });

  it('headwind raises airspeed on the roll; turbulence is deterministic', () => {
    const calm = new AircraftPhysics('prop'); calm.setEngine(true);
    const windy = new AircraftPhysics('prop'); windy.setEngine(true);
    windy.wind.set(0, 0, 8); // headwind for -Z travel
    run(calm, 5, { ...idle, throttle: 1 });
    run(windy, 5, { ...idle, throttle: 1 });
    expect(windy.airspeed).toBeGreaterThan(calm.airspeed + 3);
    const mk = () => {
      const a = new AircraftPhysics('jet');
      a.grounded = false; a.position.y = 300; a.velocity.set(0, 0, -70);
      a.turbulence = 0.8; a.throttle = 0.6; a.spool = 0.6; a.setEngine(true);
      return a;
    };
    const t1 = mk(), t2 = mk(), smooth = mk(); smooth.turbulence = 0;
    run(t1, 6, { ...idle, pitch: 0.05 });
    run(t2, 6, { ...idle, pitch: 0.05 });
    run(smooth, 6, { ...idle, pitch: 0.05 });
    expect(t1.position.equals(t2.position)).toBe(true); // no RNG stream
    expect(t1.position.distanceTo(smooth.position)).toBeGreaterThan(0.5);
  });

  it('runway guidance: centreline, lateral side, heading error', () => {
    const runway = { x: 0, z: 0, yaw: 0, lengthM: 884, widthM: 30 };
    const centred = runwayGuidance(0, 100, 0, runway);
    expect(centred.onRunway).toBe(true);
    expect(centred.aligned).toBe(true);
    expect(centred.runwayHeadingDeg).toBeCloseTo(0);
    const right = runwayGuidance(22, -45, 0, runway); // parked spot
    expect(right.lateralM).toBeCloseTo(22);
    expect(right.onRunway).toBe(false);
    const turned = runwayGuidance(0, 0, -Math.PI / 2, runway);
    expect(turned.headingErrorDeg).toBeCloseTo(90);
    expect(turned.aligned).toBe(false);
  });
});

describe('aircraft model + cockpit (Round 77)', () => {
  it('merged static geometry with named moving parts, both classes', () => {
    for (const kind of ['prop', 'jet'] as AircraftClass[]) {
      const model = createAircraftModel(kind);
      let meshes = 0;
      model.traverse((o) => { if ((o as { isMesh?: boolean }).isMesh) meshes++; });
      expect(meshes).toBeLessThan(40); // merged statics, explore-only detail
      for (const name of ['aileron-left', 'aileron-right', 'elevator', 'rudder',
        'gear-nose', 'gear-left', 'gear-right', 'nav-left', 'nav-right', 'strobe']) {
        expect(model.getObjectByName(name), `${kind} ${name}`).toBeTruthy();
      }
      for (const key of ['paint', 'accent', 'dark', 'glass']) {
        expect(model.getObjectByName(`aircraft-static-${key}`), `${kind} ${key}`).toBeTruthy();
      }
      if (kind === 'prop') expect(model.getObjectByName('propeller')).toBeTruthy();
      else expect(model.getObjectByName('exhaust')).toBeTruthy();
    }
  });

  it('surfaces deflect, gear folds, prop spins, strobe flashes', () => {
    const model = createAircraftModel('prop');
    updateAircraftModel(model, {
      elevator: 1, aileron: 1, rudder: 1, spool: 0.9, gearTransit: 0,
      groundSpeed: 0, engineOn: true, time: 0.02, dt: 0.1,
    });
    expect(model.getObjectByName('aileron-left')!.rotation.x).toBeGreaterThan(0.3);
    expect(model.getObjectByName('aileron-right')!.rotation.x).toBeLessThan(-0.3);
    expect(model.getObjectByName('elevator')!.rotation.x).toBeLessThan(-0.3);
    expect(model.getObjectByName('rudder')!.rotation.y).toBeLessThan(-0.3);
    expect(model.getObjectByName('gear-left')!.visible).toBe(false);
    expect(model.getObjectByName('propeller')!.rotation.z).toBeLessThan(-5);
    expect(model.getObjectByName('prop-blur')!.visible).toBe(true);
    const strobe = model.getObjectByName('strobe') as Mesh;
    const strobeMat = strobe.material as MeshStandardMaterial;
    expect(strobeMat.emissiveIntensity).toBeGreaterThan(2);
  });

  it('cockpit readings + needles + gear/stall lamps follow state', () => {
    const state = {
      airspeedMs: 50, altitudeM: 320, verticalSpeedMs: -2.5, headingDeg: 348,
      pitch: 0.08, roll: -0.3, throttle: 0.7, spool: 0.65,
      gearTransit: 1, gearDown: true, stallWarning: false, stalled: false,
      warning: false, elevator: 0.2, aileron: 0.4,
    };
    const r = aircraftReadings(state);
    expect(r.iasKmh).toBe(180);
    expect(r.headingDeg).toBe(348);
    expect(r.gear).toBe('DOWN');
    expect(aircraftReadings({ ...state, gearTransit: 0.5 }).gear).toBe('TRANSIT');
    const cockpit = createAircraftCockpit('jet');
    updateAircraftCockpit(cockpit, state);
    expect(cockpit.getObjectByName('airspeed-needle')).toBeTruthy();
    expect(cockpit.getObjectByName('attitude-horizon')!.rotation.z).toBeCloseTo(0.3);
    const gearLamp = cockpit.getObjectByName('gear-lamp-1') as Mesh;
    expect((gearLamp.material as MeshBasicMaterial).color.getHexString()).toBe('2ee66b');
    updateAircraftCockpit(cockpit, { ...state, stalled: true, gearTransit: 0 });
    const stall = cockpit.getObjectByName('stall-lamp') as Mesh;
    expect((stall.material as MeshBasicMaterial).color.getHexString()).toBe('ff2d20');
  });

  it('synth cue gains conservative, jet whine above prop pulse', () => {
    expect(aircraftAudioGain(0)).toBe(0);
    expect(aircraftAudioGain(1)).toBeLessThan(0.11);
    expect(aircraftAudioGain(0.5)).toBeGreaterThan(aircraftAudioGain(0.2));
    expect(aircraftHz(1, true)).toBeGreaterThan(aircraftHz(1, false) * 4);
    expect(aircraftHz(0.5, true)).toBeLessThan(aircraftHz(1, true));
  });
});

describe('aircraft explore integration (Round 77)', () => {
  function setup() {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(),
      { querySelector: () => null, hidden: false }));
    const camera = new PerspectiveCamera();
    const controls = { target: new Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls;
    const scene = new Scene();
    const canvas = Object.assign(new EventTarget(),
      { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement;
    const explore = new Explore(camera, controls, scene, canvas);
    const data = {
      bbox: { south: 28.96, west: 80.17, north: 28.968, east: 80.178 },
      roads: [], buildings: [],
    } as unknown as CityData;
    const runFor = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) explore.update(1 / 60);
    };
    const key = (code: string) => {
      const ev = new Event('keydown');
      Object.assign(ev, { code, preventDefault: () => undefined, repeat: false, shiftKey: false });
      window.dispatchEvent(ev);
    };
    return { explore, scene, data, runFor, key };
  }

  it('jet mode starts the fighter lined up on the runway, both aircraft present, cameras cycle', () => {
    const { explore, scene, data } = setup();
    try {
      explore.setHelicopterAirport(new Vector3(0, 0, 0), 0, 884, 30);
      explore.start('jet', data);
      const dbg = explore.debugAircraft();
      expect(dbg.kind).toBe('jet');
      expect(dbg.grounded).toBe(true);
      expect(dbg.parked).toContain('prop');
      expect(scene.getObjectByName('player-aircraft-jet')).toBeTruthy();
      expect(scene.getObjectByName('player-aircraft-prop')).toBeTruthy();
      expect(scene.getObjectByName('airstrip-strip')).toBeTruthy();
      expect(explore.status).toContain('lined up on the runway');
      // Spawned on the centreline, nose down the runway, undamaged.
      expect(Math.abs(explore.position!.x)).toBeLessThan(1);
      expect(dbg.damage).toBe(0);
      expect(explore.aircraftView).toBe('cockpit');
      expect(scene.getObjectByName('player-aircraft-jet')!.visible).toBe(false);
      explore.toggleAircraftView();
      expect(explore.aircraftView).toBe('chase');
      expect(scene.getObjectByName('player-aircraft-jet')!.visible).toBe(true);
      explore.toggleAircraftView();
      expect(explore.aircraftView).toBe('outside');
      explore.toggleAircraftView();
      expect(explore.aircraftView).toBe('cockpit');
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('flight-sim keys: Shift/Z throttle, A/D steer on the ground, S/↓ pull up, W and ↑ are the same stick', () => {
    const { explore, data, runFor, key } = setup();
    try {
      explore.setHelicopterAirport(new Vector3(0, 0, 0), 0, 884, 30);
      explore.start('jet', data);
      key('KeyG');
      explore.hold('ShiftLeft', true); runFor(1); explore.hold('ShiftLeft', false);
      const thr = explore.debugAircraft().throttle!;
      expect(thr).toBeGreaterThan(0.3);
      explore.hold('KeyZ', true); runFor(0.3); explore.hold('KeyZ', false);
      expect(explore.debugAircraft().throttle!).toBeLessThan(thr);
      // W alone no longer moves the throttle (it is the stick now).
      const before = explore.debugAircraft().throttle!;
      explore.hold('KeyW', true); runFor(0.5); explore.hold('KeyW', false);
      expect(explore.debugAircraft().throttle!).toBeCloseTo(before, 5);
      // Taxi, then D (and →) steers right on the ground.
      runFor(4);
      const hdg0 = explore.debugAircraft().heading!;
      explore.hold('KeyD', true); runFor(2); explore.hold('KeyD', false);
      const turned = ((explore.debugAircraft().heading! - hdg0 + 540) % 360) - 180;
      expect(turned).toBeGreaterThan(2);
      const hdg1 = explore.debugAircraft().heading!;
      explore.hold('ArrowRight', true); runFor(2); explore.hold('ArrowRight', false);
      expect(((explore.debugAircraft().heading! - hdg1 + 540) % 360) - 180).toBeGreaterThan(2);
      // Full power down the runway, S/↓ pulls up at rotation speed.
      explore.hold('ShiftLeft', true);
      for (let i = 0; i < 40 * 4 && explore.debugAircraft().airspeed! < explore.debugAircraft().rotationSpeedMs! * 1.05; i++) runFor(0.25);
      explore.hold('ArrowDown', true); runFor(3); explore.hold('ArrowDown', false);
      const air = explore.debugAircraft();
      expect(air.grounded).toBe(false);
      expect(air.agl!).toBeGreaterThan(2);
      // W and ↑ both push the nose down.
      const p0 = explore.debugAircraft().pitch!;
      explore.hold('KeyW', true); runFor(0.6); explore.hold('KeyW', false);
      const p1 = explore.debugAircraft().pitch!;
      expect(p1).toBeLessThan(p0);
      explore.hold('ArrowUp', true); runFor(0.6); explore.hold('ArrowUp', false);
      expect(explore.debugAircraft().pitch!).toBeLessThan(p1);
      explore.hold('ShiftLeft', false);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('G starts the engine, Shift taxis, F steps out and the jet stays parked', () => {
    const { explore, data, runFor, key } = setup();
    try {
      explore.setHelicopterAirport(new Vector3(0, 0, 0), 0, 884, 30);
      explore.start('jet', data);
      const start = explore.position!.clone();
      key('KeyG');
      // Fighter taxi power: a short Shift tap leaves the throttle near half
      // (holding Shift runs it into afterburner — a take-off roll, not a taxi).
      explore.hold('ShiftLeft', true);
      runFor(0.9);
      explore.hold('ShiftLeft', false);
      runFor(5.1);
      expect(explore.position!.distanceTo(start)).toBeGreaterThan(15);
      expect(explore.status).toContain('Fighter jet');
      explore.hold('KeyZ', true);
      explore.hold('Space', true);
      runFor(8);
      explore.hold('KeyZ', false);
      explore.hold('Space', false);
      key('KeyF');
      expect(explore.mode).toBe('walk');
      expect(explore.debugAircraft().parked).toContain('jet');
      expect(explore.status).toContain('get back in');
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('walk up to the prop trainer and choose it by entering', () => {
    const { explore, data } = setup();
    try {
      explore.setHelicopterAirport(new Vector3(0, 0, 0), 0, 884, 30);
      // Prop parked spot: 22 m right of centreline, 45 m behind centre.
      explore.start('walk', data, [], { position: new Vector3(24.5, 1.7, 45), yaw: 0 });
      expect(explore.debugAircraft().parked).toEqual(expect.arrayContaining(['prop', 'jet']));
      expect(explore.tryEnterVehicle()).toBe(true);
      expect(explore.mode).toBe('jet');
      expect(explore.aircraftKind).toBe('prop');
      expect(explore.status).toContain('Light prop trainer');
      expect(explore.tryExitAircraft()).toBe(true);
      expect(explore.mode).toBe('walk');
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });
});
