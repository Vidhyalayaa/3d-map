import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { fetchTileBytes, overtureUrl, tileRange } from './overture';
import type { AreaFeature, Barrier, BBox, LngLat, Polygon, PowerLine, Rail, Road, RoadClass, Waterway } from './types';

/**
 * Streets, rail, water, parks and trees from Overture's transportation and base themes.
 * Used when Overpass is unavailable (rate limited, offline, blocked) so a model still has
 * its street network; Overture's road data is itself derived from OpenStreetMap.
 */
export interface OvertureContext {
  roads: Road[];
  rails: Rail[];
  areas: AreaFeature[];
  waterways: Waterway[];
  trees: LngLat[];
  /** Realism Round 5: mapped infrastructure (walls/fences, power towers/lines). */
  barriers: Barrier[];
  powerTowers: LngLat[];
  powerLines: PowerLine[];
}

/**
 * Realism Round 5: which Overture `infrastructure` features become scene
 * data. The layer (61 features in the town-centre tile, measured live)
 * mixes renderable real objects with POI-ish points other pipelines own:
 * walls/fences and the transmission network are real, visible and were
 * dropped by everybody; bridges belong to the road pipeline, bus stops /
 * ATMs / chargers to the POI pipeline, weirs to water. Pure + exported
 * for tests, following the R4 mapping-helper pattern.
 */
export type InfraKind = 'wall' | 'fence' | 'tower' | 'line';
export function infraKindOf(subtype: string, cls: string): InfraKind | null {
  if (subtype === 'barrier' && cls === 'wall') return 'wall';
  if (subtype === 'barrier' && cls === 'fence') return 'fence';
  if (subtype === 'power' && cls === 'power_tower') return 'tower';
  if (subtype === 'power' && cls === 'power_line') return 'line';
  return null;
}

const ROAD_CLASS: Record<string, RoadClass | null> = {
  motorway: 'motorway', trunk: 'motorway', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary',
  residential: 'residential', living_street: 'residential', unclassified: 'residential', unknown: 'residential',
  service: 'service', footway: 'path', pedestrian: 'path', steps: 'path', path: 'path', cycleway: 'path',
  // Farm/field tracks are real dirt routes (paddy bunds, fire lines) — keep them as paths.
  track: 'path', bridleway: 'path',
  // Completeness Round: a road under construction exists on the ground as
  // a dirt track — keep it as a path instead of dropping the segment.
  construction: 'path',
};
const DEFAULT_LANES: Record<RoadClass, number> = { motorway: 4, primary: 4, secondary: 2, tertiary: 2, residential: 2, service: 1, path: 1 };
const LANE_W: Record<RoadClass, number> = { motorway: 3.5, primary: 3.4, secondary: 3.3, tertiary: 3.2, residential: 2.8, service: 2.8, path: 2 };
const WATERWAY_W: Record<string, number> = { river: 25, canal: 10, drain: 4, ditch: 3, stream: 4 };

type Ranged = { values?: string[]; value?: number; between?: [number, number] };

function parseList(v: unknown): Ranged[] {
  if (typeof v !== 'string') return [];
  try {
    const r = JSON.parse(v);
    return Array.isArray(r) ? r : [];
  } catch {
    return [];
  }
}


function lines(f: VectorTileFeature, x: number, y: number, z: number): LngLat[][] {
  const g = f.toGeoJSON(x, y, z).geometry;
  if (g.type === 'LineString') return [g.coordinates as LngLat[]];
  if (g.type === 'MultiLineString') return g.coordinates as LngLat[][];
  return [];
}

function polygons(f: VectorTileFeature, x: number, y: number, z: number): Polygon[] {
  const g = f.toGeoJSON(x, y, z).geometry;
  const ring = (r: number[][]) => r.slice(0, -1).map((p) => [p[0], p[1]] as LngLat);
  if (g.type === 'Polygon') return [g.coordinates.map(ring)];
  if (g.type === 'MultiPolygon') return g.coordinates.map((p) => p.map(ring));
  return [];
}

