import { describe, expect, it } from 'vitest';
import {
  FEEL_PROFILES, absJudder, accelPush, bellEnvelope, bicyclePedal,
  bicycleWobble, brakeDivePitch, brakeReverseFeel, controlHeaviness,
  counterSteerRecovery, damageHandling, driftAmount, dustSpraySmoke,
  feelShakeOffset, flapGearDrag, fovForSpeed, freshSpring, gCamera,
  handbrakeGripMul, heliVibration, lagStep, landingBounce, liftFloat,
  motoLean, pendulumStep, potholeThump, rearSlide, riderShift,
  roadBumpM, rotorLoadPitch, rotorWash, runwayBumpM, shakeAmplitude,
  shiftJerkMul, soundFeel, spoolLagRate, spoolShake, springStep,
  stallBuffet, steeringWeight, torqueCurve, torqueYawBias, tyreScreech,
  weatherGrip, wheelieAmount, wheelspin, type FeelKind,
} from '../src/scene/rideFeel';
import { CarPhysics } from '../src/scene/carPhysics';
import { RidePhysics } from '../src/scene/ridePhysics';
import { HelicopterPhysics } from '../src/scene/helicopterPhysics';
import { AircraftPhysics } from '../src/scene/aircraftPhysics';

const KINDS = Object.keys(FEEL_PROFILES) as FeelKind[];
const finite = (v: unknown): boolean =>
  typeof v === 'number' ? Number.isFinite(v)
    : v !== null && typeof v === 'object'
      ? Object.values(v as object).every(finite) : true;

describe('R102 lag / inertia primitives', () => {
  it('lagStep approaches without overshoot; hostile dt is a no-op', () => {
    expect(lagStep(0, 1, 5, 0.1)).toBeGreaterThan(0.3);
    expect(lagStep(0, 1, 5, 0.1)).toBeLessThan(1);
    expect(lagStep(0.4, 1, 5, NaN)).toBe(0.4);
    expect(lagStep(NaN, Infinity, NaN, Infinity)).toBe(0);
  });
  it('spring overshoots when underdamped and settles on target', () => {
    let s = freshSpring();
    let peak = 0;
    for (let i = 0; i < 240; i++) { s = springStep(s, 1, 6, 0.35, 1 / 60); peak = Math.max(peak, s.x); }
    expect(peak).toBeGreaterThan(1.05);
    expect(s.x).toBeCloseTo(1, 2);
    let stiff = freshSpring();
    for (let i = 0; i < 240; i++) stiff = springStep(stiff, 1, 6, 1.4, 1 / 60);
    expect(stiff.x).toBeLessThanOrEqual(1.001);
  });
  it('spring is finite-safe under hostile state/target/dt', () => {
    for (const bad of [NaN, Infinity, -Infinity, 1e12]) {
      expect(finite(springStep({ x: bad, v: bad }, bad, bad, bad, bad))).toBe(true);
      expect(finite(pendulumStep({ x: bad, v: bad }, bad, bad))).toBe(true);
    }
  });
});

describe('R102 per-kind feel profiles', () => {
  it('covers every existing kind incl. station/traffic variants', () => {
    expect(KINDS.sort()).toEqual([
      'bicycle', 'bus', 'car', 'coach', 'emergency', 'microvan', 'minibus',
      'moto', 'pickup', 'suv', 'tempu', 'truck', 'van',
    ].sort());
  });
  it('heavy kinds answer slower and steer heavier than light kinds', () => {
    expect(FEEL_PROFILES.bus.driveLag).toBeLessThan(FEEL_PROFILES.car.driveLag);
    expect(FEEL_PROFILES.truck.steerRate).toBeLessThan(FEEL_PROFILES.moto.steerRate);
    expect(FEEL_PROFILES.coach.steerWeight).toBeGreaterThan(FEEL_PROFILES.microvan.steerWeight);
    expect(FEEL_PROFILES.tempu.vibration).toBeGreaterThan(FEEL_PROFILES.car.vibration);
    expect(FEEL_PROFILES.bicycle.shiftJerk).toBe(0);
  });
  it('torque curve peaks midrange; diesel peaks earlier than petrol', () => {
    expect(torqueCurve('car', 0.62)).toBeGreaterThan(torqueCurve('car', 0.05));
    expect(torqueCurve('car', 0.62)).toBeGreaterThan(torqueCurve('car', 1));
    expect(torqueCurve('bus', 0.42)).toBeGreaterThan(torqueCurve('bus', 0.95));
    expect(torqueCurve('bus', 0.42)).toBeGreaterThan(torqueCurve('car', 0.42) - 0.2);
  });
  it('shift jerk dips then recovers; heavy kinds dip longer', () => {
    expect(shiftJerkMul('car', 0.05, 'up')).toBeLessThan(0.95);
    expect(shiftJerkMul('car', 1, 'up')).toBe(1);
    expect(shiftJerkMul('car', 0.05, null)).toBe(1);
    expect(shiftJerkMul('bus', 0.4, 'up')).toBeLessThan(1);
    expect(shiftJerkMul('car', 0.4, 'up')).toBe(1);
    expect(shiftJerkMul('truck', NaN, 'up')).toBe(1);
  });
});

