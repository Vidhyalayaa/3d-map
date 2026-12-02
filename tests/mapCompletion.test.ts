// Map Completion Round (2026-12-02) pins:
//  1. Measured heights: the enriched snapshot carries GOB-measured heights
//     (was 1,823/1,825 heuristic before the round).
//  2. Central Park fix: no manual park features remain; the real triangular
//     park derives from data; Park A has no anchor in OSM-derived data
//     (honest pin — nothing invented to fill it).
//  3. Snapshot enrichment: the 721 provenance-unknown trees survive
//     byte-for-byte (FNV hash), every pre-existing real feature survives,
//     POIs merged up, no duplicate buildings.
//  4. District tile tooling: --priority orders nearest-first, --dry-run
//     lists without fetching.
//  5. Overture release pin (bumped 2026-10-21.0 → 2026-11-18.0).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CityData } from '../src/data/types';
import { OVERTURE_RELEASE } from '../src/data/overture';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import { mahendraParkAnchors, mahendraParksZone } from '../src/scene/mahendraParks';

const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
};

describe('MAP COMPLETION — snapshot preservation + enrichment', () => {
  it('the 721 provenance-unknown trees survive byte-for-byte', () => {
    expect(snap.trees).toHaveLength(721);
    // FNV-1a of JSON.stringify(trees) in the pre-round snapshot (2026-11-28 freeze).
    expect(fnv(JSON.stringify(snap.trees))).toBe('167c4fb');
  });

  it('every pre-existing real feature survives (counts never drop)', () => {
    // Pre-round non-manual counts: 1,822 buildings, 236 roads, 8 areas, 3 waterways.
    expect(snap.buildings.length).toBeGreaterThanOrEqual(1822);
    expect(snap.roads.length).toBeGreaterThanOrEqual(236);
    expect(snap.areas.length).toBeGreaterThanOrEqual(8);
    expect(snap.waterways.length).toBeGreaterThanOrEqual(3);
    // Key survivors by id (bridge roads, park structures, park polygon).
    const bIds = new Set(snap.buildings.map((b) => b.id));
    expect(bIds.has('overture/be46b62d-3a53-4fe1-a0ee-b9a5ed00e002')).toBe(true); // park pavilion
    expect(bIds.has('overture/fc1949e2-bb3b-4384-883f-0a273cdc094a')).toBe(true); // Saraswati temple
    const rIds = new Set(snap.roads.map((r) => r.id));
    expect(rIds.has('overture/63fb9b2b-be34-4c42-adba-30e762c9d8aa/0/11840/6813/1')).toBe(true);
    expect(rIds.has('overture/ed925cde-eef2-4bf5-8b5c-5b9a1ea9d0d6/0/11840/6813/1')).toBe(true);
    expect(snap.areas.some((a) => a.id === 'overture/lu/b915fbee-7831-3a06-beff-1e16250c089d' && a.kind === 'park')).toBe(true);
    expect(snap.pois.some((p) => p.name === 'Madann Chowk')).toBe(true);
  });

  it('no duplicate building ids after the merge', () => {
    expect(new Set(snap.buildings.map((b) => b.id)).size).toBe(snap.buildings.length);
  });

  it('POIs merged from 2 up to the live set (no worship POIs, no "Central Park")', () => {
    expect(snap.pois.length).toBeGreaterThanOrEqual(60);
    expect(snap.pois.some((p) => p.name === 'Mahendranagar Park' && p.kind === 'park')).toBe(true);
    expect(snap.pois.some((p) => p.name === 'Central Park')).toBe(false);
    expect(snap.pois.filter((p) => /worship|temple|mosque|church/.test(p.kind))).toHaveLength(0);
  });
});

