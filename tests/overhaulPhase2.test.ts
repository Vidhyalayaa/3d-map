import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ARCHETYPE_BY_ID, CAST_POOLS, NEPALI_CAST, castSequence, chooseArchetype,
  circlesCollide, compassFor, eyeHeightFor, greetingFor, jumpStep,
  noticeHeadYaw, playerAvoidOffset, talkPrompt, EYE_HEIGHT, CROUCH_EYE_HEIGHT,
  JUMP_VELOCITY, NOTICE_RANGE, PLAYER_HEIGHT, TALK_RANGE,
  type CastContext,
} from '../src/scene/nepaliCast';
import { buildArchetypeAccessories } from '../src/scene/humanModel';
import { walkerGeometry, WALKER_LIMBS } from '../src/scene/traffic';

// OVERHAUL PHASE 2 (2026-12-08): human characters, animation, player
// movement, collision, interaction (§1/§2/§5/§22/§23). Guards: the
// Nepali cast from FUry's character sheet exists with age/height/
// build/pace variety; no archetype repeats inside a visible area;
// greetings vary and direction hints come only from real named
// places; notice/avoid/collision math is bounded; player eye/jump/
// crouch behave; instanced accessory fins + aCast shader present;
// wiring present in people/traffic/explore/CityScene.

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const tris = (g: { getAttribute: (n: string) => { count: number } }) =>
  g.getAttribute('position').count / 3;

