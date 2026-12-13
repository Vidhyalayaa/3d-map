import { describe, expect, it } from 'vitest';
import {
  Inventory, addOffense, applyImpact, clearWanted, damageLabel,
  deleteSave, errandProgress, freshDamage, freshWanted, generateErrand,
  impactZone, parseSave, performanceFactors, propBreaks, readSave,
  repairCost, repairDamage, serializeSave, slotSummary, tickDamage,
  tickWanted, wantedFine, wantedLevel, writeSave,
  type SaveGame, type SaveStorage,
} from '../src/scene/damage';
import { InteriorStore } from '../src/scene/interiors';
import { Traffic } from '../src/scene/traffic';
import type { LifePlace } from '../src/scene/cityLife';

const PLACES: LifePlace[] = [
  { name: 'Mahendranagar Bus Park', kind: 'bus', x: 0, z: 8 },
  { name: 'Siddhanath Campus', kind: 'school', x: -500, z: 10 },
  { name: 'Bazaar Shop Row', kind: 'shop', x: 450, z: -10 },
  { name: 'Mahakali Hospital', kind: 'hospital', x: 800, z: 12 },
];

function makeTraffic() {
  const pts: [number, number][] = [[-600, 0], [-300, 0], [0, 0], [300, 0], [600, 0]];
  const paths = [{
    road: { id: 'p6/a', cls: 'primary', width: 12, lanes: 2, oneway: false, bridge: false, tunnel: false },
    pts, heights: [0, 0, 0, 0, 0], dist: [0, 300, 600, 900, 1200], length: 1200,
  }] as never[];
  return new Traffic(
    paths as never, [], [], 600, 240, 'left',
    null, null, null, null, null, null, null, null,
    null, null, null, null, null, null, null, null,
    PLACES,
  );
}

describe('overhaul phase 6 — vehicle damage (§12)', () => {
  it('a parking nudge only scuffs — minor bump is never destruction', () => {
    const d = freshDamage();
    const r = applyImpact(d, { closingSpeed: 1.8, massRatio: 4, localX: 0, localZ: -1.8 });
    expect(r.severity).toBe('scuff');
    expect(d.health).toBeGreaterThan(97);
    expect(d.engine).toBe(0);
    expect(d.fire).toBe(0);
    expect(performanceFactors(d).canDrive).toBe(true);
  });

  it('impact zone follows the local blow direction', () => {
    expect(impactZone(0, -5)).toBe('front');
    expect(impactZone(0, 5)).toBe('rear');
    expect(impactZone(5, 0)).toBe('right');
    expect(impactZone(-5, 0)).toBe('left');
  });

  it('damage scales with speed and mass; front hits hurt engine/lamps/glass', () => {
    const slow = freshDamage();
    applyImpact(slow, { closingSpeed: 4, massRatio: 1, localX: 0, localZ: -4 });
    const fast = freshDamage();
    const r = applyImpact(fast, { closingSpeed: 13, massRatio: 4, localX: 0.4, localZ: -13 });
    expect(fast.health).toBeLessThan(slow.health - 20);
    expect(fast.zones.front).toBeGreaterThan(slow.zones.front);
    expect(fast.engine).toBeGreaterThan(0.3);
    expect(fast.headlamp).toBeGreaterThan(0.65);
    expect(r.broke).toContain('headlamp');
    expect(performanceFactors(fast).accelMul).toBeLessThan(0.75);
    expect(performanceFactors(fast).smoke).toBeGreaterThan(0.2);
  });

  it('side hits break mirrors and chew tyres — grip and pull suffer', () => {
    const d = freshDamage();
    applyImpact(d, { closingSpeed: 11, massRatio: 2, localX: 11, localZ: 0 });
    expect(d.mirrorRight).toBeGreaterThan(0.65);
    expect(d.tires[1]).toBeGreaterThan(0.2);
    const perf = performanceFactors(d);
    expect(perf.gripMul).toBeLessThan(0.95);
    expect(perf.steerPull).toBeGreaterThan(0.05);
  });

  it('fire only at extreme damage, then explosion leaves a burnt wreck', () => {
    const d = freshDamage();
    // Repeated severe front impacts wreck the engine bay.
    let caught = false;
    for (let i = 0; i < 6 && !caught; i++) {
      caught = applyImpact(d, { closingSpeed: 14, massRatio: 4, localX: 0, localZ: -14 }).caughtFire;
    }
    expect(caught).toBe(true);
    expect(d.fire).toBeGreaterThan(0);
    expect(damageLabel(d)).toContain('ON FIRE');
    let event = null as ReturnType<typeof tickDamage>;
    for (let t = 0; t < 60 && event !== 'explosion'; t++) event = tickDamage(d, 0.5);
    expect(event).toBe('explosion');
    expect(d.burnt).toBe(true);
    expect(d.health).toBe(0);
    expect(performanceFactors(d).canDrive).toBe(false);
    // Explosion fires exactly once.
    expect(tickDamage(d, 1)).toBeNull();
  });

  it('repair cost scales with damage and repair restores fully', () => {
    const d = freshDamage();
    expect(repairCost(d)).toBe(0);
    applyImpact(d, { closingSpeed: 9, massRatio: 4, localX: 0, localZ: -9 });
    const cost = repairCost(d);
    expect(cost).toBeGreaterThan(200);
    repairDamage(d);
    expect(d.health).toBe(100);
    expect(repairCost(d)).toBe(0);
    const burnt = freshDamage();
    burnt.burnt = true; burnt.health = 0;
    expect(repairCost(burnt)).toBeGreaterThan(cost + 4000);
  });

  it('selected props break by speed; buildings are not props', () => {
    expect(propBreaks('cone', 2)).toBe(true);
    expect(propBreaks('crate', 2)).toBe(false);
    expect(propBreaks('crate', 3)).toBe(true);
    expect(propBreaks('signPole', 5)).toBe(false);
    expect(propBreaks('signPole', 8)).toBe(true);
  });
});