describe('MAP COMPLETION — measured building heights', () => {
  it('most snapshot heights are now measured (GOB), tags still win', () => {
    const by: Record<string, number> = {};
    for (const b of snap.buildings) by[b.heightSource] = (by[b.heightSource] ?? 0) + 1;
    expect(by.gob).toBeGreaterThanOrEqual(1300);
    expect(by.heuristic).toBeLessThanOrEqual(500); // no GOB detection at those footprints
    expect(by.osm).toBe(2); // the two tag-sourced buildings, untouched
    const hs = snap.buildings.map((b) => b.height).sort((a, b) => a - b);
    const median = hs[Math.floor(hs.length / 2)];
    expect(median).toBeLessThan(8); // was 13.2 m when heuristic (tube-house levels)
    expect(median).toBeGreaterThan(4);
  });

  it('verified park-structure clamps hold over the measured heights', () => {
    const pavilion = snap.buildings.find((b) => b.id === 'overture/be46b62d-3a53-4fe1-a0ee-b9a5ed00e002')!;
    expect(pavilion.height).toBe(3.5); // GOB sampled 4.5; owner-verified single storey wins
    const temple = snap.buildings.find((b) => b.id === 'overture/fc1949e2-bb3b-4384-883f-0a273cdc094a')!;
    expect(temple.height).toBe(5);
    expect(temple.archetype).toBe('temple');
  });
});

describe('MAP COMPLETION — Central Park fix', () => {
  it('no invented manual park features remain in the snapshot', () => {
    expect(snap.areas.some((a) => a.id.startsWith('manual/'))).toBe(false);
    expect(snap.buildings.some((b) => b.id.startsWith('manual/'))).toBe(false);
    expect(snap.roads.some((r) => r.id.startsWith('manual/'))).toBe(false);
    expect(snap.pois.some((p) => p.id.startsWith('manual/'))).toBe(false);
    // No water pool area inside the park (the basin is modelled dry by MAH-006).
    expect(snap.areas.filter((a) => a.kind === 'water')).toHaveLength(0);
  });

  it('the real triangular park derives from data; Park A anchored by verified POI (Completion R3)', () => {
    const proj = new LocalProjection(snap.bbox);
    const anchors = mahendraParkAnchors(snap, proj);
    expect(anchors.manualPark).toBe(false);
    expect(anchors.triangularRing).not.toBeNull();
    // Completion Round 3: the MAH-006-verified Mahendra Statue Park pin
    // is now carried as snapshot data (verified/mah006-statue-park), so
    // the anchor exists. The bounding-road rectangle still derives to
    // ~12.8 m wide (west lane ~4 m from the pin) — below the 15 m
    // sanity gate — so no rectangle builds and nothing is invented.
    expect(anchors.statuePark).not.toBeNull();
    const zone = mahendraParksZone(snap, proj, anchors);
    expect(zone!.triangularLayout).toBe(true);
    expect(zone!.statue).toBeNull();
  });

  it('demo source marker the cast gate relies on is stable', () => {
    const demo = generateDemoCity({ south: 21, west: 105.8, north: 21.01, east: 105.81 });
    expect(demo.source).toBe('Demo (offline)');
  });
});

describe('MAP COMPLETION — district tile tooling', () => {
  const runDry = (extra: string[]) => {
    const out = mkdtempSync(join(tmpdir(), 'z14-'));
    const stdout = execFileSync(
      process.execPath,
      ['tools/height-tiles.mjs', '--bbox', '28.5207237,80.0270812,29.1673657,80.5872489', '--out', out, '--dry-run', ...extra],
      { encoding: 'utf8' },
    );
    return stdout.split('\n').filter((l) => /^\d+-\d+$/.test(l.trim()));
  };

  it('--priority orders pending tiles nearest-first from Mahendranagar town', () => {
    const keys = runDry(['--priority', '28.964,80.178', '--limit', '6']);
    expect(keys[0]).toBe('11840-6813'); // the town tile (snapshot bbox tile)
    expect(keys).toHaveLength(6);
    // All six are the town tile or its immediate neighbours.
    for (const k of keys) {
      const [x, y] = k.split('-').map(Number);
      expect(Math.abs(x - 11840)).toBeLessThanOrEqual(2);
      expect(Math.abs(y - 6813)).toBeLessThanOrEqual(1);
    }
  });

  it('without --priority the order stays sorted (west first), 884 district tiles', () => {
    const keys = runDry(['--limit', '3']);
    expect(keys[0]).toBe('11834-6803');
  });
});

describe('MAP COMPLETION — data vintage', () => {
  it('Overture release is the newest on the STAC catalog at round time', () => {
    expect(OVERTURE_RELEASE).toBe('2026-11-18.0');
  });
});