const covers = (r: Ranged, at: number) => !r.between || (at >= r.between[0] && at <= r.between[1]);

/**
 * Road(s) for one Overture segment. Bridge, tunnel and level rules often apply to part of a
 * segment only (`between` as length fractions), so the line is cut at those fractions and each
 * piece gets the flags that hold at its middle (#25).
 */
export function roadsFromSegment(props: Record<string, unknown>, line: LngLat[], id: string): Road[] {
  const cls = ROAD_CLASS[String(props['class'] ?? 'unknown')];
  if (!cls) return [];
  const sub = String(props['subclass'] ?? '');
  if (sub === 'sidewalk' || sub === 'crosswalk') return []; // drawn as part of the carriageway
  const flags = parseList(props['road_flags']).filter((r) => r.values?.includes('is_bridge') || r.values?.includes('is_tunnel'));
  const levels = parseList(props['level_rules']);
  const cuts = [...new Set([...flags, ...levels].flatMap((r) => r.between ?? []).filter((f) => f > 0.01 && f < 0.99))].sort((a, b) => a - b);
  const widthRule = parseList(props['width_rules']).find((r) => !r.between && typeof r.value === 'number');
  // Realism Round 4: Overture carries the real surface (paved/unpaved, ranged
  // like the flags) — it was read by nobody, so streamed roads fell back to
  // the class inference. The renderer's surface kinds already map both
  // values (paved→asphalt, unpaved→dirt); surface truth now reaches the
  // default Overture path, not only Overpass loads.
  const surfaces = parseList(props['road_surface']);
  const lanes = DEFAULT_LANES[cls];
  const width = widthRule?.value ?? lanes * LANE_W[cls] + (cls === 'path' ? 0 : 1);
  const oneway = parseList(props['access_restrictions']).some(
    (r) => (r as { access_type?: string }).access_type === 'denied' && JSON.stringify(r).includes('"backward"'),
  );
  const bounds = [0, ...cuts, 1];
  const pieces: Road[] = [];
  for (let k = 0; k < bounds.length - 1; k++) {
    const part = cuts.length ? sliceLine(line, bounds[k], bounds[k + 1]) : line;
    if (part.length < 2) continue;
    const at = (bounds[k] + bounds[k + 1]) / 2;
    const here = levels.filter((r) => covers(r, at));
    const level = Math.max(0, ...here.map((r) => r.value ?? 0));
    const tunnel = here.some((r) => (r.value ?? 0) < 0) || flags.some((r) => r.values?.includes('is_tunnel') && covers(r, at));
    const bridge = flags.some((r) => r.values?.includes('is_bridge') && covers(r, at)) || level > 0;
    const surfaceRule = surfaces.find((r) => covers(r, at) && typeof (r as { value?: unknown }).value === 'string');
    pieces.push({
      id: cuts.length ? `${id}/${k}` : id,
      line: part,
      cls,
      lanes,
      width: Math.min(Math.max(width, 1.5), 40),
      oneway: oneway || cls === 'motorway',
      layer: level,
      bridge,
      tunnel,
      name: typeof props['@name'] === 'string' ? (props['@name'] as string) : undefined,
      surface: surfaceRule ? String((surfaceRule as { value?: unknown }).value) : undefined,
    });
  }
  return pieces;
}

