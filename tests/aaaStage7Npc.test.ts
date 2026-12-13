import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ambientGreetAllowed, ambientGreetingPair, contextualGreeting, timeGreeting,
  AMBIENT_GREET_COOLDOWN_S, type GreetingContext,
} from '../src/scene/cityLife';
import { ARCHETYPE_BY_ID, placeHintFor, talkPrompt } from '../src/scene/nepaliCast';
import { GREET_DURATION, greetingEnvelope } from '../src/scene/closeUpCharacter';
import {
  Inventory, errandHudLine, errandObjective, errandProgress, generateErrand,
  parseSave, restoreErrand, serializeSave, tickErrand,
  type Errand, type SaveGame,
} from '../src/scene/damage';
import {
  CUE_NOTES, ONE_SHOT_PEAK, WorldAudio, spatialGain, spatialPan, worldGains, SILENT_STATE,
} from '../src/scene/worldAudio';

// AAA Stage 7 / A5+A6 — sound, NPC, gameplay (round 69).
// Generic fictional greetings only; destinations are real named
// places passed in by the caller (fixtures here stand in for
// data POIs). Audio is synthesized, conservative, off by
// default; listen-check on the laptop remains pending.

const baseCtx: GreetingContext = {
  archetype: 'kurtaWoman', hour: 9, context: 'street',
  activity: 'stroll', destinationName: null,
  memory: { count: 0, lastAt: -1e9 }, now: 1000, seed: 42,
};

