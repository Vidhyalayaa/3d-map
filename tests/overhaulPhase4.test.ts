import { describe, expect, it } from 'vitest';
import type { Building } from '../src/data/types';
import {
  InteriorStore, classifyInterior, createDoorAssembly, createInteriorGroup,
  deriveEnterable, doorPrompt, interiorCollides, interiorGroundY, layoutInterior,
  toLocal, toWorld, FLOOR_H, type EnterableBuilding,
} from '../src/scene/interiors';
import type { XZ } from '../src/scene/geometry';

function building(over: Partial<Building> = {}): Building {
  return {
    id: 'way/123', polygon: [], height: 6.6, minHeight: 0, kind: 'house',
    roof: 'flat', archetype: 'villa', heightSource: 'osm', footprintSource: 'osm',
    ...over,
  };
}
const rect = (w: number, d: number, cx = 0, cz = 0): XZ[] => [
  [cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx + w / 2, cz + d / 2], [cx - w / 2, cz + d / 2],
];
const southRoad = (_x: number, z: number) => Math.abs(z - 30); // road to the south (+z)

function enterable(over: Partial<Building> = {}, w = 11, d = 9): EnterableBuilding {
  const eb = deriveEnterable(building(over), rect(w, d), southRoad);
  expect(eb).not.toBeNull();
  return eb!;
}

describe('overhaul phase 4 — classification & derivation (§8)', () => {
  it('maps data kinds/archetypes to interior kinds, excludes temples/industrial', () => {
    expect(classifyInterior(building({ archetype: 'shophouse' }))).toBe('shop');
    expect(classifyInterior(building({ kind: 'retail' }))).toBe('shop');
    expect(classifyInterior(building({ kind: 'school' }))).toBe('school');
    expect(classifyInterior(building({ kind: 'hospital' }))).toBe('hospital');
    expect(classifyInterior(building({ tags: { amenity: 'restaurant' } }))).toBe('restaurant');
    expect(classifyInterior(building({ archetype: 'civic' }))).toBe('office');
    expect(classifyInterior(building({ archetype: 'villa' }))).toBe('house');
    expect(classifyInterior(building({ kind: 'temple', archetype: 'temple' }))).toBeNull();
    expect(classifyInterior(building({ archetype: 'industrial' }))).toBeNull();
  });

  it('derives footprint-consistent size, floors and a street-facing door', () => {
    const eb = enterable();
    expect(eb.width).toBeCloseTo(11, 0);
    expect(eb.depth).toBeCloseTo(9, 0);
    expect(eb.floors).toBe(2); // 6.6 m / 3.3 m levels
    expect(eb.door.outZ).toBeGreaterThan(0.9); // front faces the road side
    const l = toLocal(eb, eb.door.x, eb.door.z);
    expect(l.z).toBeCloseTo(eb.depth / 2, 1);
    expect(Math.abs(l.x)).toBeLessThan(eb.width / 2);
    const w = toWorld(eb, l.x, l.z);
    expect(w.x).toBeCloseTo(eb.door.x, 5);
    expect(w.z).toBeCloseTo(eb.door.z, 5);
  });

  it('rejects tiny, part, raised and non-rectangular footprints', () => {
    expect(deriveEnterable(building(), rect(3, 3), southRoad)).toBeNull();
    expect(deriveEnterable(building({ isPart: true }), rect(11, 9), southRoad)).toBeNull();
    expect(deriveEnterable(building({ minHeight: 3 }), rect(11, 9), southRoad)).toBeNull();
    const lShape: XZ[] = [[0, 0], [12, 0], [12, 4], [4, 4], [4, 12], [0, 12]];
    expect(deriveEnterable(building(), lShape, southRoad)).toBeNull();
  });
});

