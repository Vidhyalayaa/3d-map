import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ARCHETYPE_BY_ID, NEPALI_CAST } from '../src/scene/nepaliCast';
import { CAST_AUDIT_R86, CAST_PROFILES, SKIN_RAMP, castVariation } from '../src/scene/castRealism';
import { closeUpPose, greetingEnvelope } from '../src/scene/closeUpCharacter';
import { buildArchetypeAccessories } from '../src/scene/humanModel';
import { createRideVehicle } from '../src/scene/rideVehicles';
import { walkerGeometry } from '../src/scene/traffic';

// REALISM ROUND 86 — characters close-up uplift, all 12 Nepali
// cast archetypes + helmeted rider. Higgsfield unavailable:
// in-engine procedural detail only. Guards: audit inventory,
// per-archetype merged detail with bounded tris/bounds at 2 m
// scale, seeded neighbour variation with age gates, profile
// gait/greeting behaviour, instanced-crowd shader detail at
// zero triangles, rider geometry, wiring, no invented text.

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const tris = (g: { getAttribute: (n: string) => { count: number } }) =>
  g.getAttribute('position').count / 3;

describe('R86 — audit + profiles', () => {
  it('audit covers all 12 archetypes plus the helmeted rider', () => {
    expect(CAST_AUDIT_R86).toHaveLength(13);
    for (const a of NEPALI_CAST) expect(CAST_AUDIT_R86).toContain(a.id);
    expect(CAST_AUDIT_R86).toContain('helmetedRider');
    for (const a of NEPALI_CAST) {
      const p = CAST_PROFILES[a.id];
      expect(p.clothing.length, a.id).toBeGreaterThanOrEqual(5);
      expect(p.breathRate, a.id).toBeGreaterThan(0.15);
      expect(p.breathRate, a.id).toBeLessThan(0.4);
    }
    // Elders stoop + swing less; children bounce + breathe faster;
    // police upright + restrained.
    expect(CAST_PROFILES.elderTopi.stoop).toBeGreaterThan(0);
    expect(CAST_PROFILES.elderShawl.armSwing).toBeLessThan(CAST_PROFILES.hoodieYouth.armSwing);
    expect(CAST_PROFILES.jerseyBoy.bounce).toBeGreaterThan(1.2);
    expect(CAST_PROFILES.floralGirl.breathRate).toBeGreaterThan(CAST_PROFILES.elderTopi.breathRate);
    expect(CAST_PROFILES.police.stoop).toBeLessThan(0);
    expect(CAST_PROFILES.kurtaWoman.greet).toBe('namaste');
    expect(CAST_PROFILES.vendor.greet).toBe('beckon');
  });

  it('seeded variation: deterministic, neighbours differ, age gates hold', () => {
    for (const a of NEPALI_CAST) {
      expect(castVariation(a, 5)).toEqual(castVariation(a, 5));
      const combos = new Set<string>();
      for (let s = 0; s < 24; s++) {
        const v = castVariation(a, s);
        combos.add([v.skinHex, v.hairHex, v.hairStyle, v.accent, v.glasses, v.watch, v.bangles].join('|'));
        expect(SKIN_RAMP.some((r) => r.hex === v.skinHex && r.mul === v.skinMul), a.id).toBe(true);
        expect(v.heightScale, a.id).toBeGreaterThan(0.95);
        expect(v.heightScale, a.id).toBeLessThan(1.05);
        expect(v.buildScale, a.id).toBeGreaterThan(0.92);
        expect(v.buildScale, a.id).toBeLessThan(1.08);
        if (a.age === 'child') { expect(v.glasses).toBe(false); expect(v.moustache).toBe(false); }
        if (a.age === 'older') expect(['#a49a8c', '#b8b2a6', '#8f867a', '#c4beb2']).toContain(v.hairHex);
        if (!a.female) { expect(v.bindi).toBe(false); expect(v.bangles).toBe(false); }
      }
      expect(combos.size, a.id).toBeGreaterThanOrEqual(20); // neighbours are not clones
      // Consecutive seeds differ in at least two visible fields.
      for (let s = 0; s < 12; s++) {
        const x = castVariation(a, s), y = castVariation(a, s + 1);
        const diff = [x.skinHex !== y.skinHex, x.hairHex !== y.hairHex, x.hairStyle !== y.hairStyle,
          x.accent !== y.accent, Math.abs(x.heightScale - y.heightScale) > 0.01,
          Math.abs(x.buildScale - y.buildScale) > 0.01].filter(Boolean).length;
        expect(diff, `${a.id} seed ${s}`).toBeGreaterThanOrEqual(2);
      }
    }
  });
});

