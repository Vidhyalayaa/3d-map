import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { readFileSync } from 'node:fs';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { touchActionButtons, type TouchContext } from '../src/scene/touchActions';
import { Explore } from '../src/scene/explore';

const codes = (mode: string, ctx?: TouchContext) =>
  touchActionButtons(mode, ctx).map((b) => b.code);
const FULL: TouchContext = {
  hasVehicle: true, nearWorkshop: true, damaged: true,
  offerActive: true, errandActive: true,
};

describe('R110 deeper touch actions', () => {
  it('walk: T/I always, K/U/O/Rent/R only when relevant', () => {
    expect(codes('walk')).toEqual(['KeyF', 'KeyE', 'KeyC', 'KeyX', 'KeyT', 'KeyI']); // +R111 Crouch
    expect(codes('walk', { hasVehicle: true }))
      .toEqual(['KeyF', 'KeyE', 'KeyC', 'KeyK', 'KeyU', 'KeyX', 'KeyT', 'KeyI']);
    expect(codes('walk', { nearWorkshop: true })).toContain('KeyO');
    expect(codes('walk', { nearWorkshop: true })).not.toContain('Enter');
    expect(codes('walk', { offerActive: true })).toContain('Enter');
    expect(codes('walk', { damaged: true })).toContain('KeyR');
    expect(codes('walk', FULL)).toEqual(
      ['KeyF', 'KeyE', 'KeyC', 'KeyK', 'KeyU', 'KeyO', 'Enter', 'KeyR', 'KeyX', 'KeyT', 'KeyI']);
  });

  it('drive: K/U/T/I always, R only when damaged, no workshop buttons', () => {
    expect(codes('drive')).toEqual(
      ['KeyF', 'KeyG', 'KeyB', 'KeyY', 'KeyC', 'KeyK', 'KeyU', 'KeyV', 'KeyJ', 'KeyT', 'KeyI']); // +R111 Seat/Glovebox
    expect(codes('drive', { damaged: true })).toContain('KeyR');
    expect(codes('drive', FULL)).not.toContain('KeyO');
    expect(codes('drive', FULL)).not.toContain('Enter');
  });

  it('other modes unchanged by context', () => {
    expect(codes('helicopter', FULL)).toEqual(['KeyF', 'KeyG', 'KeyC']);
    expect(codes('jet', FULL)).toEqual(['KeyF', 'KeyG', 'KeyB', 'KeyL', 'KeyC']);
    expect(codes('race', FULL)).toEqual(['KeyC']);
    expect(codes('map', FULL)).toEqual([]);
  });

  it('labels and aria mention the key; errand aria follows state', () => {
    const walk = touchActionButtons('walk', FULL);
    const byCode = new Map(walk.map((b) => [b.code, b]));
    expect(byCode.get('KeyK')?.label).toBe('Lock');
    expect(byCode.get('KeyU')?.label).toBe('Trunk');
    expect(byCode.get('KeyO')?.label).toBe('Workshop');
    expect(byCode.get('Enter')?.label).toBe('Rent');
    expect(byCode.get('KeyR')?.label).toBe('Repair');
    expect(byCode.get('KeyT')?.label).toBe('Errand');
    expect(byCode.get('KeyI')?.label).toBe('Pack');
    for (const b of walk) expect(b.aria).toMatch(/\((Key)?[A-Z]|\(Enter/);
    expect(byCode.get('Enter')?.aria).toContain('Shift+Enter buys, keyboard only');
    expect(touchActionButtons('walk').find((b) => b.code === 'KeyT')?.aria)
      .toContain('Take');
    expect(byCode.get('KeyT')?.aria).toContain('Cancel');
    // No duplicate codes in any mode/context (one button each).
    for (const mode of ['walk', 'drive', 'helicopter', 'jet', 'race']) {
      const list = codes(mode, FULL);
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it('page has the new hidden tap buttons and the row wraps', () => {
    const html = readFileSync('openstreetmap/index.html', 'utf8');
    for (const code of ['KeyK', 'KeyU', 'KeyO', 'Enter', 'KeyR', 'KeyT', 'KeyI'])
      expect(html).toContain(`data-tap="${code}"`);
    const css = readFileSync('src/ui/helicopterControls.css', 'utf8');
    expect(css).toContain('.explore-touch { flex-wrap: wrap; max-width: 100%; }');
  });

  it('main.ts wires touchContext and the shared inventory toggle', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toContain('touchActionButtons(mode, city.exploration.touchContext())');
    expect(main).toContain('city.exploration.onInventoryRequest = toggleInventory');
    expect(main).toContain('function toggleInventory()');
    // Keyboard I and touch Pack share that one toggle.
    expect(main.match(/toggleInventory\(\)/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('explore routes keyboard K/U/O/R/T/Enter through tapAction', () => {
    const src = readFileSync('src/scene/explore.ts', 'utf8');
    for (const code of ['KeyK', 'KeyU', 'KeyO', 'KeyR', 'KeyT'])
      expect(src).toContain(`this.tapAction('${code}')`);
    expect(src).toContain("this.tapAction('Enter',{shift:e.shiftKey})");
    // The old direct calls are gone from the key handler.
    expect(src).not.toContain("e.code==='KeyK'){e.preventDefault();this.tryToggleLock()");
    expect(src).not.toContain("e.code==='KeyT'&&(this.mode==='walk'||this.mode==='drive')){e.preventDefault();if(!e.repeat)this.toggleErrand()");
  });

  it('tapAction dispatches the deeper actions by mode', () => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document',
      Object.assign(new EventTarget(), { querySelector: () => null, hidden: false }));
    const e = new Explore(new PerspectiveCamera(),
      { target: new Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls,
      new Scene(),
      Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement);
    try {
      const lock = vi.spyOn(e, 'tryToggleLock').mockReturnValue(true);
      const trunk = vi.spyOn(e, 'tryToggleTrunk').mockReturnValue(true);
      const offer = vi.spyOn(e, 'cycleOffer').mockReturnValue(true);
      const confirm = vi.spyOn(e, 'confirmOffer').mockReturnValue(true);
      const catalogue = vi.spyOn(e, 'confirmCatalogue').mockReturnValue(true);
      const repair = vi.spyOn(e, 'tryRepair').mockReturnValue(true);
      const errand = vi.spyOn(e, 'toggleErrand').mockReturnValue(true);
      const pack = vi.fn();
      e.onInventoryRequest = pack;

      e.mode = 'walk';
      for (const code of ['KeyK', 'KeyU', 'KeyO', 'KeyR', 'KeyT', 'KeyI'])
        expect(e.tapAction(code)).toBe(true);
      expect(lock).toHaveBeenCalledTimes(1);
      expect(trunk).toHaveBeenCalledTimes(1);
      expect(offer).toHaveBeenCalledTimes(1);
      expect(repair).toHaveBeenCalledTimes(1);
      expect(errand).toHaveBeenCalledTimes(1);
      expect(pack).toHaveBeenCalledTimes(1);

      // Touch Enter rents; Shift+Enter (keyboard) buys.
      expect(e.tapAction('Enter')).toBe(true);
      expect(confirm).toHaveBeenLastCalledWith('rent');
      expect(e.tapAction('Enter', { shift: true })).toBe(true);
      expect(confirm).toHaveBeenLastCalledWith('buy');
      // An open catalogue confirms on plain Enter, but Shift+Enter
      // still buys the workshop vehicle (pre-R110 semantics).
      (e as unknown as { catalogue: unknown }).catalogue =
        { venue: 'shop', placeName: 'Shop', mode: 'buy', index: 0 };
      expect(e.tapAction('Enter')).toBe(true);
      expect(catalogue).toHaveBeenCalledTimes(1);
      expect(e.tapAction('Enter', { shift: true })).toBe(true);
      expect(confirm).toHaveBeenLastCalledWith('buy');
      (e as unknown as { catalogue: unknown }).catalogue = null;

      e.mode = 'drive';
      for (const code of ['KeyK', 'KeyU', 'KeyR', 'KeyT', 'KeyI'])
        expect(e.tapAction(code)).toBe(true);
      expect(e.tapAction('KeyO')).toBe(false);
      expect(e.tapAction('Enter')).toBe(false);

      e.mode = 'jet';
      for (const code of ['KeyK', 'KeyU', 'KeyO', 'Enter', 'KeyR', 'KeyT', 'KeyI'])
        expect(e.tapAction(code)).toBe(false);

      // No inventory hook wired: Pack reports unhandled.
      e.mode = 'walk';
      e.onInventoryRequest = undefined;
      expect(e.tapAction('KeyI')).toBe(false);
    } finally {
      e.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('touchContext reports relevance and throttles the workshop scan', () => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document',
      Object.assign(new EventTarget(), { querySelector: () => null, hidden: false }));
    const e = new Explore(new PerspectiveCamera(),
      { target: new Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls,
      new Scene(),
      Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement);
    try {
      const priv = e as unknown as {
        walkEye: Vector3 | null; offerShown: boolean;
        damageState: { health: number }; errand: unknown;
      };
      e.mode = 'walk';
      priv.walkEye = new Vector3(0, 1.7, 0);
      const findPlace = vi.fn(() => ({ name: 'Garage', x: 10, z: 0 }));
      e.findPlace = findPlace as unknown as Explore['findPlace'];
      expect(e.touchContext()).toEqual({
        hasVehicle: false, nearWorkshop: true, damaged: false,
        offerActive: false, errandActive: false,
        // R111 fields: workshop counts as trade venue.
        carrying: false, pickupNear: false, npcNear: false,
        tradeNear: true, catalogueOpen: false, trunkReady: false,
        crouched: false,
      });
      // Second call inside 0.5 s reuses the probe.
      e.touchContext();
      expect(findPlace).toHaveBeenCalledTimes(1);
      priv.offerShown = true;
      priv.damageState.health = 80;
      priv.errand = { state: 'pickup' };
      const ctx = e.touchContext();
      expect(ctx.offerActive).toBe(true);
      expect(ctx.damaged).toBe(true);
      expect(ctx.errandActive).toBe(true);
      // Drive: own vehicle, no workshop probe.
      e.mode = 'drive';
      expect(e.touchContext().hasVehicle).toBe(true);
      expect(e.touchContext().nearWorkshop).toBe(false);
      expect(findPlace).toHaveBeenCalledTimes(1);
    } finally {
      e.dispose();
      vi.unstubAllGlobals();
    }
  });
});
