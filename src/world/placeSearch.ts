import type { BBox, PointOfInterest } from '../data/types';
import { metersPerDegLat, metersPerDegLon } from '../geo/projection';
import type { Place } from '../services/geocode';

export interface WorldPlaceSearchOptions {
  bbox: BBox;
  contains: (lon: number, lat: number) => boolean;
  local: PointOfInterest[];
  signal?: AbortSignal;
}

const DAY = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; places: Place[] }>();
let nextRemoteStart = 0;
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en').trim().replace(/\s+/g, ' ');
const aborted = () => new DOMException('Search cancelled', 'AbortError');

function checkAbort(signal?: AbortSignal) { if (signal?.aborted) throw aborted(); }
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  checkAbort(signal);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); reject(aborted()); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, ms);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

function inWorld(lon: number, lat: number, options: WorldPlaceSearchOptions): boolean {
  const b = options.bbox;
  return Number.isFinite(lon) && Number.isFinite(lat) && lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north && options.contains(lon, lat);
}

function dedupe(places: Place[]): Place[] {
  const out: Place[] = [];
  for (const p of places) {
    const key = fold(p.name.split(',')[0]);
    if (!out.some(q => fold(q.name.split(',')[0]) === key && Math.hypot((q.lon - p.lon) * metersPerDegLon(p.lat), (q.lat - p.lat) * metersPerDegLat(p.lat)) < 50)) out.push(p);
  }
  return out.slice(0, 20);
}

/** Runtime meta allows changing providers without rebuilding. Empty value means local search only. */
function endpoint(): string {
  const configured = typeof document === 'undefined' ? null : document.querySelector<HTMLMetaElement>('meta[name="place-search-endpoint"]');
  return configured ? configured.content : (import.meta.env.VITE_PLACE_SEARCH_URL as string | undefined) ?? 'https://nominatim.openstreetmap.org/search';
}

interface SearchRow { display_name?: string; name?: string; namedetails?: Record<string, string>; lat: string; lon: string; boundingbox?: string[] }

/**
 * Call on explicit submit, never on keystrokes: public Nominatim forbids autocomplete.
 * Policy: https://operations.osmfoundation.org/policies/nominatim/
 * Remote requests are cached and start at least 1.1 seconds apart; browser Referer identifies the app.
 */
export async function searchWorldPlaces(query: string, options: WorldPlaceSearchOptions): Promise<Place[]> {
  checkAbort(options.signal);
  const q = query.trim();
  if (q.length < 2) return [];
  const coordinates = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q);
  if (coordinates) {
    const lat = Number(coordinates[1]), lon = Number(coordinates[2]);
    return inWorld(lon, lat, options) ? [{ name: `Pinned location, ${lat.toFixed(5)}, ${lon.toFixed(5)}`, lat, lon }] : [];
  }
  const needle = fold(q);
  const local = options.local.filter(p => fold(p.name).includes(needle) && inWorld(p.pos[0], p.pos[1], options))
    .sort((a, b) => Number(fold(b.name).startsWith(needle)) - Number(fold(a.name).startsWith(needle)) || a.name.localeCompare(b.name, 'en'))
    .map(p => ({ name: p.name, lon: p.pos[0], lat: p.pos[1] }));
  const provider = endpoint();
  if (!provider) return dedupe(local);
  const b = options.bbox;
  const key = `${provider}|${needle}|${b.west},${b.north},${b.east},${b.south}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return dedupe([...hit.places.filter(p => inWorld(p.lon, p.lat, options)), ...local]);
  const url = new URL(provider);
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '15');
  url.searchParams.set('viewbox', `${b.west},${b.north},${b.east},${b.south}`);
  url.searchParams.set('bounded', '1');
  url.searchParams.set('countrycodes', 'np');
  url.searchParams.set('accept-language', 'en');
  url.searchParams.set('namedetails', '1');
  try {
    const start = Math.max(Date.now(), nextRemoteStart);
    nextRemoteStart = start + 1100;
    await wait(start - Date.now(), options.signal);
    checkAbort(options.signal);
    const response = await fetch(url, { signal: options.signal });
    if (!response.ok) throw new Error(`Place search unavailable (HTTP ${response.status})`);
    const rows = await response.json() as SearchRow[];
    if (!Array.isArray(rows)) throw new Error('Place search returned an invalid response');
    const remote: Place[] = [];
    for (const row of rows) {
      const lat = Number(row.lat), lon = Number(row.lon);
      if (!inWorld(lon, lat, options)) continue;
      const display = row.display_name ?? row.name ?? '';
      const name = row.namedetails?.['name:en'] ?? row.namedetails?.['name:latin'] ?? row.namedetails?.name ?? row.name ?? display.split(',')[0];
      if (!name) continue;
      const qualifier = display.includes(',') ? display.slice(display.indexOf(',') + 1).trim() : '';
      const bounds = row.boundingbox?.map(Number);
      remote.push({ name: qualifier ? `${name}, ${qualifier}` : name, lat, lon, ...(bounds?.length === 4 && bounds.every(Number.isFinite) ? { bbox: bounds as Place['bbox'] } : {}) });
    }
    checkAbort(options.signal);
    cache.set(key, { at: Date.now(), places: remote });
    if (cache.size > 256) cache.delete(cache.keys().next().value!);
    return dedupe([...remote, ...local]);
  } catch (error) {
    if (options.signal?.aborted || (error as Error).name === 'AbortError') throw aborted();
    if (local.length) return dedupe(local);
    throw error;
  }
}
