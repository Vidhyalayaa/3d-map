import { buildingFromOsm, parseNumber } from './buildings';
import { pointInRing } from '../geo/projection';
import { joinRings, openRing } from './rings';

export { FACADE_COLORS, ROOF_COLORS, normalizeColor, parseNumber } from './buildings';
import type {
  AreaFeature,
  BBox,
  CityData,
  LngLat,
  Polygon,
  PointOfInterest,
  RoadClass,
  Waterway,
} from './types';

/** Public Overpass mirrors, tried in order. */
export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

export function buildOverpassQuery(b: BBox): string {
  const bb = `${b.south},${b.west},${b.north},${b.east}`;
  return `[out:json][timeout:25];
(
  way["building"](${bb});
  way["building:part"](${bb});
  relation["building"]["type"="multipolygon"](${bb});
  way["highway"](${bb});
  way["railway"~"^(rail|subway|light_rail|tram|monorail|narrow_gauge)$"](${bb});
  way["natural"="water"](${bb});
  relation["natural"="water"](${bb});
  way["waterway"~"^(river|canal|stream|drain|ditch|riverbank)$"](${bb});
  way["landuse"~"^(grass|forest|recreation_ground|meadow|village_green|cemetery)$"](${bb});
  relation["landuse"="forest"](${bb});
  way["natural"~"^(wood|scrub|sand|beach|wetland|grassland)$"](${bb});
  relation["natural"~"^(wetland|grassland)$"](${bb});
  relation["landuse"~"^(meadow|grass)$"](${bb});
  relation["natural"="wood"](${bb});
  way["landuse"~"^(farmland|orchard|vineyard|plant_nursery|aquaculture)$"](${bb});
  way["aeroway"~"^(runway|airstrip|taxiway)$"](${bb});
  way["leisure"~"^(park|garden|pitch|playground)$"](${bb});
  relation["leisure"="park"](${bb});
  way["leisure"="nature_reserve"](${bb});
  relation["leisure"="nature_reserve"](${bb});
  way["boundary"="protected_area"](${bb});
  relation["boundary"="protected_area"](${bb});
  node["tourism"~"^(attraction|museum|viewpoint)$"]["name"](${bb});
  way["tourism"~"^(attraction|museum|viewpoint)$"]["name"](${bb});
  node["office"="government"]["name"](${bb});
  way["office"="government"]["name"](${bb});
  node["man_made"="tower"](${bb});
  way["man_made"="tower"](${bb});
  node["barrier"="gate"](${bb});
  way["amenity"="parking"](${bb});
  node["natural"="tree"](${bb});
  node["amenity"~"^(place_of_worship|hospital|university|marketplace)$"]["name"](${bb});
  way["amenity"~"^(place_of_worship|hospital|university|marketplace)$"]["name"](${bb});
  node["amenity"~"^(fuel|school|college|bus_station|charging_station)$"]["name"](${bb});
  way["amenity"~"^(fuel|school|college|bus_station|charging_station)$"]["name"](${bb});
  node["public_transport"="station"]["name"](${bb});
  way["public_transport"="station"]["name"](${bb});
  way["barrier"~"^(wall|fence)$"](${bb});
  node["power"="tower"](${bb});
  way["power"="line"](${bb});
);
out geom qt;`;
}

interface OsmGeomPoint {
  lat: number;
  lon: number;
}
interface OsmMember {
  type: string;
  role: string;
  geometry?: OsmGeomPoint[];
}
interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: OsmGeomPoint[];
  members?: OsmMember[];
}
export interface OverpassResponse {
  elements: OsmElement[];
}

export interface OverpassProgress {
  endpoint: string;
  bytes: number;
  /** Seconds until a query slot frees up, when the server is rate limiting us. */
  waitSeconds?: number;
}

/** Reads a fetch body while reporting received bytes (Overpass sends no Content-Length). */
export async function readTextWithProgress(res: Response, onBytes: (n: number) => void): Promise<string> {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    text += decoder.decode(value, { stream: true });
    onBytes(n);
  }
  return text + decoder.decode();
}