describe('R102 ground grip feel', () => {
  it('wheelspin: loose/wet/low-speed spins, grippy fast does not', () => {
    expect(wheelspin('pickup', 1, 2, 0.4, 0)).toBeGreaterThan(0.3);
    expect(wheelspin('pickup', 1, 2, 0.75, 1)).toBeGreaterThan(wheelspin('pickup', 1, 2, 0.75, 0));
    expect(wheelspin('car', 1, 20, 1, 0)).toBe(0);
    expect(wheelspin('bus', 1, 2, 1, 0)).toBe(0);
    expect(wheelspin('car', 0, 2, 0.2, 1)).toBe(0);
  });
  it('drift + counter-steer + handbrake slide', () => {
    expect(driftAmount('car', 0.3, true, 14)).toBeGreaterThan(driftAmount('bus', 0.3, true, 14));
    expect(driftAmount('car', 0.3, true, 2)).toBe(0);
    expect(counterSteerRecovery(0.3, -1)).toBeGreaterThan(0.4);
    expect(counterSteerRecovery(0.3, 1)).toBe(0);
    expect(handbrakeGripMul(false, 14, 'car')).toBe(1);
    expect(handbrakeGripMul(true, 14, 'car')).toBeLessThan(handbrakeGripMul(true, 3, 'car'));
  });
  it('ABS judders only near the grip limit', () => {
    expect(absJudder(0.4, 1, 15, 0)).toEqual({ judder: 0, brakeMul: 1 });
    const hard = absJudder(1, 0.45, 15, 0.03);
    expect(hard.judder).toBeGreaterThan(0.2);
    expect(hard.brakeMul).toBeLessThanOrEqual(1);
    expect(hard.brakeMul).toBeGreaterThan(0.8);
  });
  it('steering weight grows with speed, heaviest on truck', () => {
    expect(steeringWeight('car', 0).weight).toBe(0);
    expect(steeringWeight('truck', 20).weight).toBeGreaterThan(steeringWeight('car', 20).weight);
    expect(steeringWeight('truck', 20).rateMul).toBeLessThan(1);
  });
  it('screech is dry-asphalt; wet/loose sprays and dusts instead', () => {
    expect(tyreScreech(0.35, 14, 'asphalt', 0)).toBeGreaterThan(0.5);
    expect(tyreScreech(0.35, 14, 'asphalt', 1)).toBeLessThan(0.2);
    expect(tyreScreech(0.35, 14, 'gravel', 0)).toBeLessThan(0.15);
    const dry = dustSpraySmoke({ throttle: 1, speedMs: 12, surface: 'dirt', drift: 0.8 });
    const wet = dustSpraySmoke({ throttle: 1, speedMs: 12, surface: 'dirt', wet: 1, drift: 0.8 });
    expect(dry.dust).toBeGreaterThan(wet.dust);
    expect(wet.spray).toBeGreaterThan(dry.spray);
    expect(dustSpraySmoke({ throttle: 1, speedMs: 14, surface: 'asphalt', drift: 1 }).smoke)
      .toBeGreaterThan(0.5);
  });
  it('pothole thump, road bumps, brake dive, damage, weather grip', () => {
    expect(potholeThump('tempu', 14, 0.09).shake)
      .toBeGreaterThan(potholeThump('bus', 14, 0.09).shake);
    expect(potholeThump('car', 0, 0.09).shake).toBe(0);
    expect(Math.abs(roadBumpM(37, 'gravel', 14))).toBeGreaterThan(Math.abs(roadBumpM(37, 'asphalt', 14)));
    expect(roadBumpM(37, 'gravel', 0)).toBe(0);
    expect(brakeDivePitch('car', -8)).toBeGreaterThan(0.02);
    expect(brakeDivePitch('car', 5)).toBeLessThan(0);
    expect(damageHandling(0, 15)).toEqual({ pull: 0, vibration: 0 });
    expect(damageHandling(0.8, 15).pull).toBeGreaterThan(0.1);
    expect(weatherGrip(0)).toBe(1);
    expect(weatherGrip(1, 1)).toBeLessThan(0.65);
  });
});

