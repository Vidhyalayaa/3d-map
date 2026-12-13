import { describe, expect, it } from 'vitest';
import {
  activityFor, aiTierForDistance, chooseDestination, classifyLifePlace,
  greetingWithMemory, identityFor, placeActivityFactor, sanitizeLifePlaces,
  schedulePhase, spawnAllowed, stopDwellSeconds, stopLineCapSpeed,
  vehicleReaction, PASSENGER_CAPACITY, SCHEDULE_TICK, SPAWN_KEEP_OUT_M,
  type LifePlace,
} from '../src/scene/cityLife';
import { Traffic } from '../src/scene/traffic';
import { followCapSpeed, desiredGapFor, MIN_FOLLOW_GAP } from '../src/scene/traffic';

const PLACES: LifePlace[] = [
  { name: 'Mahendranagar Bus Park', kind: 'bus', x: 0, z: 8 },
  { name: 'Siddhanath Campus', kind: 'school', x: -200, z: 10 },
  { name: 'Bazaar Shop Row', kind: 'shop', x: 150, z: -10 },
  { name: 'Campus Park', kind: 'park', x: 350, z: 11 },
  { name: 'Siddhanath Temple', kind: 'temple', x: -400, z: -11 },
];

function makeTraffic() {
  const pts: [number, number][] = [[-600, 0], [-300, 0], [0, 0], [300, 0], [600, 0]];
  const paths = [{
    road: { id: 'p5/a', cls: 'primary', width: 12, lanes: 2, oneway: false, bridge: false, tunnel: false },
    pts, heights: [0, 0, 0, 0, 0], dist: [0, 300, 600, 900, 1200], length: 1200,
  }] as never[];
  // paths, rails, attractors, caps, side, 16 MAH zone args, places.
  return new Traffic(
    paths as never, [], [], 600, 240, 'left',
    null, null, null, null, null, null, null, null,
    null, null, null, null, null, null, null, null,
    PLACES,
  );
}

describe('overhaul phase 5 — schedules & identity (§17)', () => {
  it('schedule phases follow the town day', () => {
    expect(schedulePhase(3)).toBe('night');
    expect(schedulePhase(7.5)).toBe('morning');
    expect(schedulePhase(12)).toBe('midday');
    expect(schedulePhase(15.5)).toBe('afternoon');
    expect(schedulePhase(18.5)).toBe('evening');
    expect(schedulePhase(22)).toBe('night');
    expect(SCHEDULE_TICK).toBe('phase-change');
  });

  it('students go to school in the morning, elders to park/temple, all home at night', () => {
    for (const id of ['studentBoy', 'schoolgirl'] as const) {
      const acts = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => activityFor(id, 8, s).activity);
      expect(acts.filter((a) => a === 'school').length).toBeGreaterThanOrEqual(5);
    }
    const elder = [1, 2, 3, 4, 5, 6].map((s) => activityFor('elderTopi', 7, s).activity);
    expect(elder.every((a) => a === 'temple' || a === 'park')).toBe(true);
    for (const id of ['worker', 'kurtaWoman', 'hoodieYouth', 'elderShawl'] as const) {
      expect(activityFor(id, 23, 3).activity).toBe('home');
    }
    expect(activityFor('shopkeeper', 11, 2).activity).toBe('work');
    expect(activityFor('vendor', 11, 2).activity).toBe('vendor');
    expect(activityFor('police', 11, 2).activity).toBe('patrol');
    const evening = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => activityFor('hoodieYouth', 18.5, s).activity);
    expect(evening.some((a) => a === 'socialize' || a === 'park')).toBe(true);
  });

  it('identities are fictional, stable and occupation-bearing', () => {
    const a = identityFor(7, 'studentBoy');
    expect(a).toEqual(identityFor(7, 'studentBoy'));
    expect(a.occupation).toBe('student');
    expect(a.homeKind).toBe('residential');
    expect(a.sociability).toBeGreaterThanOrEqual(0);
    expect(a.sociability).toBeLessThanOrEqual(1);
    expect(identityFor(3, 'police').occupation).toContain('police');
  });
});