describe('Stage 7 A6 context-aware greetings', () => {
  it('time-of-day heads in romanised Nepali', () => {
    expect(timeGreeting(7)).toContain('Shubha bihani');
    expect(timeGreeting(13)).toContain('Shubha din');
    expect(timeGreeting(18)).toContain('Shubha sanjh');
    expect(timeGreeting(23)).toContain('Shubha ratri');
    expect(timeGreeting(2)).toContain('Shubha ratri');
    expect(contextualGreeting(baseCtx)).toContain('Shubha bihani');
    expect(contextualGreeting({ ...baseCtx, hour: 19 })).toContain('Shubha sanjh');
  });

  it('weather beats place beats archetype flavour', () => {
    const rain = contextualGreeting({ ...baseCtx, rain: 0.9, context: 'park' });
    expect(rain.toLowerCase()).toMatch(/pani|downpour/);
    const fog = contextualGreeting({ ...baseCtx, fog: 0.9 });
    expect(fog.toLowerCase()).toMatch(/kuhiro|fog/);
    const wind = contextualGreeting({ ...baseCtx, wind: 0.9 });
    expect(wind.toLowerCase()).toMatch(/hawa|wind/);
    const park = contextualGreeting({ ...baseCtx, context: 'park' });
    expect(park.toLowerCase()).toMatch(/park|bench|sit/);
    const elder = contextualGreeting({ ...baseCtx, archetype: 'elderTopi', context: undefined });
    expect(elder.toLowerCase()).toMatch(/babu|mahendranagar has grown/);
    const police = contextualGreeting({ ...baseCtx, archetype: 'police', context: undefined });
    expect(police.toLowerCase()).toMatch(/cross carefully|footpath/);
  });

  it('returning memory changes the head, context tail survives', () => {
    const recent = contextualGreeting({ ...baseCtx, memory: { count: 1, lastAt: 900 } });
    expect(recent).toContain('just met');
    const regular = contextualGreeting({ ...baseCtx, memory: { count: 5, lastAt: 0 } });
    expect(regular).toContain('familiar face');
    const returning = contextualGreeting({ ...baseCtx, memory: { count: 1, lastAt: 0 } });
    expect(returning).toContain('feri bhetda');
  });

  it('destination/errand talk only names a caller-supplied real place', () => {
    const headed = contextualGreeting({
      ...baseCtx, activity: 'school', destinationName: 'Siddhanath Campus',
    });
    expect(headed).toContain('heading to Siddhanath Campus');
    const bus = contextualGreeting({
      ...baseCtx, activity: 'waitBus', destinationName: 'Bus Park',
    });
    expect(bus).toContain('waiting for a bus near Bus Park');
    // No destination supplied -> generic activity talk, no place invented.
    const generic = contextualGreeting({ ...baseCtx, activity: 'shop' });
    expect(generic).toContain('out for some shopping');
    expect(generic).not.toContain('Campus');
  });

  it('seed varies the clause; lines stay short (no dialogue tree)', () => {
    const lines = new Set<string>();
    for (let seed = 0; seed < 24; seed++) {
      lines.add(contextualGreeting({ ...baseCtx, seed, context: 'shopfront' }));
    }
    expect(lines.size).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line.split('.').filter(Boolean).length).toBeLessThanOrEqual(4);
    }
  });

  it('place hint rule unchanged: real place 25-450 m only', () => {
    expect(placeHintFor({ x: 0, z: 0 }, [{ name: 'Mahendra Statue Park', x: 0, z: -120 }]))
      .toContain('Mahendra Statue Park is about 100 metres to the north');
    expect(placeHintFor({ x: 0, z: 0 }, [{ name: 'Near Place', x: 3, z: 0 }])).toBeNull();
    expect(placeHintFor({ x: 0, z: 0 }, [{ name: 'Far Place', x: 900, z: 0 }])).toBeNull();
    expect(placeHintFor({ x: 0, z: 0 }, [])).toBeNull();
  });

  it('prompt is clear and range-gated', () => {
    const elder = ARCHETYPE_BY_ID.get('elderTopi')!;
    expect(talkPrompt(elder, 2)).toContain('E — greet');
    expect(talkPrompt(elder, 2)).toContain('Namaste');
    expect(talkPrompt(elder, 2)).toContain('elderly man in a Dhaka topi');
    expect(talkPrompt(elder, 9)).toBeNull();
  });

  it('gesture sync: greet window is the round-66 envelope duration', () => {
    expect(GREET_DURATION).toBe(2.4);
    expect(greetingEnvelope(0)).toBe(0);
    expect(greetingEnvelope(1.2)).toBeGreaterThan(0.9);
    expect(greetingEnvelope(GREET_DURATION)).toBe(0);
    const people = readFileSync('src/scene/people.ts', 'utf8');
    const traffic = readFileSync('src/scene/traffic.ts', 'utf8');
    expect(people).toContain('best.greetT = 2.4');
    expect(traffic).toContain('best.greetT = 2.4');
    expect(people).toContain('contextualGreeting');
    expect(traffic).toContain('contextualGreeting');
  });

  it('NPC-to-NPC ambient greetings are gated and cooled down', () => {
    const idle = { greetT: 0, reactT: 0, cooldownT: 0 };
    expect(ambientGreetAllowed(1.8, idle, idle, 20)).toBe(true);
    expect(ambientGreetAllowed(4, idle, idle, 20)).toBe(false);
    expect(ambientGreetAllowed(1.8, { ...idle, greetT: 1 }, idle, 20)).toBe(false);
    expect(ambientGreetAllowed(1.8, idle, { ...idle, cooldownT: 10 }, 20)).toBe(false);
    expect(ambientGreetAllowed(1.8, idle, idle, 200)).toBe(false);
    expect(AMBIENT_GREET_COOLDOWN_S).toBeGreaterThanOrEqual(30);
    const [a, b] = ambientGreetingPair(3, 8);
    expect(a).toContain('Shubha bihani');
    expect(b).toContain('Namaste');
    const people = readFileSync('src/scene/people.ts', 'utf8');
    expect(people).toContain('ambientGreetings');
    expect(people).toContain('ambientScanT = 2.5');
  });
});

const PLACES = [
  { name: 'Alpha Chowk Shop', x: 40, z: 0 },
  { name: 'Beta Campus', x: 700, z: -300 },
  { name: 'Gamma Park', x: -650, z: 250 },
  { name: 'Delta Bus Park', x: 900, z: 400 },
];

function deliveryErrand(): Errand {
  for (let seed = 1; seed < 60; seed++) {
    const e = generateErrand(PLACES, { x: 0, z: 0 }, seed);
    if (e && e.kind === 'delivery') return e;
  }
  throw new Error('no delivery errand generated');
}