describe('R102 moto + bicycle feel', () => {
  it('lean builds with speed; counter-steer flick on fast input', () => {
    expect(Math.abs(motoLean(16, 0.7, 0).lean)).toBeGreaterThan(Math.abs(motoLean(4, 0.7, 0).lean));
    expect(motoLean(16, 0.7, 2).counterSteer).toBeGreaterThan(motoLean(16, 0.7, 0).counterSteer);
    expect(motoLean(0, 1, 0).lean).toBe(0);
  });
  it('wheelie is controlled: throttle lifts, brake/lean/speed settle', () => {
    expect(wheelieAmount(1, 6, 8)).toBeGreaterThan(0.3);
    expect(wheelieAmount(1, 6, 8, 0, true)).toBe(0);
    expect(wheelieAmount(1, 6, 30)).toBe(0);
    expect(wheelieAmount(1, 6, 8, 0.5)).toBeLessThan(wheelieAmount(1, 6, 8, 0));
    expect(wheelieAmount(0.2, 1, 8)).toBe(0);
  });
  it('rear slide, rider shift', () => {
    expect(rearSlide(1, 0.4, 0.45, 1)).toBeGreaterThan(rearSlide(1, 0.4, 1, 0));
    expect(rearSlide(0, 0.4, 0.4, 1)).toBe(0);
    const shift = riderShift(0.4, 16, 1);
    expect(shift.rollOffset).toBeGreaterThan(0.05);
    expect(shift.forwardM).toBeGreaterThan(0);
  });
  it('bicycle pedal effort/coast/bell/wobble', () => {
    expect(bicyclePedal(7, 0.08, true).effort).toBeGreaterThan(bicyclePedal(3, 0, true).effort);
    expect(bicyclePedal(5, 0, false).effort).toBe(0);
    expect(bicyclePedal(5, 0, true).cadenceRpm).toBeGreaterThan(60);
    expect(bicyclePedal(6, -0.1, false).coastDecel).toBeLessThan(0); // downhill rolls on
    expect(bellEnvelope(0.05)).toBeGreaterThan(0.3);
    expect(bellEnvelope(3)).toBe(0);
    expect(Math.abs(bicycleWobble(1, 0.8, 0.4))).toBeGreaterThan(Math.abs(bicycleWobble(7, 0.8, 0.4)));
  });
});

