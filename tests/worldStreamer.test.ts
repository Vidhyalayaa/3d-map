import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldStreamer } from '../src/world/WorldStreamer';
import type { BBox, CityData } from '../src/data/types';

const origin = { lat: 28.964, lon: 80.178 };
const data = (bbox: BBox) => ({ bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test' }) as CityData;
const lonFor = (x: number) => origin.lon + x * 800 / (111_320 * Math.cos(origin.lat * Math.PI / 180));
const flush = async () => { for (let i=0;i<8;i++) await Promise.resolve(); };
afterEach(() => vi.useRealTimers());

describe('fixed-world neighborhood streaming', () => {
  it('loads the origin tile first, deduplicates repeated updates and attaches serially', async () => {
    const load = vi.fn(async (bbox: BBox) => data(bbox));
    let attaching = 0, peak = 0;
    const attach = vi.fn(async (_id: string, _data: CityData) => { attaching++; peak = Math.max(peak, attaching); await Promise.resolve(); attaching--; });
    const streamer = new WorldStreamer({ origin, load, attach, detach: vi.fn() });
    streamer.update(origin.lon, origin.lat);
    streamer.update(origin.lon, origin.lat);
    await streamer.ready();
    expect(load).toHaveBeenCalledTimes(9);
    expect(attach.mock.calls[0][0]).toBe('tile/0/0');
    const first = load.mock.calls[0][0];
    expect((first.east + first.west) / 2).toBeCloseTo(origin.lon);
    expect((first.north + first.south) / 2).toBeCloseTo(origin.lat);
    expect(first.north).toBeGreaterThan(first.south);
    expect(peak).toBe(1);
    expect(streamer.counts).toEqual({ loaded: 9, pending: 0 });
    streamer.dispose();
  });

  it('bounds residency, evicts old neighborhoods and retains all currently desired cells', async () => {
    const detach=vi.fn();
    const streamer=new WorldStreamer({origin,maxResident:10,load:async b=>data(b),attach:async()=>{},detach});
    streamer.update(origin.lon,origin.lat); await streamer.ready();
    streamer.update(lonFor(1),origin.lat); await streamer.ready();
    expect(streamer.counts.loaded).toBeLessThanOrEqual(10);
    for(let x=0;x<=2;x++)for(let z=-1;z<=1;z++)expect(streamer.residentIds).toContain(`tile/${x}/${z}`);
    streamer.update(lonFor(10),origin.lat); await streamer.ready();
    expect(streamer.counts.loaded).toBe(9);
    expect(streamer.residentIds).toContain('tile/10/0');
    expect(streamer.residentIds).not.toContain('tile/0/0');
    expect(detach).toHaveBeenCalled();streamer.dispose();
  });

  it('arrivalRadius loads only the drop tile first, then expands the ring once it lands', async () => {
    const resolvers: (() => void)[] = [];
    const load = vi.fn((b: BBox) => new Promise<CityData>((r) => resolvers.push(() => r(data(b)))));
    const streamer = new WorldStreamer({ origin, radius: 1, arrivalRadius: 0, load, attach: async () => {}, detach: vi.fn() });
    streamer.update(origin.lon, origin.lat);
    await flush();
    // Up front only the drop tile is requested, not the whole radius-1 ring.
    expect(load).toHaveBeenCalledTimes(1);
    expect(streamer.counts.pending).toBe(1);
    // Land the drop tile; the ring then grows to the full radius behind it.
    resolvers.shift()!();
    await flush();
    expect(load.mock.calls.length).toBeGreaterThan(1);
    expect(streamer.counts.loaded).toBe(1);
    while (resolvers.length) { resolvers.shift()!(); await flush(); }
    await streamer.ready();
    expect(streamer.counts.loaded).toBe(9);
    streamer.dispose();
  });

  it('skips cells with no accepted centre or corner and limits a deliberately tiny neighborhood', async () => {
    const load=vi.fn(async(b:BBox)=>data(b));
    const streamer=new WorldStreamer({origin,maxResident:1,contains:(lon,lat)=>Math.abs(lon-origin.lon)<.0001&&Math.abs(lat-origin.lat)<.0001,load,attach:async()=>{},detach:()=>{}});
    streamer.update(origin.lon,origin.lat);await streamer.ready();
    expect(load).toHaveBeenCalledTimes(1);expect(streamer.residentIds).toEqual(['tile/0/0']);streamer.dispose();
  });

  it('aborts disposal and ignores a late network result', async () => {
    let resolve!: (d: CityData)=>void;
    let signal!: AbortSignal;
    let bbox!: BBox;
    const attach=vi.fn(async()=>{}),detach=vi.fn();
    const streamer=new WorldStreamer({origin,radius:0,load:(b,s)=>{signal=s;bbox=b;return new Promise(r=>{resolve=r;});},attach,detach});
    streamer.update(origin.lon,origin.lat);const ready=streamer.ready();streamer.dispose();await ready;
    expect(signal.aborted).toBe(true);
    resolve(data(bbox));await flush();
    expect(attach).not.toHaveBeenCalled();expect(streamer.residentIds).toEqual([]);
  });

  it('cleans a late attachment after disposal', async () => {
    let finish!:()=>void;
    const detach=vi.fn();
    const streamer=new WorldStreamer({origin,radius:0,load:async b=>data(b),attach:()=>new Promise<void>(r=>{finish=r;}),detach});
    streamer.update(origin.lon,origin.lat);await flush();streamer.dispose();finish();await flush();
    expect(detach).toHaveBeenCalledWith('tile/0/0');expect(streamer.residentIds).toEqual([]);
  });

  it('reports failures and retries only after the cooldown on a later update', async () => {
    vi.useFakeTimers();vi.setSystemTime(1_000);
    const load=vi.fn(async(b:BBox)=>data(b));load.mockRejectedValueOnce(new Error('offline'));
    const streamer=new WorldStreamer({origin,radius:0,load,attach:async()=>{},detach:()=>{}});
    streamer.update(origin.lon,origin.lat);await streamer.ready();
    expect(streamer.counts.error).toBe('offline');expect(streamer.counts.pending).toBe(0);
    streamer.update(origin.lon,origin.lat);await streamer.ready();expect(load).toHaveBeenCalledTimes(1);
    vi.setSystemTime(31_001);streamer.update(origin.lon,origin.lat);await streamer.ready();
    expect(load).toHaveBeenCalledTimes(2);expect(streamer.counts).toEqual({loaded:1,pending:0});streamer.dispose();
  });
});