/** Part of a polyline between two length fractions. */
export function sliceLine(line: LngLat[], f0: number, f1: number): LngLat[] {
  const d = [0];
  for (let i = 1; i < line.length; i++) d.push(d[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const L = d[d.length - 1];
  const at = (t: number): LngLat => {
    const s = t * L;
    let i = 1;
    while (i < d.length - 1 && d[i] < s) i++;
    const u = d[i] > d[i - 1] ? (s - d[i - 1]) / (d[i] - d[i - 1]) : 0;
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * u, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * u];
  };
  const out: LngLat[] = [at(f0)];
  for (let i = 1; i < line.length - 1; i++) if (d[i] > f0 * L && d[i] < f1 * L) out.push(line[i]);
  out.push(at(f1));
  return out;
}

const inBox = (b: BBox, p: LngLat, pad = 0.002) =>
  p[0] >= b.west - pad && p[0] <= b.east + pad && p[1] >= b.south - pad && p[1] <= b.north + pad;

/**
 * Realism Round 4: satellite land-cover subtype → ground-palette area.
 * Cover subs are palette-only (no bunds, no tree scatter — landscape.ts).
 */
export function coverFromLandCover(sub: string): { kind: AreaFeature['kind']; sub: string } | null {
  switch (sub) {
    case 'forest': return { kind: 'forest', sub: 'cover-forest' };
    case 'crop': return { kind: 'field', sub: 'cover-crop' };
    case 'barren': return { kind: 'sand', sub: 'cover-barren' };
    case 'shrub': return { kind: 'grass', sub: 'cover-shrub' };
    case 'grass': return { kind: 'grass', sub: 'cover-grass' };
    case 'urban': return { kind: 'grass', sub: 'cover-urban' };
    default: return null;
  }
}

/**
 * Realism Round 4: Overture land_use subtype/class → area kind + finer sub.
 * Meadow is grassland, not a paddy field (it previously fell into 'field'
 * via subtype 'agriculture' and got bunds + season tint); orchards and
 * vineyards are plantations; cemeteries and quarries keep their own read.
 */
export function areaFromLandUse(sub: string, cls: string): { kind: AreaFeature['kind']; sub?: string } | null {
  const kind: AreaFeature['kind'] | null =
    cls === 'aquaculture' ? 'water' // AREA-010: fish ponds keep identity
    : sub === 'park' || cls === 'recreation_ground' || cls === 'garden' ? 'park'
    : cls === 'grass' || cls === 'pitch' || cls === 'playground' || cls === 'meadow' || sub === 'cemetery' ? 'grass'
    : cls === 'parking' ? 'parking'
    : cls === 'quarry' ? 'sand'
    : cls === 'farmland' || cls === 'orchard' || cls === 'vineyard' || sub === 'agriculture' ? 'field'
    : null;
  if (!kind) return null;
  const areaSub =
    cls === 'aquaculture' ? 'aquaculture'
    : cls === 'pitch' ? 'pitch'
    : cls === 'meadow' ? 'meadow'
    : cls === 'orchard' ? 'orchard'
    : cls === 'vineyard' ? 'vineyard'
    : cls === 'quarry' ? 'quarry'
    : sub === 'cemetery' ? 'cemetery'
    : undefined;
  return { kind, sub: areaSub };
}

/** Overture land subtype → area kind + finer sub (scrub/wetland keep their class, Round 4). */
export function areaFromLand(sub: string): { kind: AreaFeature['kind']; sub?: string } | null {
  const kind: AreaFeature['kind'] | null =
    sub === 'forest' ? 'forest'
    : sub === 'grass' || sub === 'shrub' || sub === 'wetland' ? 'grass'
    : sub === 'sand' ? 'sand'
    : null;
  if (!kind) return null;
  return { kind, sub: sub === 'shrub' ? 'scrub' : sub === 'wetland' ? 'wetland' : undefined };
}

/** Completeness Round: tree points every ~8 m along a mapped tree-row line (capped). */
export function sampleTreeRow(line: LngLat[], bbox: BBox): LngLat[] {
  if (line.length < 2) return [];
  const lat0 = line[0][1];
  const mLat = 111320;
  const mLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const pts: LngLat[] = [];
  let carry = 0;
  for (let i = 1; i < line.length && pts.length < 200; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const seg = Math.hypot((bx - ax) * mLon, (by - ay) * mLat);
    if (!seg) continue;
    let d = 8 - carry;
    while (d <= seg && pts.length < 200) {
      const t = d / seg;
      const p: LngLat = [ax + (bx - ax) * t, ay + (by - ay) * t];
      if (inBox(bbox, p, 0)) pts.push(p);
      d += 8;
    }
    carry = (carry + seg) % 8;
  }
  return pts;
}

export async function loadOvertureContext(bbox: BBox, signal?: AbortSignal): Promise<OvertureContext> {
  const out: OvertureContext = { roads: [], rails: [], areas: [], waterways: [], trees: [], barriers: [], powerTowers: [], powerLines: [] };

  // Transportation (z14).
  const t = tileRange(bbox, 14);
  for (let x = t.x0; x <= t.x1; x++)
    for (let y = t.y0; y <= t.y1; y++) {
      const bytes = await fetchTileBytes(overtureUrl('transportation'), 14, x, y, signal);
      if (!bytes.byteLength) continue;
      const L = new VectorTile(new PbfReader(new Uint8Array(bytes))).layers['segment'];
      for (let i = 0; i < (L?.length ?? 0); i++) {
        const f = L.feature(i);
        const p = f.properties as Record<string, unknown>;
        lines(f, x, y, 14).forEach((line, k) => {
          if (line.length < 2 || !line.some((q) => inBox(bbox, q))) return;
          // Segments crossing tile borders arrive clipped once per tile; each piece is kept.
          const id = `overture/${p['id']}/${k}/${x}/${y}`;
          if (p['subtype'] === 'rail') {
            const flags = parseList(p['rail_flags']);
            const levels = parseList(p['level_rules']);
            const level = Math.max(0, ...levels.map((r) => r.value ?? 0));
            out.rails.push({
              id,
              line,
              kind: String(p['class'] ?? 'rail'),
              layer: level,
              bridge: flags.some((r) => r.values?.includes('is_bridge')) || level > 0,
              tunnel: levels.some((r) => (r.value ?? 0) < 0),
            });
          } else if (p['subtype'] === 'road') {
            out.roads.push(...roadsFromSegment(p, line, id));
          }
        });
      }
    }

  // Base (z13): water, parks, trees.
  const b = tileRange(bbox, 13);
  for (let x = b.x0; x <= b.x1; x++)
    for (let y = b.y0; y <= b.y1; y++) {
      const bytes = await fetchTileBytes(overtureUrl('base'), 13, x, y, signal);
      if (!bytes.byteLength) continue;
      const vt = new VectorTile(new PbfReader(new Uint8Array(bytes)));
      const each = (layer: string, fn: (f: VectorTileFeature, p: Record<string, unknown>) => void) => {
        const L = vt.layers[layer];
        for (let i = 0; i < (L?.length ?? 0); i++) fn(L.feature(i), L.feature(i).properties as Record<string, unknown>);
      };
      each('water', (f, p) => {
        const sub = String(p['subtype'] ?? ''), cls = String(p['class'] ?? '');
        if (f.type === 2) {
          for (const line of lines(f, x, y, 13))
            // Realism Round 4: Overture flags seasonal channels
            // (is_intermittent) — carry it so they render as dry beds.
            if (line.some((q) => inBox(bbox, q))) out.waterways.push({ id: `overture/w/${p['id']}`, line, width: WATERWAY_W[cls] ?? WATERWAY_W[sub] ?? 4, intermittent: p['is_intermittent'] === true || undefined });
        } else if (f.type === 3) {
          for (const polygon of polygons(f, x, y, 13))
            if (polygon[0].some((q) => inBox(bbox, q, 0.005))) out.areas.push({ id: `overture/w/${p['id']}`, polygon, kind: 'water' });
        }
      });
      // Realism Round 4: the satellite land-cover layer (ESA WorldCover via
      // Overture) was never read — the base ground stayed one flat colour
      // everywhere. Cover polygons become ground-palette tints only (subs
      // 'cover-*'; the renderer excludes them from bunds and tree scatter),
      // and they are pushed FIRST so mapped land_use/land polygons paint
      // over them.
      each('land_cover', (f, p) => {
        if (f.type !== 3) return;
        const cover = coverFromLandCover(String(p['subtype'] ?? ''));
        if (!cover) return;
        for (const polygon of polygons(f, x, y, 13))
          if (polygon[0].some((q) => inBox(bbox, q))) out.areas.push({ id: `overture/lc/${p['id']}`, polygon, kind: cover.kind, sub: cover.sub });
      });
      each('land_use', (f, p) => {
        if (f.type !== 3) return;
        const mapped = areaFromLandUse(String(p['subtype'] ?? ''), String(p['class'] ?? ''));
        if (!mapped) return;
        for (const polygon of polygons(f, x, y, 13))
          if (polygon[0].some((q) => inBox(bbox, q))) out.areas.push({ id: `overture/lu/${p['id']}`, polygon, kind: mapped.kind, sub: mapped.sub });
      });
      each('land', (f, p) => {
        const sub = String(p['subtype'] ?? '');
        if (f.type === 1 && sub === 'tree') {
          const g = f.toGeoJSON(x, y, 13).geometry;
          if (g.type === 'Point' && inBox(bbox, g.coordinates as LngLat, 0)) out.trees.push(g.coordinates as LngLat);
        } else if (f.type === 2 && sub === 'tree' && String(p['class'] ?? '') === 'tree_row') {
          // Completeness Round: mapped tree rows (OSM natural=tree_row) —
          // sample tree points along the real line instead of dropping it.
          for (const line of lines(f, x, y, 13)) {
            if (!line.some((q) => inBox(bbox, q))) continue;
            out.trees.push(...sampleTreeRow(line, bbox));
          }
        } else if (f.type === 3) {
          // Completeness Round: shrub (scrub/heath) and wetland are real
          // vegetated ground, sand is the mapped river bars — all were
          // dropped before, leaving bare ground colour in the jungles and
          // on the Mahakali bars.
          const mapped = areaFromLand(sub);
          if (!mapped) return;
          for (const polygon of polygons(f, x, y, 13))
            if (polygon[0].some((q) => inBox(bbox, q))) out.areas.push({ id: `overture/l/${p['id']}`, polygon, kind: mapped.kind, sub: mapped.sub });
        }
      });
      // Realism Round 5: the infrastructure layer was never read — mapped
      // compound walls/fences and the transmission network (17 towers + 1
      // line in the centre tile) are real, visible objects. Only the
      // renderable kinds are carried (see infraKindOf); bridges stay with
      // the road pipeline, POI-ish points with the POI pipeline.
      each('infrastructure', (f, p) => {
        const kind = infraKindOf(String(p['subtype'] ?? ''), String(p['class'] ?? ''));
        if (!kind) return;
        const id = `overture/i/${p['id']}`;
        if (kind === 'tower') {
          if (f.type !== 1) return;
          const g = f.toGeoJSON(x, y, 13).geometry;
          if (g.type === 'Point' && inBox(bbox, g.coordinates as LngLat, 0)) out.powerTowers.push(g.coordinates as LngLat);
        } else if (kind === 'line') {
          if (f.type !== 2) return;
          for (const line of lines(f, x, y, 13))
            if (line.some((q) => inBox(bbox, q))) out.powerLines.push({ id, line });
        } else if (f.type === 2) {
          for (const line of lines(f, x, y, 13))
            if (line.some((q) => inBox(bbox, q))) out.barriers.push({ id, line, kind });
        } else if (f.type === 3) {
          // A walled compound mapped as a polygon: its outer ring is the wall.
          for (const polygon of polygons(f, x, y, 13)) {
            const ring = polygon[0];
            if (ring?.length >= 3 && ring.some((q) => inBox(bbox, q))) out.barriers.push({ id, line: [...ring, ring[0]], kind });
          }
        }
      });
    }
  return out;
}
