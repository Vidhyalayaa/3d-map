import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CityData } from '../src/data/types';
import { Inventory, parseSave, serializeSave, type InventoryItem } from '../src/scene/damage';
import {
  GOODS, LootState, SearchSession, WALLET_CAP, canThrow, carryBlocks,
  carryPaceFactor, choosePrompt, containerContents, containerForInteriorType,
  earn, goodsFor, isGiveable, isPermitted, isSellable, priceListLine,
  sanitizeItems, searchPrompt, sellValue, spend, throwVelocity,
  transferItem, trunkCapFor, venueHoursLine, venueOpen,
} from '../src/scene/lootEconomy';
import { Explore } from '../src/scene/explore';

const item = (id: string, kind: InventoryItem['kind'], weight: number, qty = 1): InventoryItem =>
  ({ id, kind, label: id, qty, weight });

describe('money + prices (Round 79)', () => {
  it('earn caps at the wallet cap, spend refuses insufficient funds', () => {
    expect(earn(WALLET_CAP - 10, 500)).toEqual({ wallet: WALLET_CAP, added: 10 });
    expect(earn(Number.NaN, 100).wallet).toBe(100);
    expect(earn(100, -50).added).toBe(0);
    const poor = spend(50, 95);
    expect(poor.ok).toBe(false);
    expect(poor.wallet).toBe(50);
    expect(poor.line).toMatch(/Not enough money/);
    expect(spend(500, 95)).toMatchObject({ ok: true, wallet: 405 });
  });

  it('sell value is always below buy price — no buy/sell loop', () => {
    for (const good of GOODS) {
      expect(sellValue(good)).toBeGreaterThan(0);
      expect(sellValue(good)).toBeLessThan(good.price);
    }
    for (const personal of ['wallet', 'phone', 'citizenship', 'parcel']) {
      const kind = personal === 'parcel' ? 'parcel' as const
        : personal === 'wallet' ? 'wallet' as const
        : personal === 'phone' ? 'phone' as const : 'document' as const;
      expect(isSellable(item(personal, kind, 0.1))).toBe(false);
    }
    expect(goodsFor('restaurant').map((g) => g.id)).toContain('dal-bhat');
    expect(goodsFor('workshop').map((g) => g.id)).toContain('petrol-can');
    expect(priceListLine('shop', 'Real Shop Name', 500)).toContain('Real Shop Name');
  });

  it('shop hours follow the world clock', () => {
    expect(venueOpen('shop', 10)).toBe(true);
    expect(venueOpen('shop', 23)).toBe(false);
    expect(venueOpen('restaurant', 21.5)).toBe(true);
    expect(venueOpen('workshop', 7)).toBe(false);
    expect(venueOpen('workshop', 12)).toBe(true);
    expect(venueHoursLine('shop', 'Some Shop')).toMatch(/closed now — open 07:00–21:00/);
  });
});

describe('containers + search (Round 79)', () => {
  it('contents are deterministic per container and bounded', () => {
    const a = containerContents('house-1:cupboard-3', 'cupboard');
    const b = containerContents('house-1:cupboard-3', 'cupboard');
    expect(a).toEqual(b);
    expect(a.money).toBeGreaterThanOrEqual(0);
    expect(a.money).toBeLessThanOrEqual(400);
    expect(a.items.length).toBeLessThanOrEqual(2);
    const kinds = ['cupboard', 'wardrobe', 'fridge', 'drawer', 'crate', 'bag', 'shelf', 'glovebox', 'trunk'] as const;
    for (const kind of kinds) {
      for (let i = 0; i < 40; i++) {
        const c = containerContents(`id-${i}`, kind);
        expect(c.items.every((it) => it.qty >= 1 && it.qty <= 3)).toBe(true);
      }
    }
  });

  it('permission classes and prompt text are explicit', () => {
    expect(isPermitted('own')).toBe(true);
    expect(isPermitted('abandoned')).toBe(true);
    expect(isPermitted('public')).toBe(true);
    expect(isPermitted('occupied')).toBe(false);
    expect(isPermitted('shop')).toBe(false);
    expect(searchPrompt('crate', 'public', false)).toBe('Hold E — search the crate');
    expect(searchPrompt('cupboard', 'occupied', false)).toMatch(/stealing — police if seen/);
    expect(searchPrompt('cupboard', 'occupied', true)).toMatch(/already searched/);
    expect(containerForInteriorType('desk')).toBe('drawer');
    expect(containerForInteriorType('sofa')).toBeNull();
  });

  it('search takes time, completes once, cancel takes nothing', () => {
    const session = new SearchSession('cupboard');
    for (let i = 0; i < 4; i++) expect(session.tick(0.25)).toBe(false);
    expect(session.progress).toBeGreaterThan(0.4);
    expect(session.progress).toBeLessThan(0.6);
    let completed = 0;
    for (let t = 0; t < 3; t += 1 / 60) if (session.tick(1 / 60)) completed++;
    expect(completed).toBe(1);
    expect(session.done).toBe(true);
    const cancelled = new SearchSession('crate');
    cancelled.tick(0.25);
    cancelled.cancel();
    expect(cancelled.tick(10)).toBe(false);
    expect(cancelled.done).toBe(false);
  });
});