describe('R102 helicopter feel', () => {
  it('wash blows mid-spool near ground, fades with height', () => {
    expect(rotorWash(0.8, 1, 0.5)).toBeGreaterThan(0.5);
    expect(rotorWash(0.8, 40, 0.5)).toBe(0);
    expect(rotorWash(0.1, 1, 0)).toBe(0);
  });
  it('spool shake peaks mid-spool; vibration by load/VRS/damage', () => {
    expect(spoolShake(0.45)).toBeGreaterThan(spoolShake(1));
    expect(spoolShake(0)).toBe(0);
    const calm = heliVibration({ rotor01: 1, load01: 0.1, airspeedMs: 20 });
    const vrs = heliVibration({ rotor01: 1, load01: 0.8, vortexRing: true, airspeedMs: 2 });
    expect(vrs).toBeGreaterThan(calm + 0.2);
  });
  it('torque yaw only with collective, countered by pedal', () => {
    expect(torqueYawBias(0, 1, 0)).toBe(0);
    expect(torqueYawBias(1, 1, 0)).toBeLessThan(-0.03);
    expect(torqueYawBias(1, 1, 1)).toBe(0);
  });
  it('rotor load droops pitch and deepens chop', () => {
    expect(rotorLoadPitch(1, 1).pitchMul).toBeLessThan(rotorLoadPitch(1, 0).pitchMul);
    expect(rotorLoadPitch(1, 1).chopDepth).toBeGreaterThan(rotorLoadPitch(1, 0).chopDepth);
    expect(rotorLoadPitch(0, 1).chopDepth).toBe(0);
  });
  it('pendulum swings after a tilt step then decays', () => {
    let s = freshSpring();
    let peak = 0;
    for (let i = 0; i < 120; i++) { s = pendulumStep(s, 0.4, 1 / 60); peak = Math.max(peak, Math.abs(s.x - 0.064)); }
    expect(peak).toBeGreaterThan(0.01);
    for (let i = 0; i < 600; i++) s = pendulumStep(s, 0.4, 1 / 60);
    expect(Math.abs(s.x - 0.064)).toBeLessThan(0.005);
  });
});

describe('R102 fixed-wing feel', () => {
  it('jet spools slower than prop, idle bite slower still', () => {
    expect(spoolLagRate('jet', 0.5, true)).toBeLessThan(spoolLagRate('prop', 0.5, true));
    expect(spoolLagRate('jet', 0.05, true)).toBeLessThan(spoolLagRate('jet', 0.5, true));
  });
  it('stall buffet, G camera, control heaviness, drag noise', () => {
    expect(stallBuffet(0.3, true, 30)).toBeGreaterThan(0.8);
    expect(stallBuffet(0.1, false, 30)).toBe(0);
    expect(stallBuffet(0.3, true, 0)).toBe(0);
    expect(gCamera(2.5).offsetM).toBeGreaterThan(gCamera(1).offsetM);
    expect(gCamera(1).offsetM).toBe(0);
    expect(controlHeaviness(90, 25).heaviness).toBeGreaterThan(controlHeaviness(30, 25).heaviness);
    expect(controlHeaviness(90, 25).rateMul).toBeLessThan(1);
    expect(flapGearDrag(1, 1, 50, true)).toBeGreaterThan(flapGearDrag(0, 0, 50, false));
    expect(flapGearDrag(1, 1, 0, true)).toBe(0);
  });
  it('runway bumps, lift float, landing bounce/smoke, brake/reverse', () => {
    expect(runwayBumpM(50, 30, true)).toBe(0);
    expect(Math.abs(runwayBumpM(50, 30, false))).toBeGreaterThan(0);
    expect(liftFloat(28, 28, 1, 11)).toBeGreaterThan(liftFloat(15, 28, 1, 11));
    expect(landingBounce(-2.6, 34, 'firm').bounceVy).toBeGreaterThan(0.2);
    expect(landingBounce(-0.8, 34, 'gentle').bounceVy).toBe(0);
    expect(landingBounce(-4.5, 34, 'hard').bounceVy).toBe(0);
    expect(landingBounce(-2.6, 40, 'firm').tyreSmoke)
      .toBeGreaterThan(landingBounce(-2.6, 12, 'firm').tyreSmoke);
    expect(brakeReverseFeel(true, 30, 'jet', 0.6).roar)
      .toBeGreaterThan(brakeReverseFeel(true, 30, 'prop', 0.6).roar);
    expect(brakeReverseFeel(false, 30, 'jet', 0.6).roar).toBe(0);
    expect(accelPush(5)).toBeGreaterThan(accelPush(0));
  });
});

