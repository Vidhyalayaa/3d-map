import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { playerBreakerFeel, BREAKER_HEIGHT_M } from '../src/scene/rideFeel';

const explore = readFileSync(new URL('../src/scene/explore.ts', import.meta.url), 'utf8');
const street = readFileSync(new URL('../src/scene/streetDetails.ts', import.meta.url), 'utf8');

// Breaker across a road running along z: instance yaw = 0
// stripes span x in [-2.1, 2.1], crossing depth along z.
const spots = [{ x: 0, z: 0, yaw: 0, halfWidth: 2.1 }];
const WB = 2.65; // car wheelbase; vehicle yaw 0 faces -z

describe('R128 — player speed-breaker feel (vehicles/feel)', () => {
  it('no breaker under either axle means exactly no lift', () => {
    expect(playerBreakerFeel(spots, 0, 30, 0, 5, 'car', WB))
      .toEqual({ liftM: 0, pitchRad: 0, shake: 0 });
    expect(playerBreakerFeel([], 0, 0, 0, 5, 'car', WB).liftM).toBe(0);
  });

  it('front axle climbing lifts the body and pitches nose up', () => {
    const f = playerBreakerFeel(spots, 0, WB / 2, 0, 2.4, 'car', WB);
    expect(f.liftM).toBeGreaterThan(0.02);
    expect(f.liftM).toBeLessThanOrEqual(BREAKER_HEIGHT_M);
    expect(f.pitchRad).toBeGreaterThan(0.005);
  });

  it('rear axle on the breaker pitches nose down (dropping off)', () => {
    const f = playerBreakerFeel(spots, 0, -WB / 2, 0, 2.4, 'car', WB);
    expect(f.liftM).toBeGreaterThan(0.02);
    expect(f.pitchRad).toBeLessThan(-0.005);
  });

  it('driving beside the stripes (past their span) feels nothing', () => {
    expect(playerBreakerFeel(spots, 3.2, WB / 2, 0, 5, 'car', WB).liftM).toBe(0);
    expect(playerBreakerFeel(spots, 1.8, WB / 2, 0, 5, 'car', WB).liftM).toBeGreaterThan(0);
  });

  it('fast crossing thumps more and lifts less than a crawl', () => {
    const crawl = playerBreakerFeel(spots, 0, WB / 2, 0, 2, 'car', WB);
    const fast = playerBreakerFeel(spots, 0, WB / 2, 0, 14, 'car', WB);
    expect(fast.shake).toBeGreaterThan(crawl.shake * 2);
    expect(fast.liftM).toBeLessThan(crawl.liftM);
    expect(fast.shake).toBeLessThanOrEqual(1);
  });

  it('light kinds feel more of the breaker than a bus', () => {
    const moto = playerBreakerFeel(spots, 0, 0.675, 0, 2.6, 'moto', 1.35);
    const bus = playerBreakerFeel(spots, 0, 3.4, 0, 2, 'bus', 6.8);
    expect(moto.liftM).toBeGreaterThan(bus.liftM);
  });

  it('hostile input is safe and bounded', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const f = playerBreakerFeel(spots, bad, 0, 0, bad, 'car', bad);
      expect(Number.isFinite(f.liftM + f.pitchRad + f.shake)).toBe(true);
      const g = playerBreakerFeel(
        [{ x: bad, z: bad, yaw: bad, halfWidth: bad }], 0, 0, 0, 5, 'car', WB);
      expect(g.liftM).toBe(0);
    }
  });

  it('wiring: registry from placed breakers, all player vehicles wired', () => {
    expect(street).toContain('export const breakerSpots');
    expect(street).toContain('breakerSpots.push');
    expect(street).toContain('breakerSpots.length = 0');
    expect(street).toContain('const bYaw = Math.atan2(dx, dz);'); // across, not along
    expect(explore).toContain("from './streetDetails'");
    expect(explore.match(/playerBreakerFeel\(breakerSpots/g)?.length).toBe(3);
    expect(explore).toContain('brk128.liftM');
    expect(explore).toContain('brk128.pitchRad');
    expect(explore).toContain('brk128.shake');
  });
});