/**
 * Parses Overpass `/api/status`: returns 0 when a slot is free, the wait in seconds when
 * rate limited, or null when the status cannot be read.
 */
export function parseOverpassStatus(text: string): number | null {
  const free = /(\d+) slots? available now/.exec(text);
  if (free && Number(free[1]) > 0) return 0;
  const waits = [...text.matchAll(/in (\d+) seconds/g)].map((m) => Number(m[1]));
  return waits.length ? Math.min(...waits) : null;
}

async function overpassWait(endpoint: string, signal?: AbortSignal): Promise<number | null> {
  try {
    const res = await fetch(endpoint.replace(/interpreter$/, 'status'), { signal });
    return res.ok ? parseOverpassStatus(await res.text()) : null;
  } catch {
    return null;
  }
}

/** Fetches raw Overpass JSON text, trying mirrors in order and respecting rate limits (#9). */
/** Per-mirror limits: public Overpass servers under load often accept a request and then stall. */
export const OVERPASS_LIMITS = { statusMs: 4000, firstByteMs: 10000, stallMs: 10000 };

/** AbortController that also aborts when `parent` aborts or after `ms`. */
export function linkedAbort(parent: AbortSignal | undefined, ms?: number): { ctrl: AbortController; clear: () => void } {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(parent?.reason);
  if (parent?.aborted) ctrl.abort(parent.reason);
  parent?.addEventListener('abort', onAbort);
  const t = ms ? setTimeout(() => ctrl.abort(new DOMException('Timeout', 'TimeoutError')), ms) : undefined;
  return {
    ctrl,
    clear: () => {
      if (t) clearTimeout(t);
      parent?.removeEventListener('abort', onAbort);
    },
  };
}