describe('overhaul phase 4 — layouts from footprints (§8/§10/§11)', () => {
  it('house: sitting/kitchen/bedroom, Nepali furniture, family occupants', () => {
    const eb = enterable();
    const layout = layoutInterior(eb);
    const roomNames = layout.rooms.map((r) => r.name);
    expect(roomNames).toContain('sitting room');
    expect(roomNames).toContain('kitchen');
    expect(roomNames).toContain('bedroom');
    const types = layout.items.map((i) => i.type);
    for (const t of ['sofa', 'tv', 'bed', 'fridge', 'waterJar', 'tap', 'cupboard', 'plant', 'fan']) {
      expect(types).toContain(t);
    }
    expect(layout.occupants.length).toBeGreaterThanOrEqual(3);
    expect(layout.occupants.some((o) => o.activity === 'sitTv')).toBe(true);
    expect(layout.occupants.some((o) => o.activity === 'cook')).toBe(true);
    // Everything inside the footprint, entry corridor clear.
    for (const it of layout.items) {
      expect(Math.abs(it.x)).toBeLessThanOrEqual(eb.width / 2);
      expect(Math.abs(it.z)).toBeLessThanOrEqual(eb.depth / 2);
      if (it.solid && it.floor === 0 && it.z > eb.depth / 2 - 1.9) {
        expect(Math.abs(it.x - eb.doorX)).toBeGreaterThan(0.7);
      }
    }
    // Upper floor exists because the building is two storeys.
    expect(layout.items.some((i) => i.floor === 1)).toBe(true);
  });

  it('shop: counter, shelves, shopkeeper behind counter, browsing customer', () => {
    const eb = enterable({ archetype: 'shophouse', height: 3.3 });
    const layout = layoutInterior(eb);
    expect(layout.items.some((i) => i.type === 'counter' && i.interact === 'buy')).toBe(true);
    expect(layout.items.filter((i) => i.type === 'shelf').length).toBeGreaterThanOrEqual(2);
    const keeper = layout.occupants.find((o) => o.role === 'shopkeeper');
    expect(keeper?.activity).toBe('counter');
    expect(layout.occupants.some((o) => o.activity === 'browse')).toBe(true);
  });

  it('school/hospital/office/restaurant archetypes get their rooms', () => {
    expect(layoutInterior(enterable({ kind: 'school' })).rooms[0].name).toBe('classroom');
    expect(layoutInterior(enterable({ kind: 'hospital' })).items.some((i) => i.type === 'hospitalBed')).toBe(true);
    expect(layoutInterior(enterable({ archetype: 'office' })).items.some((i) => i.type === 'desk')).toBe(true);
    expect(layoutInterior(enterable({ tags: { amenity: 'restaurant' } })).rooms.map((r) => r.name)).toContain('dining room');
  });

  it('layouts vary by building hash (never generic-identical)', () => {
    const a = layoutInterior(enterable({ id: 'way/1' }));
    const b = layoutInterior(enterable({ id: 'way/987654' }));
    const sig = (l: typeof a) => JSON.stringify([l.palette, l.mirror, l.items.map((i) => [i.type, +i.x.toFixed(2), +i.z.toFixed(2)])]);
    expect(sig(a)).not.toBe(sig(b));
    // Deterministic for the same building.
    expect(sig(layoutInterior(enterable({ id: 'way/1' })))).toBe(sig(a));
  });

  it('no invented business names or sign text in labels/lines', () => {
    for (const over of [{}, { archetype: 'shophouse' as const }, { kind: 'hospital' }]) {
      const layout = layoutInterior(enterable(over));
      for (const o of layout.occupants) expect(o.line).not.toMatch(/Rs|shop name|brand/i);
      for (const it of layout.items) expect(it.label ?? '').not.toMatch(/[A-Z][a-z]+ (Store|Shop|Hotel|Mart)/);
    }
  });
});