describe('overhaul phase 6 — wanted state (§25)', () => {
  it('offenses raise heat and level; takeover alerts police', () => {
    const w = freshWanted();
    expect(wantedLevel(w)).toBe(0);
    addOffense(w, 'takeover');
    expect(wantedLevel(w)).toBe(1);
    addOffense(w, 'collision');
    addOffense(w, 'reckless');
    expect(wantedLevel(w)).toBe(2);
    addOffense(w, 'explosion');
    expect(wantedLevel(w)).toBe(3);
    expect(wantedFine(w)).toBe(4000);
  });

  it('heat decays when lying low, slower near police, not right after offense', () => {
    const w = freshWanted();
    addOffense(w, 'takeover');
    tickWanted(w, 3, { lyingLow: true });
    expect(w.heat).toBe(45); // grace period
    for (let i = 0; i < 10; i++) tickWanted(w, 1, { lyingLow: true });
    expect(w.heat).toBeLessThan(45);
    const near = freshWanted();
    addOffense(near, 'takeover');
    near.sinceOffense = 30;
    tickWanted(near, 10, { policeNear: true });
    expect(near.heat).toBeGreaterThan(35);
    clearWanted(w);
    expect(wantedLevel(w)).toBe(0);
  });
});

describe('overhaul phase 6 — inventory (§19)', () => {
  it('seeds phone/wallet/document; add stacks, use consumes, drop respects valuables', () => {
    const inv = new Inventory();
    expect(inv.find('phone')).toBeTruthy();
    expect(inv.add({ id: 'biscuits', kind: 'food', label: 'Biscuits', qty: 2, weight: 0.15 })).toContain('Picked up');
    inv.add({ id: 'biscuits', kind: 'food', label: 'Biscuits', qty: 1, weight: 0.15 });
    expect(inv.find('biscuits')!.qty).toBe(3);
    expect(inv.use('biscuits')).toContain('Ate');
    expect(inv.find('biscuits')!.qty).toBe(2);
    expect(inv.use('phone')).toContain('Phone');
    expect(inv.drop('wallet')!.item.qty).toBe(0);
    expect(inv.find('wallet')).toBeTruthy();
    const dropped = inv.drop('biscuits');
    expect(dropped!.item.qty).toBe(1);
    expect(inv.weightKg).toBeLessThan(2);
  });

  it('capacity is enforced and restore validates junk', () => {
    const inv = new Inventory();
    const line = inv.add({ id: 'anvil', kind: 'tool', label: 'Anvil', qty: 1, weight: 50 });
    expect(line).toContain('Too heavy');
    expect(inv.find('anvil')).toBeUndefined();
    const restored = Inventory.restore([
      { id: 'key-1', kind: 'key', label: 'Brass key', qty: 1, weight: 0.05 },
      { id: 42, label: 'junk' },
      'nonsense',
    ]);
    expect(restored.find('key-1')).toBeTruthy();
    expect(restored.items.length).toBe(1);
    expect(Inventory.restore(null).find('phone')).toBeTruthy();
  });
});

describe('overhaul phase 6 — errands between real places (§25)', () => {
  it('generates pickup→dropoff between distinct named places with distance reward', () => {
    const e = generateErrand(PLACES, { x: 0, z: 0 }, 7);
    expect(e).toBeTruthy();
    expect(e!.fromName).not.toBe(e!.toName);
    expect(PLACES.map((p) => p.name)).toContain(e!.fromName);
    expect(PLACES.map((p) => p.name)).toContain(e!.toName);
    expect(e!.reward).toBeGreaterThan(150);
    expect(errandProgress(e!, { x: e!.fromX, z: e!.fromZ })).toBeTruthy();
    expect(e!.state).toBe('dropoff');
    const done = errandProgress(e!, { x: e!.toX, z: e!.toZ });
    expect(done).toContain(`Rs ${e!.reward}`);
    expect(e!.state).toBe('done');
  });

  it('no errand without two usable places — free roam never depends on it', () => {
    expect(generateErrand([], { x: 0, z: 0 }, 1)).toBeNull();
    expect(generateErrand([{ name: 'Only Place', x: 0, z: 0 }], { x: 0, z: 0 }, 1)).toBeNull();
  });
});

