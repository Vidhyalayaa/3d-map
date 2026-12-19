import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CrowdCloseUpPool } from '../src/scene/crowdCloseUp';
import type { CharacterBody } from '../src/scene/humanModel';

// Injected fakes (not vi.mock: `npm test` runs files un-isolated, so a
// module mock is ignored once another file has loaded humanModel).
const fakeBody = () => ({
  root: new THREE.Group(), update: vi.fn(), setTint: vi.fn(), setPhase: vi.fn(), dispose: vi.fn(),
  setSkinTone: vi.fn(), setHairColour: vi.fn(), setSeated: vi.fn(),
}) as unknown as CharacterBody;
const fakes = { createBody: fakeBody, ready: () => true };

const colour = new THREE.Color('#336699');
const pos = new THREE.Vector3(1, 0, 2);

/** One traffic frame: consider every walker, place the wanted ones. */
const frame = (pool: InstanceType<typeof CrowdCloseUpPool>, walkers: [id: number, dist: number, arch?: number][]) => {
  pool.beginFrame();
  for (const [id, dist, arch = 0] of walkers) {
    pool.consider(id, dist, arch);
    if (pool.wants(id)) pool.place(id, pos, 0.3, 1.2, 0, 1, colour, 1 / 60);
  }
  pool.endFrame();
};

describe('crowd close-up pool', () => {
  it('promotes the nearest walkers in radius, capped, creating at most one body per frame', () => {
    const pool = new CrowdCloseUpPool(new THREE.Group(), { max: 2, radius: 20, keepRadius: 24, ...fakes });
    const crowd: [number, number][] = [[1, 5], [2, 8], [3, 12], [4, 40]];
    frame(pool, crowd);
    expect(pool.count).toBe(1);
    expect(pool.wants(1)).toBe(true);
    frame(pool, crowd);
    expect(pool.count).toBe(2);
    expect(pool.wants(2)).toBe(true);
    for (let i = 0; i < 5; i++) frame(pool, crowd);
    expect(pool.count).toBe(2);
    expect(pool.wants(3)).toBe(false); // over the cap
    expect(pool.wants(4)).toBe(false); // out of radius
    expect(pool.created).toBe(2);
  });

  it('keeps a promoted walker inside the keep radius (no flicker at the edge)', () => {
    const pool = new CrowdCloseUpPool(new THREE.Group(), { max: 4, radius: 20, keepRadius: 24, ...fakes });
    frame(pool, [[1, 18]]); frame(pool, [[1, 18]]);
    expect(pool.wants(1)).toBe(true);
    frame(pool, [[1, 22]]);
    expect(pool.wants(1)).toBe(true);   // between radius and keepRadius: kept
    frame(pool, [[2, 22]]);
    expect(pool.wants(2)).toBe(false);  // a new walker there is not promoted
    frame(pool, [[1, 30]]);
    expect(pool.wants(1)).toBe(false);  // beyond keepRadius: released
  });

  it('releases walkers that were not drawn and reuses pooled bodies per archetype', () => {
    const pool = new CrowdCloseUpPool(new THREE.Group(), { max: 3, ...fakes });
    frame(pool, [[1, 5, 2]]);
    expect(pool.wants(1)).toBe(true);
    frame(pool, []);                     // walker 1 boarded a bus / map view
    expect(pool.count).toBe(0);
    frame(pool, [[7, 6, 2]]);            // same archetype: pooled body, no new one
    expect(pool.wants(7)).toBe(true);
    expect(pool.created).toBe(1);
    frame(pool, [[8, 6, 5]]);            // different archetype needs a new body
    expect(pool.created).toBe(2);
    pool.dispose();
    expect(pool.count).toBe(0);
  });
});