describe('overhaul phase 4 — doors, locks, keys, persistence (§9)', () => {
  it('door opens/closes and the state persists in the store', () => {
    const store = new InteriorStore();
    const eb = enterable({ id: 'way/open1' });
    eb.locked = false;
    expect(store.doorState(eb)).toBe('closed');
    expect(store.useDoor(eb)).toMatch(/opened/);
    expect(store.doorState(eb)).toBe('open');
    // Leaving and returning: same store, door still open.
    expect(store.doorState(eb)).toBe('open');
    expect(store.useDoor(eb)).toMatch(/closed/);
    expect(doorPrompt(eb, store, false)).toMatch(/open/);
  });

  it('locked door needs the discoverable key; key unlocks and relocks', () => {
    const store = new InteriorStore();
    const eb = enterable({ id: 'way/locked1' });
    eb.locked = true;
    expect(store.doorState(eb)).toBe('locked');
    expect(store.useDoor(eb)).toMatch(/Locked/);
    expect(store.doorState(eb)).toBe('locked');
    const spot = store.keySpot(eb);
    const l = toLocal(eb, spot.x, spot.z);
    expect(l.z).toBeGreaterThan(eb.depth / 2); // outside, by the planter
    expect(store.pickupKey(eb)).toMatch(/brass key/);
    expect(store.hasKey(eb)).toBe(true);
    expect(store.useDoor(eb)).toMatch(/unlocked/);
    expect(store.doorState(eb)).toBe('open');
    expect(store.lockDoor(eb)).toMatch(/locked/);
    expect(store.doorState(eb)).toBe('locked');
  });

  it('object toggles and buying persist; wallet decreases', () => {
    const store = new InteriorStore();
    const eb = enterable({ archetype: 'shophouse', height: 3.3 });
    const layout = layoutInterior(eb);
    const fridge = layout.items.find((i) => i.interact === 'fridge')!;
    expect(store.objectOn(eb, fridge.id)).toBe(false);
    expect(store.toggleObject(eb, fridge)).toMatch(/opened/);
    expect(store.objectOn(eb, fridge.id)).toBe(true);
    const before = store.wallet;
    expect(store.buy(eb)).toMatch(/Bought/);
    expect(store.wallet).toBeLessThan(before);
  });
});

describe('overhaul phase 4 — collision & stairs (§8/§11/§22)', () => {
  it('walls block, the open door gap lets the player through', () => {
    const eb = enterable();
    const layout = layoutInterior(eb);
    const hz = eb.depth / 2;
    // At the front wall away from the door: blocked either way.
    expect(interiorCollides(eb, layout, -eb.width / 2 + 1, hz - 0.2, 0.32, true, 0)).toBe(true);
    // In the doorway: blocked closed, clear open.
    expect(interiorCollides(eb, layout, eb.doorX, hz - 0.1, 0.32, false, 0)).toBe(true);
    expect(interiorCollides(eb, layout, eb.doorX, hz - 0.1, 0.32, true, 0)).toBe(false);
    // Centre of the sitting room is walkable; furniture is solid.
    const sofa = layout.items.find((i) => i.type === 'sofa')!;
    expect(interiorCollides(eb, layout, sofa.x, sofa.z, 0.32, true, 0)).toBe(true);
  });

  it('stairs raise the ground to the upper floor', () => {
    const eb = enterable();
    expect(eb.floors).toBe(2);
    const top = interiorGroundY(eb, -eb.width / 2 + 0.85, -eb.depth / 2 + 1.0, FLOOR_H * 0.9);
    expect(top).toBeGreaterThan(FLOOR_H * 0.7);
    expect(interiorGroundY(eb, 0, 0, FLOOR_H)).toBe(FLOOR_H);
    expect(interiorGroundY(eb, 0, 0, 0)).toBe(0);
  });
});

describe('overhaul phase 4 — geometry builders', () => {
  it('door assembly and full interior build with dynamic parts', () => {
    const store = new InteriorStore();
    const eb = enterable({ archetype: 'shophouse', height: 3.3 });
    const door = createDoorAssembly(eb, store);
    expect(door.group.getObjectByName('building-door')).toBeTruthy();
    expect(door.group.getObjectByName('door-reveal')).toBeTruthy();
    door.update(0.1, 1, null, false);
    door.dispose();

    const view = createInteriorGroup(eb, store);
    expect(view.group.getObjectByName('interior-static')).toBeTruthy();
    expect(view.group.getObjectByName('interior-light')).toBeTruthy();
    expect(view.layout.occupants.length).toBeGreaterThan(0);
    let occupants = 0;
    view.group.traverse((o) => { if (o.name.startsWith('occupant-')) occupants++; });
    expect(occupants).toBeGreaterThan(0);
    view.update(0.1, 2, { x: 0, z: 0 }, true);
    view.dispose();
  });

  it('locked building shows a key mesh until picked up', () => {
    const store = new InteriorStore();
    const eb = enterable({ id: 'way/locked2' });
    eb.locked = true;
    const view = createDoorAssembly(eb, store);
    expect(view.group.getObjectByName('door-key')).toBeTruthy();
    store.pickupKey(eb);
    view.update(0.1, 1, null, false);
    expect(view.group.getObjectByName('door-key')?.visible).toBe(false);
    view.dispose();
  });
});