/** Fetches raw Overpass JSON text, trying mirrors in order and respecting rate limits (#9). */
export async function fetchOverpassText(
  bbox: BBox,
  signal?: AbortSignal,
  onProgress?: (p: OverpassProgress) => void,
): Promise<string> {
  const body = 'data=' + encodeURIComponent(buildOverpassQuery(bbox));
  let lastErr: unknown;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const host = new URL(endpoint).host;
    const req = linkedAbort(signal);
    try {
      const status = linkedAbort(signal, OVERPASS_LIMITS.statusMs);
      const wait = await overpassWait(endpoint, status.ctrl.signal);
      status.clear();
      if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
      if (wait && wait > 0) {
        onProgress?.({ endpoint, bytes: 0, waitSeconds: wait });
  if (wait > 20) throw new Error(`${host}: rate limited, wait ${wait} s`);
        await sleep(wait * 1000, signal);
      }
      onProgress?.({ endpoint, bytes: 0 });
      // Abort when the server neither answers nor sends data for a while; then try the next mirror.
      let timer = setTimeout(() => req.ctrl.abort(new DOMException('Timeout', 'TimeoutError')), OVERPASS_LIMITS.firstByteMs);
      const bump = () => {
        clearTimeout(timer);
        timer = setTimeout(() => req.ctrl.abort(new DOMException('Timeout', 'TimeoutError')), OVERPASS_LIMITS.stallMs);
      };
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          body,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          signal: req.ctrl.signal,
        });
        if (!res.ok) throw new Error(`${host}: HTTP ${res.status}`);
        bump();
        return await readTextWithProgress(res, (bytes) => {
          bump();
          onProgress?.({ endpoint, bytes });
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = req.ctrl.signal.aborted ? new Error(`${host}: no response`) : e;
    } finally {
      req.clear();
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Overpass request failed');
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

/** Tags the parser reads; everything else is dropped before caching (~40–60% smaller). */
const KEPT_TAGS = new Set([
  'building', 'building:part', 'building:levels', 'building:min_level', 'building:height', 'height', 'min_height',
  'roof:shape', 'roof:height', 'roof:levels', 'roof:colour', 'roof:material', 'roof:direction', 'roof:orientation',
  'building:colour', 'building:material', 'name', 'amenity', 'religion', 'highway', 'lanes', 'width', 'oneway',
  'junction', 'layer', 'bridge', 'tunnel', 'area', 'railway', 'waterway', 'natural', 'landuse', 'leisure', 'shop', 'surface',
  'public_transport', 'aeroway', 'intermittent', 'barrier', 'power',
  // ROUND 149: boundary/protect_class/tourism (R148) plus office/man_made/
  // tower:type/leaf_type/species/genus (R149) must survive slimming, which
  // runs before parse in the loader — without them the POI/sal parse below
  // never saw the tags on the cached path.
  'boundary', 'protect_class', 'tourism', 'office', 'man_made', 'tower:type',
  'leaf_type', 'species', 'genus', 'wetland', 'water', // ROUND 150 habitat subtypes
  'addr:housenumber', 'addr:street', 'addr:district', 'addr:city',
]);

export function slimOverpass(data: OverpassResponse): OverpassResponse {
  return {
    elements: data.elements.map((el) => {
      const tags: Record<string, string> = {};
      for (const [k, v] of Object.entries(el.tags ?? {})) if (KEPT_TAGS.has(k)) tags[k] = v;
      return { ...el, tags };
    }),
  };
}

const toLL = (g: OsmGeomPoint[]): LngLat[] => g.map((p) => [p.lon, p.lat]);

function isClosed(g?: OsmGeomPoint[]): boolean {
  if (!g || g.length < 4) return false;
  const a = g[0];
  const b = g[g.length - 1];
  return a.lat === b.lat && a.lon === b.lon;
}

function polygonsOf(el: OsmElement): Polygon[] {
  if (el.type === 'way') {
    return isClosed(el.geometry) ? [[openRing(toLL(el.geometry!))]] : [];
  }
  if (el.type === 'relation' && el.members) {
    const outer = joinRings(
      el.members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => toLL(m.geometry!)),
    );
    const inner = joinRings(
      el.members.filter((m) => m.type === 'way' && m.role === 'inner' && m.geometry).map((m) => toLL(m.geometry!)),
    );
    // Holes are attached to the first outer ring; good enough for typical park / lake relations.
    return outer.map((o, i) => (i === 0 ? [o, ...inner] : [o]));
  }
  return [];
}

function roadClassOf(hw: string): RoadClass | null {
  switch (hw) {
    case 'motorway':
    case 'trunk':
    case 'motorway_link':
    case 'trunk_link':
      return 'motorway';
    case 'primary':
    case 'primary_link':
      return 'primary';
    case 'secondary':
    case 'secondary_link':
      return 'secondary';
    case 'tertiary':
    case 'tertiary_link':
      return 'tertiary';
    case 'residential':
    case 'unclassified':
    case 'living_street':
    case 'road':
      return 'residential';
    case 'service':
      return 'service';
    case 'footway':
    case 'pedestrian':
    case 'path':
    case 'cycleway':
    case 'steps':
    // Farm/field tracks and bridleways are real dirt routes (paddy bunds, forest
    // fire lines) — render them as narrow paths instead of dropping them.
    case 'track':
    case 'bridleway':
    // Completeness Round: a ford is the real at-grade water crossing of a
    // road, and a road under construction exists on the ground as a dirt
    // track — both render as narrow paths instead of leaving a gap.
    case 'ford':
    case 'construction':
      return 'path';
    // Completeness Round: bus-only carriageways are real paved roads.
    case 'busway':
      return 'service';
    default:
      return null;
  }
}

const DEFAULT_LANES: Record<RoadClass, number> = {
  motorway: 4, primary: 4, secondary: 2, tertiary: 2, residential: 2, service: 1, path: 1,
};
const LANE_W: Record<RoadClass, number> = {
  motorway: 3.5, primary: 3.4, secondary: 3.3, tertiary: 3.2, residential: 2.8, service: 2.8, path: 2,
};

/** Amenity kinds fetched as named service POIs (anchors for street-level detail). */
const SERVICE_POI_KINDS = new Set(['fuel', 'school', 'college', 'bus_station', 'charging_station']);

export function parseOverpass(bbox: BBox, data: OverpassResponse): CityData {
  const out: CityData = {
    bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [],
    barriers: [], powerTowers: [], powerLines: [],
    source: 'OpenStreetMap',
  };
  const poiSeen = new Set<string>();

  for (const el of data.elements) {
    const t = el.tags ?? {};
    const id = `${el.type}/${el.id}`;

    if (el.type === 'node') {
      if (el.lat == null || el.lon == null) continue;
      if (t['natural'] === 'tree') out.trees.push([el.lon, el.lat]);
      // Realism Round 5: mapped transmission towers are real landmarks.
      else if (t['power'] === 'tower') out.powerTowers!.push([el.lon, el.lat]);
      // ROUND 149 Suklaphata-2: park gate / HQ / watchtower anchors at
      // their OSM positions only (Majhgaun gate exact coords UNVERIFIED
      // in sources — never hardcoded; an unnamed gate/tower gets no
      // invented label and is dropped, like every other unnamed POI).
      else if (t['name'] && (t['barrier'] === 'gate' || t['man_made'] === 'tower' || t['office'] === 'government')) {
        const kind = t['barrier'] === 'gate' ? 'gate'
          : t['man_made'] === 'tower'
            ? (t['tower:type'] === 'observation' || /watch|observation/i.test(t['name']) ? 'watchtower' : 'tower')
            : 'government_office';
        addPoi(out.pois, poiSeen, { id, pos: [el.lon, el.lat], name: t['name'], kind });
      }
      else if (t['name']) addPoi(out.pois, poiSeen, { id, pos: [el.lon, el.lat], name: t['name'], kind: t['amenity'] ?? t['tourism'] ?? (t['public_transport'] === 'station' ? 'bus_station' : '') });
      continue;
    }

    const isPart = !!t['building:part'] && t['building:part'] !== 'no';
    if ((t['building'] && t['building'] !== 'no') || isPart) {
      for (const polygon of polygonsOf(el)) out.buildings.push(buildingFromOsm(id, polygon, t, isPart));
      if (t['name'] && (t['amenity'] || t['office'] === 'government') && !isPart) {
        const p = polygonsOf(el)[0]?.[0];
        if (p) addPoi(out.pois, poiSeen, { id, pos: centroid(p), name: t['name'], kind: t['amenity'] ?? 'government_office' });
      }
      continue;
    }

    if (t['highway'] && el.type === 'way' && el.geometry) {
      // Completeness Round: pedestrian/road areas (market squares, paved
      // forecourts) are real ground surfaces — render as plaza polygons
      // instead of dropping them.
      if (t['area'] === 'yes') {
        for (const polygon of polygonsOf(el)) out.areas.push({ id, polygon, kind: 'plaza' });
        continue;
      }
      const cls = roadClassOf(t['highway']);
      if (!cls) continue;
      const lanes = Math.max(1, Math.round(parseNumber(t['lanes']) ?? DEFAULT_LANES[cls]));
      const width = parseNumber(t['width']) ?? lanes * LANE_W[cls] + (cls === 'path' ? 0 : 1);
      out.roads.push({
        id,
        line: toLL(el.geometry),
        cls,
        lanes,
        width: Math.min(Math.max(width, 1.5), 40),
        oneway: t['oneway'] === 'yes' || t['junction'] === 'roundabout' || cls === 'motorway',
        layer: parseNumber(t['layer']) ?? 0,
        bridge: !!t['bridge'] && t['bridge'] !== 'no',
        tunnel: !!t['tunnel'] && t['tunnel'] !== 'no',
        name: t['name'],
        // ROUND 149 firebreak-track audit: highway=track/bridleway is an
        // unpaved route by OSM definition (park fire lines, forest
        // tracks), but untagged ones fell through roadSurfaceKind to
        // 'asphalt', losing dirt shoulders/dust in the road shader.
        // Default the surface tag; an explicit OSM surface always wins.
        surface: t['surface'] ?? (t['highway'] === 'track' || t['highway'] === 'bridleway' ? 'dirt' : undefined),
      });
      continue;
    }

    if (t['railway'] && el.type === 'way' && el.geometry) {
      out.rails.push({
        id,
        line: toLL(el.geometry),
        kind: t['railway'],
        layer: parseNumber(t['layer']) ?? 0,
        bridge: !!t['bridge'] && t['bridge'] !== 'no',
        tunnel: !!t['tunnel'] && t['tunnel'] !== 'no',
      });
      continue;
    }

    if (t['waterway'] && el.type === 'way' && el.geometry) {
      if (t['waterway'] === 'riverbank') {
        for (const polygon of polygonsOf(el)) out.areas.push({ id, polygon, kind: 'water' });
      } else if (!t['tunnel']) {
        const w = parseNumber(t['width']) ?? ({ river: 25, canal: 12, stream: 4, drain: 3, ditch: 3 }[t['waterway']] ?? 4);
        // Realism Round 4: a mapped intermittent channel is dry most of the
        // year — carry the tag so the renderer draws a dry bed, not water.
        out.waterways.push({ id, line: toLL(el.geometry), width: w, intermittent: t['intermittent'] === 'yes' || undefined } satisfies Waterway);
      }
      continue;
    }

    if (t['aeroway'] && el.type === 'way' && el.geometry) {
      const polys = polygonsOf(el);
      if (polys.length) {
        for (const polygon of polys) out.areas.push({ id, polygon, kind: 'plaza' });
      } else {
        // Runway / airstrip mapped as a centreline: a wide dirt strip (paths carry no traffic).
        out.roads.push({
          id,
          line: toLL(el.geometry),
          cls: 'path',
          lanes: 1,
          width: Math.min(Math.max(parseNumber(t['width']) ?? 30, 8), 60),
          oneway: false,
          layer: 0,
          bridge: false,
          tunnel: false,
          name: t['name'],
          surface: 'dirt',
        });
      }
      continue;
    }

    // Realism Round 5: mapped compound walls/fences and transmission lines
    // are real, visible objects that every pipeline used to drop.
    if ((t['barrier'] === 'wall' || t['barrier'] === 'fence') && el.type === 'way' && el.geometry) {
      out.barriers!.push({ id, line: toLL(el.geometry), kind: t['barrier'] });
      continue;
    }
    if (t['power'] === 'line' && el.type === 'way' && el.geometry) {
      out.powerLines!.push({ id, line: toLL(el.geometry) });
      continue;
    }

    // Named service POIs (fuel, schools, bus stations, chargers) mapped as grounds
    // polygons: a point anchor for street-level detail. (Nodes are handled above;
    // named amenity buildings already became POIs in the building branch.)
    const poiKind = t['amenity'] ?? (t['public_transport'] === 'station' ? 'bus_station' : undefined);
    if (poiKind && SERVICE_POI_KINDS.has(poiKind) && t['name']) {
      const p = polygonsOf(el)[0]?.[0] ?? (el.geometry ? toLL(el.geometry) : undefined);
      if (p?.length) addPoi(out.pois, poiSeen, { id, pos: centroid(p), name: t['name'], kind: poiKind });
      continue;
    }

    // ROUND 148 Suklaphata-1: protected areas (Shuklaphanta NP is
    // boundary=protected_area / leisure=nature_reserve in OSM) were
    // never fetched, so loading the park showed anonymous green
    // with no name/label/search anchor. The boundary polygon is
    // NOT filled (305 km2 of park-green would bury the real
    // grassland/forest/water inside); a named POI at its centroid
    // carries label + search. Elements that also carry a real
    // land-cover tag fall through and render as that cover.
    const isProtected = t['leisure'] === 'nature_reserve' || t['boundary'] === 'protected_area';
    // ROUND 150: retain the boundary polygon itself as habitat-layer
    // data (APPROXIMATION community geometry, never filled, never a
    // surveyed gazette line) even when a land-cover tag also renders.
    if (isProtected) {
      for (const polygon of polygonsOf(el)) {
        (out.protectedAreas ??= []).push({ id, name: t['name'], protectClass: t['protect_class'], polygon });
      }
    }
    if (isProtected && !t['landuse'] && !t['natural']) {
      if (t['name']) {
        const ring = polygonsOf(el)[0]?.[0] ?? (el.geometry ? toLL(el.geometry) : undefined);
        if (ring?.length) {
          const kind = /national park/i.test(t['name']) || t['protect_class'] === '2'
            ? 'national_park' : 'nature_reserve';
          addPoi(out.pois, poiSeen, { id, pos: centroid(ring), name: t['name'], kind });
        }
      }
      continue;
    }
    // ROUND 148: named tourism anchors (park museum/viewpoints/
    // attractions where OSM maps them) as labelled POIs.
    if (t['tourism'] && ['attraction', 'museum', 'viewpoint'].includes(t['tourism']) && t['name']) {
      const ring = polygonsOf(el)[0]?.[0] ?? (el.geometry ? toLL(el.geometry) : undefined);
      if (ring?.length) addPoi(out.pois, poiSeen, { id, pos: centroid(ring), name: t['name'], kind: t['tourism'] });
      continue;
    }
    // ROUND 149: named government-office / tower / gate ways (HQ grounds,
    // watchtower footprint) as POIs at their OSM centroid. Land-cover
    // tags fall through and render as that cover, as in R148.
    if (t['name'] && !t['landuse'] && !t['natural']
      && (t['office'] === 'government' || t['man_made'] === 'tower' || t['barrier'] === 'gate')) {
      const ring = polygonsOf(el)[0]?.[0] ?? (el.geometry ? toLL(el.geometry) : undefined);
      if (ring?.length) {
        const kind = t['barrier'] === 'gate' ? 'gate'
          : t['man_made'] === 'tower'
            ? (t['tower:type'] === 'observation' || /watch|observation/i.test(t['name']) ? 'watchtower' : 'tower')
            : 'government_office';
        addPoi(out.pois, poiSeen, { id, pos: centroid(ring), name: t['name'], kind });
      }
      continue;
    }

    let kind: AreaFeature['kind'] | null = null;
    let sub: string | undefined;
    if (t['natural'] === 'water' || t['landuse'] === 'aquaculture') {
      kind = 'water';
      // AREA-010: keep fish-pond identity where tagged.
      if (t['landuse'] === 'aquaculture') sub = 'aquaculture';
      // ROUND 150: tal/lake identity only from OSM water tag or the
      // mapped name (Rani Tal etc.); unnamed water stays generic.
      else if (t['water'] === 'lake' || /\btal\b|lake/i.test(t['name'] ?? '')) sub = 'tal';
    }
    else if (t['leisure'] === 'park' || t['leisure'] === 'garden' || t['landuse'] === 'recreation_ground' || t['landuse'] === 'village_green') kind = 'park';
    // Completeness Round: natural=wood is the same tree cover as
    // landuse=forest (jungle polygons in Kanchanpur use both tags, often
    // as multipolygon relations); scrub and wetland are vegetated ground;
    // sand/beach are the mapped river bars.
    else if (t['landuse'] === 'forest' || t['natural'] === 'wood') {
      kind = 'forest';
      // ROUND 149 sal-forest sub: ONLY where OSM tags say so (species/
      // genus Shorea, or sal in the mapped name). leaf_type=broadleaved
      // alone is generic Terai forest, never promoted to sal.
      const salTag = `${t['species'] ?? ''} ${t['genus'] ?? ''} ${t['name'] ?? ''}`;
      if (/shorea|\bsal\b/i.test(salTag)) sub = 'sal-forest';
      // ROUND 150 riverine forest: ONLY where tags name the verified
      // riverine dominants khair (Acacia catechu) / sissoo (Dalbergia
      // sissoo); generic forest is never promoted by proximity guess.
      else if (/acacia|dalbergia|khair|sissoo/i.test(salTag)) sub = 'riverine-forest';
    }
    else if (t['natural'] === 'sand' || t['natural'] === 'beach') kind = 'sand';
    // Realism Round 4: keep the finer source class — scrub, wetland, meadow
    // and cemetery are not lawn grass, and orchards/vineyards are plantations
    // (no paddy bunds), not crop fields. The renderer keys on `sub`.
    else if (t['natural'] === 'scrub') { kind = 'grass'; sub = 'scrub'; }
    else if (t['natural'] === 'wetland') {
      kind = 'grass';
      // ROUND 150: keep OSM wetland subtype (marsh/reedbed/swamp...)
      // as habitat class; untagged stays plain wetland.
      const wt = (t['wetland'] ?? '').toLowerCase();
      sub = ['marsh', 'reedbed', 'swamp', 'wet_meadow', 'bog', 'fen'].includes(wt) ? `wetland-${wt}` : 'wetland';
    }
    // ROUND 150: natural=grassland (the other phanta tag) was never
    // fetched; distinct sub so habitat layer separates it from meadow.
    else if (t['natural'] === 'grassland') { kind = 'grass'; sub = 'grassland'; }
    else if (t['landuse'] === 'grass' || t['landuse'] === 'meadow' || t['landuse'] === 'cemetery' || t['leisure'] === 'pitch' || t['leisure'] === 'playground') {
      kind = 'grass';
      if (t['leisure'] === 'pitch') sub = 'pitch';
      else if (t['landuse'] === 'meadow') sub = 'meadow';
      else if (t['landuse'] === 'cemetery') sub = 'cemetery';
    } else if (t['landuse'] === 'farmland' || t['landuse'] === 'orchard' || t['landuse'] === 'vineyard' || t['landuse'] === 'plant_nursery') {
      kind = 'field';
      if (t['landuse'] === 'orchard' || t['landuse'] === 'plant_nursery') sub = 'orchard';
      else if (t['landuse'] === 'vineyard') sub = 'vineyard';
    }
    else if (t['amenity'] === 'parking') kind = 'parking';
    if (kind) {
      for (const polygon of polygonsOf(el)) out.areas.push({ id, polygon, kind, sub });
      if (t['name'] && t['amenity']) {
        const p = polygonsOf(el)[0]?.[0];
        if (p) addPoi(out.pois, poiSeen, { id, pos: centroid(p), name: t['name'], kind: t['amenity'] });
      }
      // ROUND 150: named tal/lake gets label+search anchor at its OSM
      // centroid (only where OSM maps+names it; nothing pinned by us).
      if (t['name'] && kind === 'water' && sub === 'tal') {
        const p = polygonsOf(el)[0]?.[0];
        if (p) addPoi(out.pois, poiSeen, { id, pos: centroid(p), name: t['name'], kind: 'lake' });
      }
    }
  }
  out.buildings = dropOutlinesWithParts(out.buildings);
  return out;
}

/**
 * Simple 3D Buildings: when a building outline contains building:part features, the parts
 * describe the volume and the outline itself must not be drawn.
 */
export function dropOutlinesWithParts<T extends { polygon: LngLat[][]; isPart?: boolean }>(list: T[]): T[] {
  const parts = list.filter((b) => b.isPart);
  if (!parts.length) return list;
  const centroids = parts.map((p) => centroid(p.polygon[0]));
  return list.filter((b) => {
    if (b.isPart) return true;
    const ring = b.polygon[0].map((p) => [p[0], p[1]] as [number, number]);
    return !centroids.some(([x, y]) => pointInRing(x, y, ring));
  });
}

function addPoi(list: PointOfInterest[], seen: Set<string>, p: PointOfInterest) {
  if (seen.has(p.name)) return;
  seen.add(p.name);
  list.push(p);
}

/** Area-weighted polygon centroid (shoelace); falls back to the vertex average for degenerate rings. */
export function centroid(ring: LngLat[]): LngLat {
  // Compute relative to the first vertex: in absolute lon/lat the shoelace
  // sums cancel ~6 orders of magnitude and float64 error swamps the result.
  const [ox, oy] = ring[0];
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xj = ring[j][0] - ox, yj = ring[j][1] - oy;
    const xi = ring[i][0] - ox, yi = ring[i][1] - oy;
    const cross = xj * yi - xi * yj;
    a += cross;
    cx += (xj + xi) * cross;
    cy += (yj + yi) * cross;
  }
  if (Math.abs(a) < 1e-15) {
    let x = 0, y = 0;
    for (const p of ring) { x += p[0]; y += p[1]; }
    return [x / ring.length, y / ring.length];
  }
  return [ox + cx / (3 * a), oy + cy / (3 * a)];
}
