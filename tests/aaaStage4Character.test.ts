import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CLOSE_UP_ARCHETYPE, GREET_DURATION, closeUpPose, greetingEnvelope,
  strideTimeScale,
} from '../src/scene/closeUpCharacter';
import { ARCHETYPE_BY_ID, CAST_POOLS, NEPALI_CAST, castSequence } from '../src/scene/nepaliCast';
import { buildArchetypeAccessories } from '../src/scene/humanModel';
import { ARCHETYPE_MODEL } from '../src/scene/people';

// AAA STAGE 4 / A2 (round 66): one production-quality main
// character close-up pass — hoodieYouth only, validated as a
// residential (AREA-009) resident archetype. Guards: the chosen
// archetype is resident-appropriate and sole user of its rig;
// detail geometry merges into per-anchor meshes with bounded
// triangles and plausible bind-space bounds; no other archetype
// gains detail or followBone; breathing/idle/gait/greeting pose
// math is bounded, counter-phased and enveloped; stride rate
// exactly matches ground speed (no foot slide); wiring present.

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const tris = (g: { getAttribute: (n: string) => { count: number } }) =>
  g.getAttribute('position').count / 3;
const hoodie = ARCHETYPE_BY_ID.get(CLOSE_UP_ARCHETYPE)!;

describe('AAA Stage 4 — archetype choice', () => {
  it('hoodieYouth is a residential resident and sole user of the hoodie rig', () => {
    expect(CLOSE_UP_ARCHETYPE).toBe('hoodieYouth');
    expect(CAST_POOLS.residential).toContain('hoodieYouth');
    // Appears in a residential spawn sequence (AREA-009 context).
    expect(castSequence('residential', 24).map((a) => a.id)).toContain('hoodieYouth');
    const users = Object.entries(ARCHETYPE_MODEL).filter(([, m]) => m === 'hoodie');
    expect(users.map(([id]) => id)).toEqual(['hoodieYouth']);
    // The shared-template alternative really is shared.
    const kurtaModel = ARCHETYPE_MODEL.kurtaWoman;
    expect(Object.values(ARCHETYPE_MODEL).filter((m) => m === kurtaModel).length).toBeGreaterThan(1);
  });
});

describe('AAA Stage 4 — close-up geometry', () => {
  it('detail merges per anchor: head/chest/hips/wristL/wristR, bounded tris, followBone', () => {
    // R86 supersedes the round-66 anchor set: jeans front detail
    // adds the hips anchor to hoodieYouth like every archetype.
    const parts = buildArchetypeAccessories(hoodie, hoodie.tops[0], hoodie.bottoms[0], hoodie.height);
    expect(parts.map((p) => p.anchor).sort()).toEqual(['chest', 'head', 'hips', 'wristL', 'wristR']);
    expect(parts.every((p) => p.followBone)).toBe(true);
    const total = parts.reduce((n, p) => n + tris(p.mesh.geometry), 0);
    expect(total).toBeGreaterThan(600); // real detail, not a token box
    expect(total).toBeLessThan(2600); // bounded per body
  });

  it('face detail sits in measured bind-space head bounds', () => {
    const parts = buildArchetypeAccessories(hoodie, hoodie.tops[0], hoodie.bottoms[0], hoodie.height);
    const head = parts.find((p) => p.anchor === 'head')!;
    head.mesh.geometry.computeBoundingBox();
    const b = head.mesh.geometry.boundingBox!;
    // Front of face is -z; nose front measured at dz -0.08.
    expect(b.min.z).toBeLessThan(-0.07);
    expect(b.min.z).toBeGreaterThan(-0.11);
    // Ears/hair sides within head width, crown within hair top.
    expect(b.max.x).toBeLessThan(0.13);
    expect(b.max.y).toBeLessThan(0.26);
    expect(b.max.y).toBeGreaterThan(0.2);
  });

  it('hands: cuff above wrist, knuckles/nails down the measured hand length', () => {
    const parts = buildArchetypeAccessories(hoodie, hoodie.tops[0], hoodie.bottoms[0], hoodie.height);
    for (const anchor of ['wristL', 'wristR'] as const) {
      const hand = parts.find((p) => p.anchor === anchor)!;
      hand.mesh.geometry.computeBoundingBox();
      const b = hand.mesh.geometry.boundingBox!;
      expect(b.max.y, anchor).toBeGreaterThan(0.04); // cuff above wrist bone
      expect(b.min.y, anchor).toBeLessThan(-0.17); // nails near fingertips (0.21 m hand)
      expect(b.min.y, anchor).toBeGreaterThan(-0.23);
      expect(tris(hand.mesh.geometry), anchor).toBeGreaterThan(150);
    }
  });

  it('R86 supersedes round 66 exclusivity: every archetype now has close-up detail', () => {
    for (const a of NEPALI_CAST) {
      if (a.id === CLOSE_UP_ARCHETYPE) continue;
      const parts = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height);
      expect(parts.every((p) => p.followBone), a.id).toBe(true);
      expect(parts.some((p) => p.anchor === 'wristL'), a.id).toBe(true);
      const total = parts.reduce((n, p) => n + tris(p.mesh.geometry), 0);
      expect(total, a.id).toBeGreaterThan(600); // R86 close-up floor
      expect(total, a.id).toBeLessThan(2600); // bounded per body
    }
  });
});