describe('Stage 7 delivery errand end-to-end', () => {
  it('start: objective marker target + HUD name the real pickup POI', () => {
    const e = deliveryErrand();
    expect(e.state).toBe('pickup');
    expect(e.timeLeft).toBeGreaterThan(300);
    const o = errandObjective(e, { x: 0, z: 0 })!;
    expect(o.stage).toBe(1);
    expect(o.name).toBe(e.fromName);
    expect(o.action).toContain('Collect the parcel');
    expect(o.distance).toBeCloseTo(Math.hypot(e.fromX, e.fromZ), 5);
    const hud = errandHudLine(e, { x: 0, z: 0 })!;
    expect(hud).toContain('Delivery 1/2');
    expect(hud).toContain(e.fromName);
    expect(hud).toContain(`Rs ${e.reward}`);
    expect(hud).toContain('T cancel');
    expect(hud).toMatch(/\d+ m (north|south|east|west)/);
  });

  it('full flow: pickup -> parcel -> dropoff -> reward state', () => {
    const e = deliveryErrand();
    const inv = new Inventory();
    expect(errandProgress(e, { x: e.fromX + 100, z: e.fromZ })).toBeNull();
    const pickupLine = errandProgress(e, { x: e.fromX, z: e.fromZ });
    expect(pickupLine).toContain('Parcel collected');
    inv.add({ id: 'parcel', kind: 'parcel', label: `Parcel for ${e.toName}`, qty: 1, weight: 1.2 });
    expect(inv.find('parcel')).toBeTruthy();
    const o = errandObjective(e, { x: e.fromX, z: e.fromZ })!;
    expect(o.stage).toBe(2);
    expect(o.name).toBe(e.toName);
    expect(o.progress).toBe(0.5);
    expect(errandHudLine(e, { x: e.fromX, z: e.fromZ })).toContain('Delivery 2/2');
    const doneLine = errandProgress(e, { x: e.toX, z: e.toZ });
    expect(doneLine).toContain(`Earned Rs ${e.reward}`);
    expect(e.state).toBe('done');
    expect(errandObjective(e, { x: 0, z: 0 })).toBeNull();
    expect(errandHudLine(e, { x: 0, z: 0 })).toBeNull();
  });

  it('failure: timer expiry fails once, no state corruption', () => {
    const e = deliveryErrand();
    expect(tickErrand(e, 10)).toBeNull();
    expect(e.timeLeft).toBeLessThan(e.totalTime!);
    e.timeLeft = 0.5;
    expect(tickErrand(e, 1)).toBe('failed');
    // Caller clears the errand on failure (explore.ts); the pure
    // tick itself never flips state or invents a reward.
    expect(e.state).toBe('pickup');
    const explore = readFileSync('src/scene/explore.ts', 'utf8');
    expect(explore).toContain("tickErrand(this.errand");
    expect(explore).toContain('ran out of time — no reward, no penalty');
    expect(explore).toContain('Errand cancelled');
    expect(explore).toContain('errandPin');
    expect(explore).toContain('Follow the amber marker');
  });

  it('save/load persistence mid-errand, corrupt errand dropped', () => {
    const e = deliveryErrand();
    errandProgress(e, { x: e.fromX, z: e.fromZ });
    tickErrand(e, 42);
    const save: SaveGame = {
      version: 1, savedAt: 123, player: { x: e.fromX, z: e.fromZ, yaw: 0, mode: 'walk' },
      vehicle: null, interiors: null,
      inventory: [{ id: 'parcel', kind: 'parcel', label: `Parcel for ${e.toName}`, qty: 1, weight: 1.2 }],
      wallet: 500, wantedHeat: 0, hour: 10, greetings: [1, 2],
      errand: e, stats: { errandsDone: 3, repairs: 0, explosions: 0 },
    };
    const restored = parseSave(serializeSave(save))!;
    expect(restored.errand).toEqual(e);
    expect(restored.errand!.state).toBe('dropoff');
    expect(restored.inventory[0].id).toBe('parcel');
    // Corrupt / invented-shape errands restore as none.
    expect(restoreErrand(null)).toBeNull();
    expect(restoreErrand({ ...e, kind: 'heist' })).toBeNull();
    expect(restoreErrand({ ...e, state: 'done' })).toBeNull();
    expect(restoreErrand({ ...e, fromX: Number.NaN })).toBeNull();
    expect(restoreErrand({ ...e, fromName: ' ' })).toBeNull();
    const clamped = restoreErrand({ ...e, reward: 1e12, timeLeft: 1e12 })!;
    expect(clamped.reward).toBeLessThanOrEqual(100000);
    expect(clamped.timeLeft).toBeLessThanOrEqual(clamped.totalTime!);
    // Pre-Stage-7 save (no timer) restores and re-derives a budget.
    const legacy = restoreErrand({ ...e, timeLeft: undefined, totalTime: undefined })!;
    expect(legacy.timeLeft).toBeUndefined();
    expect(tickErrand(legacy, 1)).toBeNull();
    expect(legacy.timeLeft).toBeGreaterThan(300);
  });
});

