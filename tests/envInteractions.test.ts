import { describe, expect, it } from 'vitest';
import {
  DESTRUCTIBLES, DestructibleState, EnvParticlePool, FOOTPRINT_CAP,
  FootprintPool, FootstepTracker, MudCoat, RipplePool, TIRE_CAP,
  TireMarkPool, classifyGround, dustRate, footDustRate, gustWave,
  leafFallRate, mudSprayRate, printDepth, puddleSprayRate,
  slipIntensity, swayAmplitude, washDustStrength,
} from '../src/scene/envInteractions';

describe('round 83 — ground classification', () => {
  it('hard surfaces stay hard, soft ground turns to mud when soaked', () => {
    expect(classifyGround('asphalt', 1)).toBe('asphalt');
    expect(classifyGround('concrete', 0)).toBe('concrete');
    expect(classifyGround('dirt', 0.2)).toBe('dirt');
    expect(classifyGround('dirt', 0.9)).toBe('mud');
    expect(classifyGround('offroad', 0.1)).toBe('soil');
    expect(classifyGround('offroad', 0.9)).toBe('mud');
    expect(classifyGround('sand', 0.9)).toBe('sand');
    expect(classifyGround('asphalt', 0, true)).toBe('water');
  });
  it('print depth is deepest in mud, zero on concrete', () => {
    expect(printDepth('mud', 0.9)).toBeGreaterThan(printDepth('soil', 0.3));
    expect(printDepth('sand', 0)).toBeGreaterThan(printDepth('grass', 0));
    expect(printDepth('concrete', 1)).toBe(0);
    expect(printDepth('asphalt', 1)).toBe(0);
  });
});

describe('round 83 — footprints', () => {
  it('gait alternates left/right with stride by pace', () => {
    const t = new FootstepTracker();
    const sides: number[] = [];
    for (let i = 0; i < 40; i++) {
      const side = t.advance(0.2, 1.6, 0.125);
      if (side !== 0) sides.push(side);
    }
    expect(sides.length).toBeGreaterThan(6);
    for (let i = 1; i < sides.length; i++) expect(sides[i]).toBe(-sides[i - 1]);
    expect(t.advance(1, 0.1, 0.1)).toBe(0); // standing: no steps
  });
  it('no print on dry concrete, deep print in mud', () => {
    const t = new FootstepTracker();
    expect(t.stampFor('concrete', 0).stamp).toBe(false);
    expect(t.stampFor('asphalt', 0.2).stamp).toBe(false);
    const mud = t.stampFor('mud', 0.9);
    expect(mud.stamp).toBe(true);
    expect(mud.depth).toBeGreaterThan(0.8);
    expect(mud.ttl).toBeGreaterThan(100); // mud lingers longest (120 s; prints now clear within a short walk)
  });
  it('wet feet leave fading wet prints on hard ground after water', () => {
    const t = new FootstepTracker();
    expect(t.stampFor('water', 1).stamp).toBe(false);
    const first = t.stampFor('concrete', 0.4);
    expect(first.stamp).toBe(true);
    expect(first.wetPrint).toBe(true);
    for (let i = 0; i < 40; i++) t.advance(0.2, 1.6, 0.2);
    expect(t.stampFor('concrete', 0).stamp).toBe(false); // feet dry
  });
  it('pool is LRU-capped, fades, and rain washes prints faster', () => {
    const pool = new FootprintPool(10);
    const t = new FootstepTracker();
    const stamp = t.stampFor('soil', 0.4);
    for (let i = 0; i < 25; i++) pool.stamp(i, 0, 0, 0, i % 2 ? 1 : -1, stamp);
    pool.update(0.01, 0);
    expect(pool.alive).toBe(10);
    expect(pool.stamped).toBe(25);
    expect(FOOTPRINT_CAP).toBe(220);
    const dry = new FootprintPool(4);
    const wet = new FootprintPool(4);
    dry.stamp(0, 0, 0, 0, 1, stamp); wet.stamp(0, 0, 0, 0, 1, stamp);
    // Steps stay within the (now shorter) dry TTL so the print is still alive
    // when its fade is measured; rain still ages it faster.
    dry.update(10, 0); wet.update(10, 1);
    expect(wet.prints[0].age).toBeGreaterThan(dry.prints[0].age * 3);
    const p = dry.prints[0];
    dry.update(35, 0); // age 45: into the fade zone (t>0.66), still alive
    const early = dry.alphaOf(p);
    dry.update(10, 0); // age 55: more faded, still before the 60 s TTL
    expect(dry.alphaOf(p)).toBeLessThan(early);
  });
  it('lateral offset puts left and right prints either side', () => {
    const pool = new FootprintPool(4);
    const stamp = new FootstepTracker().stampFor('dirt', 0.3);
    pool.stamp(0, 0, 0, 0, -1, stamp);
    pool.stamp(0, 0, -0.8, 0, 1, stamp);
    expect(pool.prints[0].x).toBeLessThan(0);
    expect(pool.prints[1].x).toBeGreaterThan(0);
  });
});