describe('overhaul phase 5 — real-place destinations (§17)', () => {
  it('classifies data POIs and drops unnamed places', () => {
    expect(classifyLifePlace('bus_stop')).toBe('bus');
    expect(classifyLifePlace('school')).toBe('school');
    expect(classifyLifePlace('hospital')).toBe('hospital');
    expect(classifyLifePlace('place_of_worship')).toBe('temple');
    expect(classifyLifePlace('park')).toBe('park');
    expect(classifyLifePlace('shop')).toBe('shop');
    const clean = sanitizeLifePlaces([
      ...PLACES,
      { name: '', kind: 'shop', x: 1, z: 1 },
      { name: 'Mahendranagar Bus Park', kind: 'bus', x: 2, z: 9 },
      { name: 'Nowhere', kind: 'other', x: NaN, z: 0 },
    ]);
    expect(clean).toHaveLength(PLACES.length);
  });

  it('destination choice only ever returns a real place from the data', () => {
    const dest = chooseDestination(PLACES, { x: -180, z: 0 }, ['school'], 5);
    expect(dest?.name).toBe('Siddhanath Campus');
    expect(chooseDestination(PLACES, { x: 0, z: 0 }, ['hospital'], 5)).toBeNull();
    expect(chooseDestination(PLACES, { x: 0, z: 0 }, [], 5)).toBeNull();
    expect(chooseDestination([], { x: 0, z: 0 }, ['shop'], 5)).toBeNull();
    expect(chooseDestination(PLACES, { x: 5000, z: 0 }, ['shop'], 5, 900)).toBeNull();
  });

  it('place ambience peaks at the right hours (school gate, evening park)', () => {
    expect(placeActivityFactor('school', 8)).toBeGreaterThan(placeActivityFactor('school', 12));
    expect(placeActivityFactor('park', 17.5)).toBeGreaterThan(placeActivityFactor('park', 13));
    expect(placeActivityFactor('bus', 7.6)).toBeGreaterThan(placeActivityFactor('bus', 3));
    expect(placeActivityFactor('shop', 18)).toBeGreaterThan(placeActivityFactor('shop', 4));
    for (const k of ['school', 'shop', 'park', 'temple', 'bus'] as const) {
      expect(placeActivityFactor(k, 12)).toBeLessThanOrEqual(1);
    }
  });
});

describe('overhaul phase 5 — interaction depth (§2)', () => {
  it('greeting memory warms with repeat meetings and names the destination', () => {
    const base = 'Namaste!';
    expect(greetingWithMemory(base, { count: 0, lastAt: -1e9 }, 100)).toBe(base);
    expect(greetingWithMemory(base, { count: 1, lastAt: 90 }, 100)).toContain('just met');
    expect(greetingWithMemory(base, { count: 1, lastAt: 0 }, 5000)).toContain('again');
    expect(greetingWithMemory(base, { count: 4, lastAt: 0 }, 5000)).toContain('familiar face');
    const headed = greetingWithMemory(base, { count: 0, lastAt: -1e9 }, 100, 'Siddhanath Campus', 'school');
    expect(headed).toContain('Siddhanath Campus');
  });

  it('pedestrians look/step back for horns and fast vehicles, ignore slow ones', () => {
    expect(vehicleReaction(4, 0, true)).toBe('stepBack');
    expect(vehicleReaction(10, 0, true)).toBe('look');
    expect(vehicleReaction(5, 9)).toBe('stepBack');
    expect(vehicleReaction(9, 5)).toBe('look');
    expect(vehicleReaction(9, 2)).toBe('none');
    expect(vehicleReaction(30, 12, true)).toBe('none');
  });

  it('AI tiers cheapen with distance (smoothness preserved)', () => {
    expect(aiTierForDistance(10)).toBe(1);
    expect(aiTierForDistance(150)).toBe(2);
    expect(aiTierForDistance(500)).toBe(4);
  });
});

describe('overhaul phase 5 — traffic rules (§18)', () => {
  it('stop-line profile rolls to a smooth halt without overshoot speed', () => {
    expect(stopLineCapSpeed(0)).toBe(0);
    expect(stopLineCapSpeed(0.1)).toBe(0);
    expect(stopLineCapSpeed(2)).toBeLessThan(1.2);
    expect(stopLineCapSpeed(10)).toBeGreaterThan(stopLineCapSpeed(2));
    expect(stopLineCapSpeed(100)).toBeLessThanOrEqual(6);
  });

  it('dwell scales with boarding and capacity is pinned', () => {
    expect(stopDwellSeconds('bus', 0, 0)).toBe(4);
    expect(stopDwellSeconds('bus', 4, 2)).toBeGreaterThan(4);
    expect(stopDwellSeconds('tempu', 20, 20)).toBeLessThanOrEqual(6);
    expect(PASSENGER_CAPACITY.bus).toBeGreaterThan(PASSENGER_CAPACITY.tempu);
  });

  it('no spawning in front of the player', () => {
    expect(spawnAllowed(SPAWN_KEEP_OUT_M - 1)).toBe(false);
    expect(spawnAllowed(SPAWN_KEEP_OUT_M + 1)).toBe(true);
    expect(spawnAllowed(Infinity)).toBe(true);
  });

  it('existing spacing/yield contracts still hold', () => {
    expect(MIN_FOLLOW_GAP).toBeGreaterThan(0);
    expect(desiredGapFor(10)).toBeGreaterThan(desiredGapFor(2));
    expect(followCapSpeed(0, 0.5, desiredGapFor(8))).toBeLessThan(1);
    expect(followCapSpeed(8, 60, desiredGapFor(8))).toBe(Infinity);
  });
});