describe('R102 camera + sound feel', () => {
  it('FOV widens with speed/accel, base at rest, capped', () => {
    expect(fovForSpeed(62, 0, 34)).toBe(62);
    expect(fovForSpeed(62, 30, 34)).toBeGreaterThan(68);
    expect(fovForSpeed(62, 200, 34, 8)).toBeLessThanOrEqual(74);
  });
  it('shake combines sources, bounded, zero stays zero', () => {
    expect(shakeAmplitude({})).toBe(0);
    expect(shakeAmplitude({ road: 1, engine: 1, wind: 1, buffet: 1, damage: 1 })).toBeLessThanOrEqual(1);
    expect(feelShakeOffset(1.3, 0)).toEqual({ x: 0, y: 0 });
    const sh = feelShakeOffset(1.3, 1);
    expect(Math.abs(sh.x)).toBeLessThanOrEqual(0.05);
    expect(feelShakeOffset(1.3, 1)).toEqual(sh); // deterministic
  });
  it('sound feel: load growl, wind rush, surface tyre, weather', () => {
    const loaded = soundFeel({ rpm01: 0.8, load01: 1, speedMs: 24, surface: 'gravel', wet: 0.6, rain: 0.5 });
    const idle = soundFeel({ rpm01: 0.1, load01: 0, speedMs: 0 });
    expect(loaded.engineGrowl).toBeGreaterThan(idle.engineGrowl);
    expect(loaded.windRush).toBeGreaterThan(0.3);
    expect(loaded.tyreLevel).toBeGreaterThan(soundFeel({ speedMs: 24, surface: 'asphalt' }).tyreLevel);
    expect(loaded.weatherDepth).toBeGreaterThan(0.4);
    expect(soundFeel({ speedMs: 24, interior: true }).windRush)
      .toBeLessThan(soundFeel({ speedMs: 24 }).windRush);
  });
});

describe('R102 hostile-input sweep', () => {
  it('every helper stays finite and bounded', () => {
    for (const bad of [NaN, Infinity, -Infinity, 1e12, -1e12]) {
      for (const kind of KINDS) {
        expect(finite(FEEL_PROFILES[kind])).toBe(true);
        expect(finite(torqueCurve(kind, bad))).toBe(true);
        expect(finite(shiftJerkMul(kind, bad, 'up'))).toBe(true);
        expect(finite(wheelspin(kind, bad, bad, bad, bad))).toBe(true);
        expect(finite(driftAmount(kind, bad, true, bad))).toBe(true);
        expect(finite(steeringWeight(kind, bad))).toBe(true);
        expect(finite(potholeThump(kind, bad, bad))).toBe(true);
        expect(finite(brakeDivePitch(kind, bad))).toBe(true);
      }
      expect(finite(absJudder(bad, bad, bad, bad))).toBe(true);
      expect(finite(counterSteerRecovery(bad, bad))).toBe(true);
      expect(finite(tyreScreech(bad, bad, 'asphalt', bad, bad))).toBe(true);
      expect(finite(dustSpraySmoke({ throttle: bad, speedMs: bad, surface: 'dirt', wet: bad, slipRad: bad, spin: bad, drift: bad }))).toBe(true);
      expect(finite(motoLean(bad, bad, bad, bad))).toBe(true);
      expect(finite(wheelieAmount(bad, bad, bad, bad))).toBe(true);
      expect(finite(rearSlide(bad, bad, bad, bad))).toBe(true);
      expect(finite(riderShift(bad, bad, bad))).toBe(true);
      expect(finite(bicyclePedal(bad, bad, true))).toBe(true);
      expect(finite(bicycleWobble(bad, bad, bad))).toBe(true);
      expect(finite(bellEnvelope(bad))).toBe(true);
      expect(finite(rotorWash(bad, bad, bad))).toBe(true);
      expect(finite(heliVibration({ rotor01: bad, load01: bad, damage01: bad, airspeedMs: bad }))).toBe(true);
      expect(finite(torqueYawBias(bad, bad, bad))).toBe(true);
      expect(finite(rotorLoadPitch(bad, bad))).toBe(true);
      expect(finite(stallBuffet(bad, true, bad))).toBe(true);
      expect(finite(gCamera(bad))).toBe(true);
      expect(finite(controlHeaviness(bad, bad))).toBe(true);
      expect(finite(flapGearDrag(bad, bad, bad, true))).toBe(true);
      expect(finite(landingBounce(bad, bad, 'firm'))).toBe(true);
      expect(finite(brakeReverseFeel(true, bad, 'jet', bad))).toBe(true);
      expect(finite(runwayBumpM(bad, bad, false))).toBe(true);
      expect(finite(liftFloat(bad, bad, bad, bad))).toBe(true);
      expect(finite(fovForSpeed(bad, bad, bad, bad))).toBe(true);
      expect(finite(feelShakeOffset(bad, bad))).toBe(true);
      expect(finite(soundFeel({ rpm01: bad, load01: bad, speedMs: bad, wet: bad, rain: bad, thump: bad }))).toBe(true);
      expect(finite(damageHandling(bad, bad))).toBe(true);
      expect(finite(weatherGrip(bad, bad))).toBe(true);
    }
  });
});