describe('round 83 — tire marks', () => {
  it('slip comes from braking, handbrake, cornering, wheelspin', () => {
    const base = { speed: 10, steer: 0, brake: false, handbrake: false, accel: 0, wet: 0 };
    expect(slipIntensity(base)).toBe(0);
    expect(slipIntensity({ ...base, brake: true })).toBeGreaterThan(0.3);
    expect(slipIntensity({ ...base, handbrake: true })).toBe(1);
    expect(slipIntensity({ ...base, steer: 0.35 })).toBeGreaterThan(0.5);
    expect(slipIntensity({ ...base, speed: 4, accel: 7 })).toBeGreaterThan(0.3);
    expect(slipIntensity({ ...base, speed: 0.5, handbrake: true })).toBe(0);
    // Wet ground slides earlier.
    expect(slipIntensity({ ...base, brake: true, wet: 1 }))
      .toBeGreaterThan(slipIntensity({ ...base, brake: true, wet: 0 }));
  });
  it('skid segments chain per wheel, persist minutes, LRU cap', () => {
    const pool = new TireMarkPool(20);
    const opts = { slip: 0.9, ground: 'asphalt' as const, wet: 0, width: 0.24 };
    for (let i = 0; i < 40; i++) pool.feedWheel('player-0', i * 0.7, 0, 0, opts);
    pool.update(0.01, 0);
    expect(pool.alive).toBe(20);
    expect(pool.emitted).toBeGreaterThan(30);
    expect(pool.segments[0].ttl).toBeGreaterThanOrEqual(300);
    expect(TIRE_CAP).toBe(1400);
    // No slip on asphalt = no mark.
    const calm = new TireMarkPool(10);
    for (let i = 0; i < 10; i++) {
      calm.feedWheel('w', i, 0, 0, { slip: 0, ground: 'asphalt', wet: 0, width: 0.24 });
    }
    calm.update(0.01, 0);
    expect(calm.alive).toBe(0);
  });
  it('soft ground tracks always; wet marks are darker; mud carries onto road', () => {
    const pool = new TireMarkPool(50);
    for (let i = 0; i < 6; i++) {
      pool.feedWheel('w', i * 0.7, 0, 0, { slip: 0, ground: 'mud', wet: 0.9, width: 0.3 });
    }
    pool.update(0.01, 0);
    expect(pool.alive).toBeGreaterThan(3);
    expect(pool.segments.some((s) => s.alive && s.track)).toBe(true);
    // Leaving the field: mud trail continues briefly on asphalt.
    const before = pool.emitted;
    for (let i = 6; i < 12; i++) {
      pool.feedWheel('w', i * 0.7, 0, 0, { slip: 0, ground: 'asphalt', wet: 0.4, width: 0.3 });
    }
    expect(pool.emitted).toBeGreaterThan(before);
    const dry = new TireMarkPool(10);
    const wet = new TireMarkPool(10);
    for (let i = 0; i < 4; i++) {
      dry.feedWheel('w', i * 0.7, 0, 0, { slip: 0.8, ground: 'asphalt', wet: 0, width: 0.24 });
      wet.feedWheel('w', i * 0.7, 0, 0, { slip: 0.8, ground: 'asphalt', wet: 1, width: 0.24 });
    }
    expect(wet.segments[0].alpha).toBeGreaterThan(dry.segments[0].alpha);
  });
  it('teleports do not draw a segment across the map', () => {
    const pool = new TireMarkPool(10);
    const opts = { slip: 1, ground: 'asphalt' as const, wet: 0, width: 0.24 };
    pool.feedWheel('w', 0, 0, 0, opts);
    expect(pool.feedWheel('w', 500, 0, 500, opts)).toBe(false);
    expect(pool.emitted).toBe(0);
  });
});