describe('transfers / carry / prompts (Round 79)', () => {
  it('transfer conserves quantity and refuses over capacity atomically', () => {
    const pack = [item('rice-1kg', 'food', 1, 3)];
    const trunk: InventoryItem[] = [];
    const moved = transferItem(pack, trunk, 'rice-1kg', 2, trunkCapFor('car'), 'Trunk');
    expect(moved.ok).toBe(true);
    expect(pack[0].qty + trunk[0].qty).toBe(3);
    const heavy = [item('goods-crate', 'tool', 6, 2)];
    const glovebox: InventoryItem[] = [];
    const refused = transferItem(heavy, glovebox, 'goods-crate', 1,
      { kg: 5, litres: 8 }, 'Glovebox');
    expect(refused.ok).toBe(false);
    expect(heavy[0].qty).toBe(2); // nothing lost
    expect(glovebox).toEqual([]);
    expect(transferItem(pack, trunk, 'nope', 1, { kg: 10 }, 'Trunk').ok).toBe(false);
  });

  it('heavy carry slows and blocks drive/swim/climb; light does not', () => {
    const heavy = { item: item('goods-crate', 'tool', 6) };
    const light = { item: item('travel-bag', 'tool', 3) };
    expect(carryPaceFactor(null)).toBe(1);
    expect(carryPaceFactor(light)).toBeLessThan(1);
    expect(carryPaceFactor(heavy)).toBeLessThan(carryPaceFactor(light));
    for (const action of ['drive', 'swim', 'climb'] as const) {
      expect(carryBlocks(heavy, action)).toBe(true);
      expect(carryBlocks(light, action)).toBe(false);
      expect(carryBlocks(null, action)).toBe(false);
    }
    expect(canThrow(light)).toBe(false);
    expect(canThrow({ item: item('biscuits', 'food', 0.2) })).toBe(true);
    const v = throwVelocity(0);
    expect(v.vz).toBeLessThan(0); // ahead = -Z at yaw 0
    expect(v.vy).toBeGreaterThan(0);
  });

  it('giveable excludes the errand parcel, includes found parcels/food', () => {
    expect(isGiveable(item('parcel', 'parcel', 1.2))).toBe(false);
    expect(isGiveable(item('found-parcel', 'parcel', 1.2))).toBe(true);
    expect(isGiveable(item('biscuits', 'food', 0.2))).toBe(true);
    expect(isGiveable(item('phone', 'phone', 0.2))).toBe(false);
  });

  it('prompt priority: nearest/most relevant wins deterministically', () => {
    const chosen = choosePrompt([
      { id: 'talk', text: 'E talk', distance: 1, priority: 40 },
      { id: 'loot', text: 'Hold E search', distance: 1, priority: 60 },
      { id: 'vehicle', text: 'F get in', distance: 2, priority: 50 },
      { id: 'empty', text: '', distance: 0, priority: 99 },
    ]);
    expect(chosen?.id).toBe('loot');
    expect(choosePrompt([])).toBeNull();
  });
});