describe('R86 — close-up geometry, every archetype', () => {
  it('merged per anchor (5), followBone, bounded tris, sane 2 m bounds', () => {
    for (const a of NEPALI_CAST) {
      const parts = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height, 3);
      expect(parts.map((p) => p.anchor).sort(), a.id)
        .toEqual(['chest', 'head', 'hips', 'wristL', 'wristR']);
      expect(parts.every((p) => p.followBone), a.id).toBe(true);
      const total = parts.reduce((n, p) => n + tris(p.mesh.geometry), 0);
      expect(total, a.id).toBeGreaterThan(1200); // beyond round-66 hoodie floor
      expect(total, a.id).toBeLessThan(2600); // bounded per body (LOD/merged)
      for (const part of parts) {
        part.mesh.geometry.computeBoundingBox();
        const b = part.mesh.geometry.boundingBox!;
        // Nothing floats metres off the body; front detail stays
        // within ~20 cm of the anchor plane, crown under ~27 cm.
        expect(Math.abs(b.min.x), `${a.id}/${part.anchor}`).toBeLessThan(0.32);
        expect(Math.abs(b.max.x), `${a.id}/${part.anchor}`).toBeLessThan(0.32);
        expect(b.min.z, `${a.id}/${part.anchor}`).toBeGreaterThan(-0.30); // skirt/kurta flare radius
        expect(b.max.z, `${a.id}/${part.anchor}`).toBeLessThan(0.36);
        expect(b.max.y, `${a.id}/${part.anchor}`).toBeLessThan(0.28);
        // Ground contact: no accessory reaches below ankle height
        // from its anchor (hips anchor ~0.9 m, worst kurta salwar).
        expect(b.min.y, `${a.id}/${part.anchor}`).toBeGreaterThan(-0.8);
      }
      // Face detail present on the head anchor front plane.
      const head = parts.find((p) => p.anchor === 'head')!;
      head.mesh.geometry.computeBoundingBox();
      expect(head.mesh.geometry.boundingBox!.min.z, a.id).toBeLessThan(-0.055);
      // Hands reach fingertip length on both wrists.
      for (const anchor of ['wristL', 'wristR'] as const) {
        const hand = parts.find((p) => p.anchor === anchor)!;
        hand.mesh.geometry.computeBoundingBox();
        expect(hand.mesh.geometry.boundingBox!.min.y, `${a.id}/${anchor}`).toBeLessThan(-0.14);
      }
    }
  });

  it('seed changes the authored detail (accent/hair/variants), same seed identical', () => {
    const kurta = ARCHETYPE_BY_ID.get('kurtaWoman')!;
    const colourSig = (seed: number) => buildArchetypeAccessories(kurta, kurta.tops[0], kurta.bottoms[0], kurta.height, seed)
      .map((p) => Array.from(p.mesh.geometry.getAttribute('color').array as Float32Array)
        .reduce((n, x) => n + x, 0).toFixed(3)).join('|');
    expect(colourSig(4)).toBe(colourSig(4));
    const sigs = new Set([0, 1, 2, 3, 4, 5, 6, 7].map(colourSig));
    expect(sigs.size).toBeGreaterThanOrEqual(6);
  });

  it('police badge plain, topi patterned by colour only — no invented text tokens', () => {
    const human = src('../src/scene/humanModel.ts');
    expect(human).toContain('plain badge disc, no insignia');
    expect(human).toContain('Dhaka topi: patterned bands (colours/dots only, no text)');
    expect(human).not.toMatch(/insignia text|badge text|name tag/i);
  });
});