describe('R102 physics integration', () => {
  it('car: wheelspin/drift/screech/shake state responds, stays finite', () => {
    const car = CarPhysics.forKind('pickup');
    for (let i = 0; i < 120; i++) car.update(1 / 60, { throttle: 1, steer: 0, handbrake: false }, 'gravel');
    expect(car.speed).toBeGreaterThan(2);
    expect(finite([car.wheelspin01, car.drift01, car.screech01, car.shake01, car.bumpM])).toBe(true);
    const drift = CarPhysics.forKind('car');
    drift.velocity.set(9, 0, -16);
    for (let i = 0; i < 20; i++) drift.update(1 / 60, { throttle: 0.4, steer: -1, handbrake: true });
    expect(drift.drift01).toBeGreaterThan(0.1);
    const bus = CarPhysics.forKind('bus');
    const moto = CarPhysics.forKind('moto');
    for (let i = 0; i < 60; i++) {
      bus.update(1 / 60, { throttle: 1, steer: 1, handbrake: false });
      moto.update(1 / 60, { throttle: 1, steer: 1, handbrake: false });
    }
    expect(Math.abs(moto.steering)).toBeGreaterThan(Math.abs(bus.steering));
  });
  it('moto ride: lean spring, wheelie pitch, rider shift respond', () => {
    const bike = new RidePhysics('bike');
    for (let i = 0; i < 180; i++) bike.update(1 / 60, { throttle: 1, steer: 0, brake: false });
    expect(bike.speed).toBeGreaterThan(8);
    expect(finite([bike.pitch, bike.wheelie01, bike.rearSlide01, bike.shake01])).toBe(true);
    for (let i = 0; i < 120; i++) bike.update(1 / 60, { throttle: 0.4, steer: 0.8, brake: false });
    expect(Math.abs(bike.lean)).toBeGreaterThan(0.05);
    expect(Math.abs(bike.riderRoll)).toBeGreaterThan(0);
  });
  it('helicopter: wash/vibration/swing state, torque yaw bounded', () => {
    const h = new HelicopterPhysics();
    h.position.y = 30; h.rotorSpeed = 1;
    for (let i = 0; i < 180; i++) h.update(1 / 60, { forward: 0.8, lateral: 0, yaw: 0, lift: 0.6 });
    expect(h.vibration01).toBeGreaterThan(0.05);
    expect(finite([h.swingPitch, h.swingRoll, h.wash01, h.rotorLoad01, h.yaw])).toBe(true);
    expect(Math.abs(h.yaw)).toBeLessThan(0.6); // torque bias never spins it
  });
  it('aircraft: buffet/float/bump/heaviness state responds', () => {
    const a = new AircraftPhysics('prop');
    a.setEngine(true);
    for (let i = 0; i < 600 && a.grounded; i++) a.update(1 / 60, { throttle: 1, pitch: 0.6, roll: 0, yaw: 0 });
    expect(finite([a.buffet01, a.float01, a.bumpM, a.heaviness01, a.push01])).toBe(true);
    const jet = new AircraftPhysics('jet');
    jet.setEngine(true); jet.grounded = false;
    jet.position.y = 200; jet.velocity.set(0, 0, -70); jet.throttle = 0.7; jet.spool = 0.7;
    for (let i = 0; i < 120; i++) jet.update(1 / 60, { throttle: 0, pitch: 0.9, roll: 0, yaw: 0 });
    expect(finite([jet.buffet01, jet.gOffsetM, jet.dragNoise01])).toBe(true);
  });
});