describe('loot state persistence (Round 79)', () => {
  it('serialize/restore round-trips looted/trunk/glovebox/carried/stats', () => {
    const state = new LootState();
    state.markLooted('house-1:cupboard-3');
    state.trunk = [item('rice-1kg', 'food', 1, 2)];
    state.glovebox = [item('torch', 'tool', 0.3)];
    state.carried = { item: item('goods-crate', 'tool', 6) };
    state.stats.searched = 4;
    const restored = LootState.restore(state.serialize());
    expect(restored.isLooted('house-1:cupboard-3')).toBe(true);
    expect(restored.trunk[0].qty).toBe(2);
    expect(restored.glovebox[0].id).toBe('torch');
    expect(restored.carried?.item.id).toBe('goods-crate');
    expect(restored.stats.searched).toBe(4);
  });

  it('corrupt saves restore empty, quantities/weights bounded', () => {
    expect(LootState.restore(null).looted.size).toBe(0);
    expect(LootState.restore('junk').trunk).toEqual([]);
    const restored = LootState.restore({
      looted: [42, 'ok-id'],
      trunk: [{ id: 'x', kind: 'food', label: 'X', qty: 1e9, weight: Number.NaN }],
      stats: { searched: -5, earnedRs: 1e12 },
    });
    expect([...restored.looted]).toEqual(['ok-id']);
    expect(restored.trunk[0].qty).toBe(99);
    expect(restored.trunk[0].weight).toBe(0.5);
    expect(restored.stats.searched).toBe(0);
    expect(restored.stats.earnedRs).toBe(1e9);
    expect(sanitizeItems(undefined)).toEqual([]);
  });
});

