import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearStaticGridCache, loadHeightGrid } from '../src/data/heights';

// Every streamed world chunk asks for the same bundled grid; it must be
// downloaded and decoded once, not once per chunk (the fringe grid is 11 MB).
const bbox = { south: 28.95, west: 80.16, north: 28.98, east: 80.2 };
const entry = { id: 'g', bbox: { south: 28.94, west: 80.15, north: 28.99, east: 80.21 } };
const meta = { ...entry, cell: 2, width: 2, depth: 2 };

function stubFetch() {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith('index.json')) return new Response(JSON.stringify([entry]));
    if (url.endsWith('g.json')) return new Response(JSON.stringify(meta));
    if (url.endsWith('g.bin')) return new Response(new Uint16Array([10, 20, 30, 40]).buffer);
    return new Response('', { status: 404 });
  }));
  return calls;
}

afterEach(() => { vi.unstubAllGlobals(); clearStaticGridCache(); });

describe('bundled height grid cache', () => {
  it('downloads a grid once for repeated and concurrent loads, sharing one copy', async () => {
    const calls = stubFetch();
    const opts = { staticBase: 'https://example.test/heights/' };
    const [a, b] = await Promise.all([loadHeightGrid(bbox, opts), loadHeightGrid(bbox, opts)]);
    const c = await loadHeightGrid(bbox, opts);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(calls.filter((u) => u.endsWith('g.bin'))).toHaveLength(1);
  });

  it("an aborted caller stops waiting but the shared grid still loads for others", async () => {
    stubFetch();
    const ctrl = new AbortController();
    const opts = { staticBase: 'https://example.test/heights/' };
    const first = loadHeightGrid(bbox, { ...opts, signal: ctrl.signal });
    const second = loadHeightGrid(bbox, opts);
    ctrl.abort();
    await expect(first).rejects.toBeTruthy();
    expect(await second).not.toBeNull();
  });
});