describe('R86 — gait / idle / greeting polish per profile', () => {
  it('namaste brings both arms up with inward roll and a bow, enveloped', () => {
    const p = CAST_PROFILES.elderTopi;
    const pose = closeUpPose({ time: 1.2, speed: 0, phase: 0, greeting: 1.2 }, p);
    expect(pose.shoulderL).toBeLessThan(-0.5);
    expect(pose.shoulderR).toBeLessThan(-0.5);
    expect(pose.elbowL).toBeLessThan(-1.5);
    expect(pose.armRollL).toBeGreaterThan(0.3);
    expect(pose.armRollR).toBeLessThan(-0.3);
    expect(pose.headPitch).toBeGreaterThan(0.1);
    expect(greetingEnvelope(0)).toBe(0);
    const done = closeUpPose({ time: 3, speed: 0, phase: 0, greeting: null }, p);
    expect(Math.abs(done.shoulderL)).toBeLessThan(0.01);
    // ROUND 91 natural carry angle at rest; ROUND 112 breathing
    // shoulder rise moves it ±0.012 around 0.05.
    expect(done.armRollL).toBeGreaterThan(0.05 - 0.012);
    expect(done.armRollL).toBeLessThan(0.05 + 0.012);
  });

  it('nod and beckon differ from wave; child gait bounces, elder restrained', () => {
    const nod = closeUpPose({ time: 1.2, speed: 0, phase: 0, greeting: 1.2 }, CAST_PROFILES.police);
    expect(nod.headPitch).toBeGreaterThan(0.12);
    expect(nod.shoulderR).toBeGreaterThan(-1.2); // no wave raise
    const beckonA = closeUpPose({ time: 1.0, speed: 0, phase: 0, greeting: 1.0 }, CAST_PROFILES.vendor);
    const beckonB = closeUpPose({ time: 1.3, speed: 0, phase: 0, greeting: 1.3 }, CAST_PROFILES.vendor);
    expect(Math.abs(beckonA.elbowR - beckonB.elbowR)).toBeGreaterThan(0.15); // curls
    const child = closeUpPose({ time: 0, speed: 1.3, phase: 0.25, greeting: null }, CAST_PROFILES.jerseyBoy);
    const elder = closeUpPose({ time: 0, speed: 1.3, phase: 0.25, greeting: null }, CAST_PROFILES.elderShawl);
    expect(Math.abs(child.shoulderL)).toBeGreaterThan(Math.abs(elder.shoulderL) * 1.5);
    expect(elder.chestPitch).toBeGreaterThan(child.chestPitch); // stoop
    // Breathing present for every profile at rest, degree-scale.
    for (const a of NEPALI_CAST) {
      const quarter = 1 / (4 * CAST_PROFILES[a.id].breathRate);
      const x = closeUpPose({ time: 0, speed: 0, phase: 0, greeting: null }, CAST_PROFILES[a.id]);
      const y = closeUpPose({ time: quarter, speed: 0, phase: 0, greeting: null }, CAST_PROFILES[a.id]);
      expect(Math.abs(x.chestPitch - y.chestPitch), a.id).toBeGreaterThan(0.002);
      expect(Math.abs(x.chestPitch), a.id).toBeLessThan(0.12);
    }
  });
});

describe('R86 — instanced crowd + rider (LOD paths)', () => {
  it('walker geometry pin unchanged (shader-only uplift, zero tris)', () => {
    expect(tris(walkerGeometry('#b07a52', false))).toBe(126); // R130 umbrella +12
    expect(tris(walkerGeometry('#b07a52', true))).toBe(130); // R130 umbrella +12
    const traffic = src('../src/scene/traffic.ts');
    expect(traffic).toContain('REALISM ROUND 86: instanced-crowd close-up detail');
    expect(traffic).toContain('REALISM ROUND 86: gait character per archetype');
    expect(traffic).toContain('REALISM ROUND 86: rider close-up shading');
    expect(traffic).toContain('cloth-r86');
    expect(traffic).toContain('vehdetail-r96'); // cache key bumped R96 (was r86)
  });

  it('helmeted ride rider carries visor/strap/face/fingers/boots, grounded', () => {
    const bike = createRideVehicle('bike');
    const names: string[] = [];
    bike.traverse((o) => { if (o.name.startsWith('r86-')) names.push(o.name); });
    for (const token of ['r86-helmet-shell', 'r86-visor', 'r86-helmet-strap', 'r86-chin-bar',
      'r86-eye', 'r86-brow', 'r86-nose', 'r86-mouth', 'r86-jacket-zip', 'r86-finger', 'r86-boot-sole']) {
      expect(names, token).toContain(token);
    }
    const tuk = createRideVehicle('tuktuk');
    const tukNames: string[] = [];
    tuk.traverse((o) => { if (o.name.startsWith('r86-')) tukNames.push(o.name); });
    expect(tukNames).toContain('r86-hair');
    expect(tukNames).toContain('r86-eye');
  });

  it('wiring: seed flows people/explore -> body; hand pumps untouched', () => {
    const people = src('../src/scene/people.ts');
    expect(people).toContain('castVariation(person.archetype, person.castIndex)');
    expect(people).toContain('archetype, index)');
    const human = src('../src/scene/humanModel.ts');
    expect(human).toContain('const closeUp = archetype !== undefined;');
    expect(human).toContain('castVariation(archetype, seed)');
    const explore = src('../src/scene/explore.ts');
    expect(explore).toContain('arch, 7)');
    const ground = src('../src/scene/groundDetails.ts');
    expect(ground).toContain('detail-hand-pumps');
  });
});