describe('round 83 — mud, dust, spray, wash', () => {
  it('dust on dry dirt, mud spray when wet, puddle spray when soaked', () => {
    expect(dustRate('dirt', 0.05, 9)).toBeGreaterThan(10);
    expect(dustRate('dirt', 0.9, 9)).toBe(0);
    expect(dustRate('asphalt', 0, 12)).toBe(0);
    expect(mudSprayRate('mud', 0.9, 8)).toBeGreaterThan(10);
    expect(mudSprayRate('mud', 0.1, 8)).toBe(0);
    expect(puddleSprayRate('asphalt', 0.95, 10)).toBeGreaterThan(10);
    expect(puddleSprayRate('asphalt', 0.4, 10)).toBe(0);
    expect(puddleSprayRate('water', 0, 8)).toBeGreaterThan(10);
    expect(footDustRate('soil', 0.05, 5)).toBeGreaterThan(0);
    expect(footDustRate('soil', 0.05, 1.6)).toBe(0);
  });
  it('wash dust: helicopter > jet > prop reach, fades with height', () => {
    expect(washDustStrength('helicopter', 1, 1)).toBeGreaterThan(0.8);
    expect(washDustStrength('helicopter', 20, 1)).toBe(0);
    expect(washDustStrength('jet', 2, 1)).toBeGreaterThan(washDustStrength('prop', 2, 0.4));
    expect(washDustStrength('prop', 30, 1)).toBe(0);
  });
  it('mud coat builds on wet soft ground and rain washes it off', () => {
    const coat = new MudCoat();
    for (let i = 0; i < 200; i++) coat.update(0.1, 'mud', 0.9, 8, 0);
    expect(coat.amount).toBeGreaterThan(0.4);
    expect(coat.tintMix()).toBeLessThanOrEqual(0.55);
    const before = coat.amount;
    for (let i = 0; i < 200; i++) coat.update(0.1, 'asphalt', 0.9, 8, 1);
    expect(coat.amount).toBeLessThan(before * 0.5);
    const clean = new MudCoat();
    for (let i = 0; i < 100; i++) clean.update(0.1, 'asphalt', 0, 12, 0);
    expect(clean.amount).toBe(0);
  });
});

describe('round 83 — ripples and particles', () => {
  it('rain ripples spawn by rain level, expand and fade', () => {
    const pool = new RipplePool(50);
    expect(pool.feed(1, 0, 0, 0, 0)).toBe(0);
    expect(pool.feed(1, 0.9, 0, 0, 0)).toBeGreaterThan(20);
    pool.update(0.05);
    expect(pool.alive).toBeGreaterThan(10);
    const ring = pool.rings.find((r) => r.alive)!;
    const r0 = pool.radiusOf(ring);
    pool.update(0.4);
    expect(pool.radiusOf(ring)).toBeGreaterThan(r0);
    pool.update(3);
    expect(pool.alive).toBe(0);
  });
  it('particle pool is capped, deterministic and settles', () => {
    const pool = new EnvParticlePool();
    pool.burst('dust', 0, 0.2, 0, 90, 1, 0, 0, 1);
    pool.burst('leaf', 0, 3, 0, 40);
    pool.update(0.05, 1, 0);
    expect(pool.alive).toBeGreaterThan(50);
    expect(pool.alive).toBeLessThanOrEqual(900);
    for (let i = 0; i < 80; i++) pool.update(0.1, 0, 0);
    expect(pool.alive).toBe(0);
  });
});