describe('overhaul phase 5 — living city integration (§17/§18)', () => {
  it('walkers get identities, schedule activities and real destinations only', () => {
    const t = makeTraffic();
    t.setHour(8);
    const life = t.debugLife();
    expect(life.phase).toBe('morning');
    expect(life.places).toBe(PLACES.length);
    expect(life.stops).toBeGreaterThanOrEqual(1);
    expect(life.walkers.length).toBeGreaterThan(20);
    const names = new Set(PLACES.map((p) => p.name));
    for (const w of life.walkers) {
      expect(w.identity.id).toMatch(/^npc-\d+$/);
      expect(w.identity.occupation.length).toBeGreaterThan(2);
      if (w.destination) expect(names.has(w.destination)).toBe(true);
    }
    const acts = new Set(life.walkers.map((w) => w.activity));
    expect(acts.has('school') || acts.has('work')).toBe(true);
    t.setHour(23);
    const night = t.debugLife();
    expect(night.phase).toBe('night');
    expect(night.walkers.every((w) => w.activity === 'home' || w.aboard >= 0)).toBe(true);
  });

  it('buses/tempus stop, dwell, board waiting walkers and carry them', () => {
    const t = makeTraffic();
    t.setHour(8);
    let sawApproach = false, sawDwell = false, sawAboard = false, maxPassengers = 0;
    let sawInside = false, sawDwellWalker = false;
    for (let i = 0; i < 3600; i++) {
      t.update(0.1);
      const life = t.debugLife();
      for (const v of life.vehicles) {
        if (v.stopState === 1) sawApproach = true;
        if (v.stopState === 2) sawDwell = true;
        maxPassengers = Math.max(maxPassengers, v.passengers);
        expect(v.passengers).toBeLessThanOrEqual(
          v.kind === 'bus' ? PASSENGER_CAPACITY.bus : PASSENGER_CAPACITY.tempu,
        );
      }
      for (const w of life.walkers) {
        if (w.aboard >= 0) sawAboard = true;
        if (w.inside > 0) sawInside = true;
        if (w.dwell > 0) sawDwellWalker = true;
      }
    }
    expect(sawApproach).toBe(true);
    expect(sawDwell).toBe(true);
    expect(sawAboard).toBe(true);
    expect(maxPassengers).toBeGreaterThanOrEqual(1);
    expect(sawInside).toBe(true);
    expect(sawDwellWalker).toBe(true);
    // Population is pinned: nobody is created or lost by boarding.
    expect(t.debugLife().walkers.length).toBeGreaterThan(20);
  });

  it('greeting a walker twice is remembered; horn makes nearby walkers react', () => {
    const t = makeTraffic();
    t.setHour(10);
    for (let i = 0; i < 60; i++) t.update(0.1);
    const w = t.debugLife().walkers.find(
      (x) => Number.isFinite(x.x) && x.aboard < 0 && x.inside <= 0,
    );
    expect(w).toBeTruthy();
    const first = t.interactWalker({ x: w!.x, z: w!.z }, []);
    const second = t.interactWalker({ x: w!.x, z: w!.z }, []);
    expect(first).toBeTruthy();
    expect(second).toContain('again');
    expect(t.honk(w!.x, w!.z)).toBeGreaterThanOrEqual(1);
    expect(t.honk(w!.x + 5000, w!.z)).toBe(0);
  });

  it('density caps unchanged: population bounded by constructor caps', () => {
    const t = makeTraffic();
    const life = t.debugLife();
    expect(life.walkers.length).toBeLessThanOrEqual(240);
    expect(life.vehicles.length).toBeLessThanOrEqual(600);
    expect(life.vehicles.some((v) => v.kind === 'bus')).toBe(true);
    expect(life.vehicles.some((v) => v.kind === 'tempu')).toBe(true);
  });
});