describe('Explore integration (Round 79)', () => {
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
    const key = (code: string, type: 'keydown' | 'keyup' = 'keydown', shiftKey = false) => {
      const ev = new Event(type);
      Object.assign(ev, { code, preventDefault: () => undefined, repeat: false, shiftKey });
      window.dispatchEvent(ev);
    };
    return { explore, data, runFor, key };
  }

  it('hold E searches a public crate once; tap/cancel take nothing', () => {
    const { explore, data, runFor, key } = setup();
    try {
      explore.start('walk', data); runFor(0.2);
      const at = explore.position!;
      explore.setPropSpots([{ x: at.x + 6, z: at.z + 6 }]); // prop offset lands on the player
      runFor(0.3);
      expect(explore.status).toMatch(/search the crate|pick up/);
      // Quick tap: cancels into the tap action, nothing looted.
      key('KeyE'); runFor(0.1); key('KeyE', 'keyup'); runFor(0.1);
      expect(explore.debugLoot().looted).toBe(0);
      // Hold: progress, then completion marks it looted exactly once.
      key('KeyE'); runFor(1);
      expect(explore.debugLoot().searching).toBe(true);
      expect(explore.debugLoot().searchProgress).toBeGreaterThan(0.2);
      runFor(3); key('KeyE', 'keyup'); runFor(0.1);
      expect(explore.debugLoot().looted).toBe(1);
      expect(explore.debugLoot().stats.searched).toBe(1);
      expect(explore.wanted.heat).toBe(0); // public = permitted
      // Second hold: already searched, no farming.
      key('KeyE'); runFor(3); key('KeyE', 'keyup');
      expect(explore.debugLoot().stats.searched).toBe(1);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('pick up heavy world item, carry blocks driving, drop + throw work', () => {
    const { explore, data, runFor, key } = setup();
    try {
      explore.start('walk', data); runFor(0.2);
      const at = explore.position!;
      explore.setPropSpots([{ x: at.x + 6, z: at.z + 6 }]); // prop offset lands on the player
      runFor(0.3);
      expect(explore.pickupDropped()).toBe(true);
      expect(explore.debugLoot().carried).toBe('goods-crate');
      explore.findVehicle = () => ({
        id: 3, kind: 'car', x: at.x + 2, z: at.z, yaw: 0, speed: 0,
        parked: true, occupied: false, distance: 0.1, locked: false,
      });
      expect(explore.tryEnterVehicle('driver')).toBe(false);
      expect(explore.status).toMatch(/too heavy to drive/);
      expect(explore.throwCarried()).toBe(false); // 6 kg
      expect(explore.pickupDropped()).toBe(true); // P drops while carrying
      expect(explore.debugLoot().carried).toBeNull();
      // Light item: inventory -> drop -> pick up is inventory, give works.
      explore.inventory.add(item('biscuits', 'food', 0.2));
      explore.setTalkPrompt('E — talk');
      expect(explore.giveToNpc(false)).toBe(true);
      expect(explore.inventory.find('biscuits')).toBeUndefined();
      expect(explore.debugLoot().stats.given).toBe(1);
      const walletBefore = explore.interiorStore.wallet;
      expect(explore.giveToNpc(true)).toBe(true);
      expect(explore.interiorStore.wallet).toBe(walletBefore - 50);
      key('KeyZ'); // nothing carried: honest refusal, no crash
      expect(explore.status).toMatch(/Nothing in your hands/);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('buy/sell at a workshop POI with hours + funds checks, no loop profit', () => {
    const { explore, data, runFor } = setup();
    try {
      explore.start('walk', data); runFor(0.2);
      explore.findPlace = () => ({
        name: 'Test Workshop', x: explore.position!.x, z: explore.position!.z,
      });
      explore.setHour(23); // closed
      expect(explore.cycleCatalogue(false)).toBe(false);
      expect(explore.status).toMatch(/closed now/);
      explore.setHour(12);
      explore.interiorStore.wallet = 100;
      expect(explore.cycleCatalogue(false)).toBe(true);
      // First workshop good is the water bottle (Rs 30).
      expect(explore.status).toMatch(/buy Water bottle — Rs 30/);
      expect(explore.confirmCatalogue()).toBe(true);
      expect(explore.interiorStore.wallet).toBe(70);
      expect(explore.inventory.find('water-bottle')?.qty).toBe(1);
      // Sell it back for less than it cost.
      expect(explore.cycleCatalogue(true)).toBe(true);
      expect(explore.confirmCatalogue()).toBe(true);
      expect(explore.interiorStore.wallet).toBeLessThan(100);
      expect(explore.inventory.find('water-bottle')).toBeUndefined();
      // Insufficient funds: cycle to the petrol can, confirm refuses.
      explore.interiorStore.wallet = 10;
      for (let i = 0; i < 8; i++) explore.cycleCatalogue(false);
      expect(explore.confirmCatalogue()).toBe(false);
      expect(explore.interiorStore.wallet).toBe(10);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('trunk + glovebox transfers and loot survive save/load', () => {
    const { explore, data, runFor } = setup();
    try {
      explore.start('walk', data); runFor(0.2);
      explore.findPlace = () => ({
        name: 'Test Workshop', x: explore.position!.x, z: explore.position!.z,
      });
      explore.interiorStore.wallet = 50000;
      expect(explore.acquireAtWorkshop('pickup', 'rent')).toBe(true);
      explore.inventory.add(item('rice-1kg', 'food', 1, 2));
      expect(explore.tryToggleTrunk()).toBe(true);
      expect(explore.storeToTrunk()).toBe(true);
      expect(explore.debugLoot().trunk).toEqual(['rice-1kg×1']);
      expect(explore.inventory.find('rice-1kg')?.qty).toBe(1);
      expect(explore.pickupDropped()).toBe(true); // P takes from trunk
      expect(explore.debugLoot().trunk).toEqual([]);
      expect(explore.inventory.find('rice-1kg')?.qty).toBe(2);
      expect(explore.storeToTrunk()).toBe(true);
      explore.loot.markLooted('crate:1:2');
      const save = parseSave(serializeSave(explore.snapshotSave(12, [])))!;
      expect(save.loot).toBeTruthy();
      explore.newGame();
      expect(explore.debugLoot().trunk).toEqual([]);
      expect(explore.debugLoot().looted).toBe(0);
      explore.applySave(save);
      expect(explore.debugLoot().trunk).toEqual(['rice-1kg×1']);
      expect(explore.debugLoot().looted).toBe(1);
      // Inventory seeding intact after load.
      expect(explore.inventory.find('phone')).toBeTruthy();
      expect(new Inventory().weightKg).toBeLessThan(18);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });
});