describe('Overhaul Phase 2 — Nepali cast', () => {
  it('contains the full character-sheet cast', () => {
    const ids = NEPALI_CAST.map((a) => a.id);
    expect(ids).toEqual([
      'hoodieYouth', 'kurtaWoman', 'studentBoy', 'schoolgirl', 'elderTopi',
      'elderShawl', 'worker', 'jerseyBoy', 'floralGirl', 'police',
      'vendor', 'shopkeeper',
    ]);
  });

  it('ages, heights, builds and paces vary like a real street', () => {
    const ages = new Set(NEPALI_CAST.map((a) => a.age));
    expect(ages).toEqual(new Set(['child', 'youth', 'adult', 'older']));
    const heights = NEPALI_CAST.map((a) => a.height);
    expect(Math.min(...heights)).toBeLessThan(1.4); // children
    expect(Math.max(...heights)).toBeGreaterThan(1.7); // tall adults
    expect(new Set(heights).size).toBeGreaterThanOrEqual(10);
    const elder = ARCHETYPE_BY_ID.get('elderShawl')!;
    const youth = ARCHETYPE_BY_ID.get('studentBoy')!;
    expect(elder.speed).toBeLessThan(youth.speed * 0.75);
    expect(NEPALI_CAST.some((a) => a.female)).toBe(true);
    expect(NEPALI_CAST.some((a) => !a.female)).toBe(true);
    for (const a of NEPALI_CAST) {
      expect(a.tops.length, a.id).toBeGreaterThanOrEqual(2);
      expect(a.greetings.length, a.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('clothing cues cover kurta, topi, uniform, shawl, police, apron, hood', () => {
    const accessories = new Set(NEPALI_CAST.map((a) => a.accessory));
    for (const cue of ['hood', 'kurta', 'backpack', 'uniform', 'topiVest', 'shawl', 'jersey', 'dress', 'police', 'apron', 'phone']) {
      expect(accessories.has(cue as never), cue).toBe(true);
    }
    const hairs = new Set(NEPALI_CAST.map((a) => a.hair));
    for (const hair of ['short', 'ponytail', 'greyBun', 'covered']) {
      expect(hairs.has(hair as never), hair).toBe(true);
    }
  });

  it('context pools are plausible and every pool is duplicate-safe', () => {
    expect(CAST_POOLS.education).toContain('schoolgirl');
    expect(CAST_POOLS.education).toContain('studentBoy');
    expect(CAST_POOLS.shopfront).toContain('vendor');
    expect(CAST_POOLS.shopfront).toContain('shopkeeper');
    expect(CAST_POOLS.office).toContain('police');
    for (const pool of Object.values(CAST_POOLS)) {
      expect(new Set(pool).size).toBe(pool.length);
      expect(pool.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('no archetype repeats within a visible-area window (any context)', () => {
    for (const context of Object.keys(CAST_POOLS) as CastContext[]) {
      const seq = castSequence(context, 60, 7).map((a) => a.id);
      for (let i = 0; i < seq.length; i++) {
        const window = seq.slice(Math.max(0, i - 5), i);
        expect(window, `${context} @${i}`).not.toContain(seq[i]);
      }
      // A street still shows real variety, not two alternating people.
      expect(new Set(seq).size, context).toBeGreaterThanOrEqual(6);
    }
  });

  it('archetype choice is deterministic', () => {
    expect(chooseArchetype('street', 42, []).id).toBe(chooseArchetype('street', 42, []).id);
    expect(castSequence('park', 12).map((a) => a.id))
      .toEqual(castSequence('park', 12).map((a) => a.id));
  });
});

describe('Overhaul Phase 2 — interaction foundation', () => {
  it('greet prompt is contextual: only inside talking range', () => {
    const elder = ARCHETYPE_BY_ID.get('elderTopi')!;
    expect(talkPrompt(elder, TALK_RANGE - 0.1)).toContain('E — greet');
    expect(talkPrompt(elder, TALK_RANGE + 0.1)).toBeNull();
    expect(talkPrompt(elder, Number.NaN)).toBeNull();
  });

  it('greetings vary by person and archetype (no identical loops)', () => {
    const lines = new Set<string>();
    for (const a of NEPALI_CAST) {
      for (let seed = 0; seed < 8; seed++) lines.add(greetingFor(a, seed * 1.37, { x: 0, z: 0 }));
    }
    expect(lines.size).toBeGreaterThanOrEqual(24);
    for (const line of lines) expect(line.length).toBeGreaterThan(5);
  });

  it('direction hints use only real nearby named places', () => {
    const a = ARCHETYPE_BY_ID.get('worker')!;
    const near = greetingFor(a, 1, { x: 0, z: 0 }, [{ name: 'Mahendra Statue Park', x: 0, z: -120 }]);
    expect(near).toContain('Mahendra Statue Park');
    expect(near).toContain('north');
    // Too close / too far / unnamed: no hint invented.
    expect(greetingFor(a, 1, { x: 0, z: 0 }, [{ name: 'X Park', x: 3, z: 0 }])).not.toContain('X Park');
    expect(greetingFor(a, 1, { x: 0, z: 0 }, [{ name: 'Far Place', x: 900, z: 0 }])).not.toContain('Far Place');
    expect(greetingFor(a, 1, { x: 0, z: 0 }, [{ name: ' ', x: 100, z: 0 }])).not.toContain('metres');
    expect(compassFor(0, -10)).toBe('north');
    expect(compassFor(10, 0)).toBe('east');
    expect(compassFor(0, 10)).toBe('south');
    expect(compassFor(-10, 0)).toBe('west');
  });

  it('NPC head notice is clamped, faded and range-limited', () => {
    expect(noticeHeadYaw(0, 0.5, 2)).toBeCloseTo(0.5, 5);
    expect(noticeHeadYaw(0, Math.PI, 2)).toBeLessThanOrEqual(0.75);
    expect(noticeHeadYaw(0, 0.5, NOTICE_RANGE + 1)).toBe(0);
    expect(Math.abs(noticeHeadYaw(0, 0.5, NOTICE_RANGE - 0.2)))
      .toBeLessThan(Math.abs(noticeHeadYaw(0, 0.5, 2)));
  });

  it('walkers step aside for the player only when blocked', () => {
    const heading = { x: 0, z: -1 };
    expect(playerAvoidOffset({ x: 0, z: 0 }, heading, { x: 0.2, z: -1.5 })).not.toBe(0);
    expect(playerAvoidOffset({ x: 0, z: 0 }, heading, { x: 3, z: -1.5 })).toBe(0); // not in the way
    expect(playerAvoidOffset({ x: 0, z: 0 }, heading, { x: 0, z: 2 })).toBe(0); // behind
    expect(playerAvoidOffset({ x: 0, z: 0 }, heading, { x: 0, z: -8 })).toBe(0); // far ahead
  });

  it('body collision circles behave', () => {
    expect(circlesCollide(0, 0, 0.32, 0.5, 0, 0.32)).toBe(true);
    expect(circlesCollide(0, 0, 0.32, 0.8, 0, 0.32)).toBe(false);
    expect(circlesCollide(0, 0, 0.32, 0, 0, 0.32)).toBe(true);
  });
});

describe('Overhaul Phase 2 — player movement/camera', () => {
  it('eye height is human, breathing/bob centimetre-scale', () => {
    expect(PLAYER_HEIGHT).toBeGreaterThan(EYE_HEIGHT);
    expect(EYE_HEIGHT).toBeGreaterThan(CROUCH_EYE_HEIGHT);
    const rest = [0, 1, 2, 3].map((t) => eyeHeightFor({ time: t, speed: 0, phase: 0 }));
    for (const y of rest) expect(Math.abs(y - EYE_HEIGHT)).toBeLessThan(0.01);
    const walk = eyeHeightFor({ time: 0, speed: 2, phase: Math.PI / 2 });
    expect(walk - EYE_HEIGHT).toBeGreaterThan(0.01);
    expect(walk - EYE_HEIGHT).toBeLessThan(0.05); // no motion-sickness shake
    expect(eyeHeightFor({ time: 0, speed: 0, phase: 0, crouched: true }))
      .toBeLessThan(EYE_HEIGHT - 0.3);
    expect(eyeHeightFor({ time: 0, speed: 0, phase: 0, jumpY: 0.4 }))
      .toBeCloseTo(EYE_HEIGHT + 0.4, 2);
  });

  it('jump rises and lands grounded', () => {
    let y = 0, vy = JUMP_VELOCITY, peak = 0;
    for (let i = 0; i < 200; i++) {
      [y, vy] = jumpStep(y, vy, 1 / 60);
      peak = Math.max(peak, y);
      expect(y).toBeGreaterThanOrEqual(0);
    }
    expect(peak).toBeGreaterThan(0.35);
    expect(peak).toBeLessThan(0.8);
    expect(y).toBe(0);
    expect(vy).toBe(0);
  });
});

describe('Overhaul Phase 2 — geometry + wiring', () => {
  it('rigged archetype accessories merge per anchor', () => {
    for (const a of NEPALI_CAST) {
      const parts = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height);
      expect(parts.length, a.id).toBeGreaterThanOrEqual(1);
      expect(parts.length, a.id).toBeLessThanOrEqual(5); // head/chest/hips/wristL/wristR (R86)
      for (const part of parts) {
        expect(part.mesh.name).toContain(a.id);
        expect(tris(part.mesh.geometry)).toBeGreaterThan(0);
      }
    }
    const topi = buildArchetypeAccessories(ARCHETYPE_BY_ID.get('elderTopi')!, '#e7e0cf', '#6b6257', 1.65);
    expect(topi.some((p) => p.anchor === 'head')).toBe(true);
    expect(topi.some((p) => p.anchor === 'chest')).toBe(true);
  });

  it('instanced walker carries cast accessory fins (documented pin)', () => {
    expect(tris(walkerGeometry('#b07a52', false))).toBe(126); // R130 umbrella +12
    expect(tris(walkerGeometry('#b07a52', true))).toBe(130); // R130 umbrella +12
    const limb = walkerGeometry('#b07a52', false).getAttribute('limb');
    const tags = new Set(Array.from(limb.array as Float32Array));
    for (let tag = 20; tag <= 31; tag++) expect(tags.has(tag), `tag ${tag}`).toBe(true);
    expect(WALKER_LIMBS.cast).toBe(true);
  });

  it('aCast shader collapses fins per archetype and stoops elders', () => {
    const traffic = src('../src/scene/traffic.ts');
    expect(traffic).toContain('attribute float aCast;');
    expect(traffic).toContain('limb > 19.5');
    expect(traffic).toContain('Elder stoop');
    expect(traffic).toContain('chooseArchetype(castContext');
    expect(traffic).toContain('walkerBlocksCircle');
    expect(traffic).toContain('interactWalker');
  });

  it('rigged cast, gestures and interaction are wired end to end', () => {
    const people = src('../src/scene/people.ts');
    expect(people).toContain('chooseArchetype(context');
    expect(people).toContain('nearestTalk');
    expect(people).toContain('blocksCircle');
    expect(people).toContain('setPlayer');
    const human = src('../src/scene/humanModel.ts');
    expect(human).toContain('buildArchetypeAccessories');
    expect(human).toContain("gesture === 'greet'");
    expect(human).toContain("gesture === 'phone'");
    expect(human).toContain("gesture === 'vendor'");
    const explore = src('../src/scene/explore.ts');
    expect(explore).toContain('eyeHeightFor');
    expect(explore).toContain('onInteract');
    expect(explore).toContain('KeyX');
    const city = src('../src/scene/CityScene.ts');
    expect(city).toContain('onInteract');
    expect(city).toContain('walkerBlocksCircle');
    expect(city).toContain('setTalkPrompt');
  });

  it('densities and protected content untouched by Phase 2', () => {
    const traffic = src('../src/scene/traffic.ts');
    // Spawn counts still come from the same density formula.
    expect(traffic).toContain('const wScale = wTotal > maxPeople ? maxPeople / wTotal : 1;');
    const people = src('../src/scene/people.ts');
    expect(people).toContain('PARK_CAST');
    // Phase 1 micro-scatter / hand pumps / signboards not removed.
    const ground = src('../src/scene/groundDetails.ts');
    expect(ground).toContain('detail-micro-stones');
    expect(ground).toContain('detail-hand-pumps');
  });
});