describe('round 83 — destructibles', () => {
  it('protected kinds never break: buildings, temples, heritage, hand pumps', () => {
    for (const kind of ['building', 'temple', 'heritage', 'handPump'] as const) {
      const d = new DestructibleState(kind);
      const out = d.hit(30, 1, 0, true);
      expect(out.changed).toBe(false);
      expect(d.state).toBe('intact');
      expect(DESTRUCTIBLES[kind].mode).toBe('protected');
    }
  });
  it('pots shatter, cones topple, sign poles bend then fall', () => {
    const pot = new DestructibleState('pot');
    expect(pot.hit(0.5, 1, 0, true).changed).toBe(false);
    const smashed = pot.hit(2, 1, 0, true);
    expect(smashed.state).toBe('broken');
    expect(smashed.debris).toBeGreaterThan(10);
    expect(pot.hit(5, 1, 0, true).changed).toBe(false); // stays broken
    const cone = new DestructibleState('cone');
    expect(cone.hit(2.2, 0, 1, false).state).toBe('toppled');
    const sign = new DestructibleState('signPole');
    expect(sign.hit(5, 1, 0, true).state).toBe('bent');
    expect(sign.tilt).toBeGreaterThan(0);
    const sign2 = new DestructibleState('signPole');
    expect(sign2.hit(9, 1, 0, true).state).toBe('toppled');
  });
  it('heat only when witnessed; bushes shake leaves with no heat', () => {
    const seen = new DestructibleState('crate').hit(5, 1, 0, true);
    const unseen = new DestructibleState('crate').hit(5, 1, 0, false);
    expect(seen.heat).toBeGreaterThan(0);
    expect(unseen.heat).toBe(0);
    const bush = new DestructibleState('bush');
    const out = bush.hit(3, 1, 0, true);
    expect(out.state).toBe('shaken');
    expect(out.leaves).toBeGreaterThan(5);
    expect(out.heat).toBe(0);
    for (let i = 0; i < 40; i++) bush.update(0.1);
    expect(bush.state).toBe('intact');
    const tree = new DestructibleState('tree');
    expect(tree.hit(20, 1, 0, true).state).toBe('shaken'); // trunk never falls
  });
  it('tumble slides, tips to rest, respawns and resets on load', () => {
    const crate = new DestructibleState('crate');
    crate.hit(6, 1, 0, false);
    for (let i = 0; i < 30; i++) crate.update(0.05);
    expect(crate.dx).toBeGreaterThan(0.3);
    expect(crate.tilt).toBeGreaterThan(1.1);
    let restored = false;
    for (let i = 0; i < 4000 && !restored; i++) restored = crate.update(0.1);
    expect(restored).toBe(true);
    expect(crate.state).toBe('intact');
    expect(crate.dx).toBe(0);
    const pot = new DestructibleState('pot');
    pot.hit(3, 1, 0, true);
    pot.reset(); // save load
    expect(pot.state).toBe('intact');
  });
  it('awning/fence/haystack collapse, bollards bend', () => {
    for (const kind of ['awning', 'fence', 'haystack'] as const) {
      expect(new DestructibleState(kind).hit(8, 1, 0, true).state).toBe('toppled');
    }
    expect(new DestructibleState('bollard').hit(4, 1, 0, true).state).toBe('bent');
    expect(new DestructibleState('barrier').hit(5, 1, 0, true).state).toBe('toppled');
  });
});

describe('round 83 — vegetation wind', () => {
  it('gust wave travels: phase differs across a field', () => {
    const a = gustWave(0, 0, 10, 0.6);
    const b = gustWave(60, 0, 10, 0.6);
    const c = gustWave(0, 0, 14, 0.6);
    expect(Math.abs(a - b)).toBeGreaterThan(0.03);
    expect(Math.abs(a - c)).toBeGreaterThan(0.01);
    for (let x = -100; x < 100; x += 7) {
      const g = gustWave(x, x * 0.5, 3, 0.8);
      expect(g).toBeGreaterThan(0.2);
      expect(g).toBeLessThan(1.05);
    }
  });
  it('sway grows with wind and storm; leaves fall only in gusts', () => {
    expect(swayAmplitude('canopy', 0.9, 1.2, 0.8))
      .toBeGreaterThan(swayAmplitude('canopy', 0.15, 1, 0) * 2);
    expect(swayAmplitude('crop', 0.6, 1.1)).toBeGreaterThan(swayAmplitude('grass', 0.6, 1.1));
    expect(leafFallRate(0.15, 1)).toBe(0);
    expect(leafFallRate(0.85, 1.3)).toBeGreaterThan(8);
  });
});