describe('Stage 7 A5 synthesized cues, conservative levels', () => {
  it('new cue peaks sit below existing one-shot levels; layers untouched', () => {
    expect(ONE_SHOT_PEAK.collision).toBe(0.5);
    expect(ONE_SHOT_PEAK.horn).toBe(0.22);
    expect(ONE_SHOT_PEAK.door).toBe(0.22);
    for (const kind of ['greet', 'errand-pickup', 'errand-done', 'errand-fail'] as const) {
      expect(ONE_SHOT_PEAK[kind]).toBeLessThan(ONE_SHOT_PEAK.horn);
      expect(ONE_SHOT_PEAK[kind]).toBeGreaterThan(0.05);
      expect(CUE_NOTES[kind]).toHaveLength(2);
      for (const [hz, dur] of CUE_NOTES[kind]!) {
        expect(hz).toBeGreaterThan(200);
        expect(hz).toBeLessThan(1200);
        expect(dur).toBeLessThan(0.25);
      }
    }
    // Ambient/layer gains are exactly as before (no blind change).
    expect(worldGains(SILENT_STATE)).toEqual({
      engine: 0, tyre: 0, rain: 0, wind: 0, rotor: 0,
    });
    expect(worldGains({ ...SILENT_STATE, rain: 1 }).rain).toBeCloseTo(0.11);
    expect(worldGains({ ...SILENT_STATE, wind: 1 }).wind).toBeCloseTo(0.07);
  });

  it('spatial falloff: full near, fading, silent far; pan bounded', () => {
    expect(spatialGain(0)).toBe(1);
    expect(spatialGain(2)).toBe(1);
    expect(spatialGain(10)).toBeLessThan(spatialGain(5));
    expect(spatialGain(40)).toBeLessThan(spatialGain(10));
    expect(spatialGain(120)).toBe(0);
    expect(spatialGain(Number.NaN)).toBe(0);
    expect(Math.abs(spatialPan(10, 0, 0))).toBeLessThanOrEqual(1);
    expect(spatialPan(0, 0, 0)).toBe(0);
  });

  it('no autoplay: cues are no-ops until start(), start needs a context', () => {
    const a = new WorldAudio({ createContext: () => null });
    expect(a.running).toBe(false);
    expect(() => a.oneShot('greet', 1)).not.toThrow();
    expect(() => a.oneShot('errand-done', 1)).not.toThrow();
    expect(a.start()).toBe(false);
    expect(a.running).toBe(false);
    const main = readFileSync('src/main.ts', 'utf8');
    // Sound resumes only on the first user gesture, never at load.
    expect(main).toContain("document.addEventListener('pointerdown', armSound)");
    expect(main).toContain("document.addEventListener('keydown', armSound)");
    expect(main).toContain('let soundOn = false');
    const city = readFileSync('src/scene/CityScene.ts', 'utf8');
    expect(city).toContain("oneShot('greet'");
    expect(city).toContain('onErrandCue');
  });
});