describe('AAA Stage 4 — pose layer', () => {
  it('breathing at rest is degree-scale and periodic; idle shift/gaze bounded', () => {
    const a = closeUpPose({ time: 0, speed: 0, phase: 0, greeting: null });
    const b = closeUpPose({ time: 1, speed: 0, phase: 0, greeting: null });
    const c = closeUpPose({ time: 4, speed: 0, phase: 0, greeting: null });
    expect(Math.abs(a.chestPitch)).toBeLessThan(0.03);
    expect(b.chestPitch).not.toBeCloseTo(a.chestPitch, 3); // actually breathing
    expect(c.chestPitch).toBeCloseTo(a.chestPitch, 6); // 0.25 Hz period
    for (let t = 0; t < 20; t += 0.37) {
      const p = closeUpPose({ time: t, speed: 0, phase: 0, greeting: null });
      expect(Math.abs(p.chestRoll)).toBeLessThan(0.025);
      expect(Math.abs(p.headYaw)).toBeLessThan(0.055);
      expect(p.kneeL).toBe(0);
      expect(p.ankleL).toBe(0);
    }
  });

  it('gait polish is counter-phased: arms vs legs, knees lift, ankles roll', () => {
    const p = closeUpPose({ time: 0, speed: 1.3, phase: 0.25, greeting: null });
    expect(Math.sign(p.shoulderL)).toBe(-Math.sign(p.shoulderR));
    expect(Math.abs(p.shoulderL)).toBeGreaterThan(0.04);
    const q = closeUpPose({ time: 0, speed: 1.3, phase: 0.75, greeting: null });
    expect(Math.sign(q.shoulderL)).toBe(-Math.sign(p.shoulderL)); // swings through
    let kneeMax = 0, ankleRange = 0, ankleMin = Infinity, ankleMax = -Infinity;
    for (let ph = 0; ph < 1; ph += 0.02) {
      const s = closeUpPose({ time: 0, speed: 3.4, phase: ph, greeting: null });
      kneeMax = Math.max(kneeMax, s.kneeL, s.kneeR);
      expect(s.kneeL).toBeGreaterThanOrEqual(0);
      ankleMin = Math.min(ankleMin, s.ankleL);
      ankleMax = Math.max(ankleMax, s.ankleL);
    }
    ankleRange = ankleMax - ankleMin;
    expect(kneeMax).toBeGreaterThan(0.15); // run knee lift present
    expect(kneeMax).toBeLessThan(0.32); // additive only, clip does the rest
    expect(ankleRange).toBeGreaterThan(0.15); // foot roll through stance
    const run = closeUpPose({ time: 0, speed: 3.4, phase: 0, greeting: null });
    expect(run.chestPitch).toBeGreaterThan(0.06); // forward lean at run
  });

  it('greeting raises and waves inside a smooth envelope, never snaps', () => {
    expect(greetingEnvelope(0)).toBe(0);
    expect(greetingEnvelope(-1)).toBe(0);
    expect(greetingEnvelope(GREET_DURATION)).toBe(0);
    expect(greetingEnvelope(1.2)).toBe(1);
    expect(greetingEnvelope(0.1)).toBeGreaterThan(0);
    expect(greetingEnvelope(0.1)).toBeLessThan(0.5);
    const raised = closeUpPose({ time: 1.2, speed: 0, phase: 0, greeting: 1.2 });
    expect(raised.shoulderR).toBeLessThan(-2.2); // arm up
    expect(raised.headPitch).toBeGreaterThan(0.05); // slight bow
    const waving = [1.0, 1.22, 1.45].map((t) =>
      closeUpPose({ time: t, speed: 0, phase: 0, greeting: t }).elbowR);
    expect(Math.max(...waving) - Math.min(...waving)).toBeGreaterThan(0.4); // wave moves
    const done = closeUpPose({ time: 3, speed: 0, phase: 0, greeting: null });
    expect(Math.abs(done.shoulderR)).toBeLessThan(0.01); // back to rest
  });

  it('stride rate exactly matches ground speed — no foot slide in range', () => {
    for (const speed of [0.4, 0.8, 1.27, 1.8, 2.6]) {
      expect(strideTimeScale(speed, 1.27, false) * 1.27).toBeCloseTo(speed, 9);
    }
    for (const speed of [2.2, 3.1, 4.2]) {
      expect(strideTimeScale(speed, 3.1, true) * 3.1).toBeCloseTo(speed, 9);
    }
    expect(strideTimeScale(0, 1.27, false)).toBeGreaterThan(0);
    expect(strideTimeScale(Number.NaN, 1.27, false)).toBeGreaterThan(0);
  });
});

describe('AAA Stage 4 — wiring + protected content', () => {
  it('humanModel wires pose, stride, followBone, material pass, bone-name fix', () => {
    const human = src('../src/scene/humanModel.ts');
    expect(human).toContain('closeUpPose');
    expect(human).toContain('strideTimeScale');
    expect(human).toContain('followBone');
    expect(human).toContain('bindQuats');
    expect(human).toContain('cloned.metalness = 0');
    // GLTFLoader strips the dot: UpperArm.L loads as UpperArmL.
    expect(human).toContain('upperarm\\.?l');
    // R86: greeting is profile-driven for every archetype; the
    // snap-wave fallback remains only for non-archetype bodies.
    expect(human).toContain("gesture === 'greet' && !archetype");
    expect(human).toContain('CAST_PROFILES[archetype.id]');
  });

  it('people/residential wiring and hand pumps untouched', () => {
    const people = src('../src/scene/people.ts');
    expect(people).toContain("addIdler(spec, spot.at, spot.face, false, 'residential')");
    const ground = src('../src/scene/groundDetails.ts');
    expect(ground).toContain('detail-hand-pumps');
  });
});