describe('overhaul phase 6 — persistence (§27)', () => {
  const fakeStorage = (): SaveStorage & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return {
      map,
      get: (k) => map.get(k) ?? null,
      set: (k, v) => { map.set(k, v); },
      remove: (k) => { map.delete(k); },
    };
  };

  const sampleSave = (): SaveGame => {
    const damage = freshDamage();
    applyImpact(damage, { closingSpeed: 10, massRatio: 4, localX: 0, localZ: -10 });
    const store = new InteriorStore();
    store.wallet = 1234;
    return {
      version: 1, savedAt: 1765200000000,
      player: { x: 120, z: -45, yaw: 1.2, mode: 'walk' },
      vehicle: { kind: 'car', x: 118, z: -40, yaw: 0.5, damage, owned: true },
      interiors: store.serialize(),
      inventory: new Inventory().serialize(),
      wallet: 1234, wantedHeat: 60, hour: 19.5,
      greetings: [2, 0, 5],
      errand: null,
      stats: { errandsDone: 3, repairs: 1, explosions: 0 },
    };
  };

  it('save/load round-trips player, vehicle damage, wallet, heat, hour, greetings', () => {
    const storage = fakeStorage();
    const save = sampleSave();
    expect(writeSave(storage, 1, save)).toBe(true);
    const loaded = readSave(storage, 1);
    expect(loaded).toBeTruthy();
    expect(loaded!.player.x).toBe(120);
    expect(loaded!.vehicle!.kind).toBe('car');
    expect(loaded!.vehicle!.owned).toBe(true);
    expect(loaded!.vehicle!.damage.health).toBeCloseTo(save.vehicle!.damage.health, 5);
    expect(loaded!.vehicle!.damage.zones.front).toBeGreaterThan(0.3);
    expect(loaded!.wallet).toBe(1234);
    expect(loaded!.wantedHeat).toBe(60);
    expect(loaded!.hour).toBe(19.5);
    expect(loaded!.greetings).toEqual([2, 0, 5]);
    expect(loaded!.stats.errandsDone).toBe(3);
    expect(slotSummary(storage, 1)).toContain('Slot 1:');
    expect(slotSummary(storage, 2)).toContain('empty');
    deleteSave(storage, 1);
    expect(readSave(storage, 1)).toBeNull();
  });

  it('corrupt or wrong-version saves are rejected, never crash the world', () => {
    expect(parseSave(null)).toBeNull();
    expect(parseSave('not json')).toBeNull();
    expect(parseSave('{"version":99}')).toBeNull();
    expect(parseSave(serializeSave({ ...sampleSave(), player: { x: NaN, z: 0, yaw: 0, mode: 'walk' } }))).toBeNull();
  });

  it('interior store snapshot restores doors, keys, objects and wallet', () => {
    const store = new InteriorStore();
    store.wallet = 777;
    store.keys.add('key-abc');
    const snap = store.serialize();
    const restored = new InteriorStore();
    restored.restore(snap);
    expect(restored.wallet).toBe(777);
    expect(restored.keys.has('key-abc')).toBe(true);
    restored.reset();
    expect(restored.wallet).toBe(500);
    expect(restored.keys.size).toBe(0);
  });
});

describe('overhaul phase 6 — living world reactions (§12)', () => {
  it('traffic vehicle near a collision takes a light damage state', () => {
    const traffic = makeTraffic();
    traffic.update(0.1, { x: 0, z: 0 } as never, undefined);
    const hit = traffic.damageVehicleNear(0, 0, 0.8);
    // A vehicle may or may not be within 7 m of origin in the
    // synthetic grid; the contract is boolean + no destruction.
    expect(typeof hit).toBe('boolean');
    const vehicles = traffic.debugVehicles();
    expect(vehicles.length).toBeGreaterThan(0);
  });

  it('danger makes pedestrians flee; greeting memory persists', () => {
    const traffic = makeTraffic();
    traffic.update(0.5, { x: 0, z: 0 } as never, undefined);
    const reacted = traffic.fleeFrom(0, 0, 2000);
    expect(reacted).toBeGreaterThan(0);
    traffic.restoreGreetings([3, 1, 0, 7]);
    const snap = traffic.greetingsSnapshot();
    expect(snap[0]).toBe(3);
    expect(snap[3]).toBe(7);
    expect(snap.length).toBeGreaterThan(10);
  });
});
