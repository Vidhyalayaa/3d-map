import { LocalProjection } from '../geo/projection';
import { FACADE_COLORS, ROOF_COLORS } from './osm';
import { pick, rng } from './rand';
import type { BBox, Building, CityData, LngLat, Road, RoadClass } from './types';

/**
 * Procedurally generated neighbourhood used when no network is available
 * (offline demo, tests, screenshots). Layout: a river crossing diagonally,
 * a curved elevated metro line, two arterial roads with a flyover and a dense
 * grid of tube houses.
 */
export function generateDemoCity(bbox: BBox, seed = 7): CityData {
  const proj = new LocalProjection(bbox);
  const r = rng(seed);
  const [x0, z0] = proj.project([bbox.west, bbox.north]);
  const [x1, z1] = proj.project([bbox.east, bbox.south]);
  const ll = (x: number, z: number): LngLat => proj.unproject(x, z);
  const W = x1 - x0;
  const D = z1 - z0;

  const roads: Road[] = [];
  let rid = 0;
  const addRoad = (pts: [number, number][], cls: RoadClass, lanes: number, extra: Partial<Road> = {}) =>
    roads.push({
      id: `demo/road/${rid++}`, line: pts.map(([x, z]) => ll(x, z)), cls, lanes,
      width: lanes * 3.3 + 1, oneway: false, layer: 0, bridge: false, tunnel: false, ...extra,
    });

  // River: gentle S-curve from north-west to south-east.
  const river: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    river.push([x0 + t * W, z0 + D * (0.15 + 0.7 * t) + Math.sin(t * Math.PI * 2) * 40]);
  }
  const riverWidth = 34;

  // Arterials crossing at the centre. The E–W arterial carries
  // the MAH-009 highway name (see highwayFrontage.ts) so the
  // demo exercises the Mahendra Highway corridor pipeline.
  addRoad([[x0, 0], [x1, 0]], 'primary', 6, { name: 'Demo Mahendra Highway' });
  addRoad([[x0 + W * 0.1, z1], [x1 - W * 0.1, z0]], 'primary', 6, { name: 'Lang Street' });
  // Flyover over the east arm.
  addRoad([[-W * 0.05, -6], [W * 0.42, -6]], 'motorway', 4, { layer: 1, bridge: true, oneway: true });

  // Residential grid.
  const step = 70;
  // MAH-010 Airport Road (see airportRoad.ts): the E–W grid
  // road through the demo Madann Chowk carries the Airport
  // Road name so the demo exercises the MAH-010 corridor
  // pipeline (the real Airport Rd passes Madann Chowk), and
  // the first N–S grid road east of the chowk is "Demo
  // Street 1" so the Governments Parking forecourt derives
  // there. Road ids/order unchanged — names only.
  let street1Idx = -1;
  // MAH-012 University Road + Science Campus Road (see
  // universityRoad.ts): two N–S grid roads carry the two
  // corridor names so the demo exercises both MAH-012
  // corridors (the real roads run NW–SE ~100–200 m apart
  // and meet at Pusplal Chowk; the demo grid roads are
  // parallel N–S — demo geometry ≠ real geometry, names
  // only). Road ids/order unchanged.
  let universityIdx = -1, universityX = 0, universityDist = Infinity;
  let scienceIdx = -1, scienceX = 0, scienceDist = Infinity;
  // MAH-014 Western Frontage (see westernFrontage.ts): a
  // N–S grid road west of the University Road carries the
  // Gobralya-18 name so the demo exercises the Gobralya
  // frontage derivation (the real Gobralya-18 is a NW–SE
  // diagonal; the demo grid road is straight N–S — demo
  // geometry ≠ real geometry, names only). It stays a
  // MAH-013 west lane (not an excluded name), so the
  // MAH-013 demo lanes are unchanged. Road ids/order
  // unchanged.
  let gobralyaIdx = -1, gobralyaX = 0, gobralyaDist = Infinity;
  for (let x = x0 + 35; x < x1; x += step) {
    const idx = roads.length;
    addRoad([[x, z0], [x, z1]], 'residential', 2);
    if (street1Idx < 0 && x > W * 0.086 + 20) street1Idx = idx;
    const du = Math.abs(x - (x0 + W * 0.27));
    if (du < universityDist) { universityDist = du; universityIdx = idx; universityX = x; }
    const ds = Math.abs(x - (x0 + W * 0.48));
    if (ds < scienceDist) { scienceDist = ds; scienceIdx = idx; scienceX = x; }
    const dg = Math.abs(x - (x0 + W * 0.10));
    if (dg < gobralyaDist) { gobralyaDist = dg; gobralyaIdx = idx; gobralyaX = x; }
  }
  if (street1Idx >= 0) roads[street1Idx].name = 'Demo Street 1';
  if (universityIdx >= 0) roads[universityIdx].name = 'Demo University Road';
  if (scienceIdx >= 0 && scienceIdx !== universityIdx) roads[scienceIdx].name = 'Demo Science Campus Road';
  if (gobralyaIdx >= 0 && gobralyaIdx !== universityIdx && gobralyaIdx !== scienceIdx && gobralyaIdx !== street1Idx) roads[gobralyaIdx].name = 'Demo Gobralya Road';
  let airportIdx = -1;
  let airportDist = Infinity;
  let airportZ = 0;
  const ewRoads: { idx: number; z: number }[] = [];
  for (let z = z0 + 35; z < z1; z += step) {
    const idx = roads.length;
    addRoad([[x0, z], [x1, z]], 'residential', 2);
    ewRoads.push({ idx, z });
    const d = Math.abs(z + D * 0.026);
    if (d < airportDist) { airportDist = d; airportIdx = idx; airportZ = z; }
  }
  if (airportIdx >= 0) roads[airportIdx].name = 'Demo Airport Road';
  // MAH-011 Hospital Road + Eye Hospital Marg (see
  // hospitalRoad.ts): the next two E–W grid roads south of
  // the demo Airport Road carry the two corridor names so
  // the demo exercises both MAH-011 corridors (the real
  // roads run ~250 m / ~420 m south of Airport Rd; the demo
  // grid step is 70 m — demo spacing ≠ real spacing, names
  // only). The demo Eye Hospital POI below sits just south
  // of the Eye Marg road, as in the real place.
  const nearestEw = (target: number, exclude: Set<number>) => {
    let best = -1, bestD = Infinity;
    for (const e of ewRoads) {
      if (exclude.has(e.idx)) continue;
      const d = Math.abs(e.z - target);
      if (d < bestD) { bestD = d; best = e.idx; }
    }
    return best;
  };
  const hospitalIdx = nearestEw(airportZ + step, new Set([airportIdx]));
  if (hospitalIdx >= 0) roads[hospitalIdx].name = 'Demo Hospital Road';
  const eyeMargIdx = nearestEw(airportZ + step * 2, new Set([airportIdx, hospitalIdx]));
  if (eyeMargIdx >= 0) roads[eyeMargIdx].name = 'Demo Eye Hospital Marg';
  const eyeMargZ = ewRoads.find((e) => e.idx === eyeMargIdx)?.z ?? 0;

  // Bridges across the river for the arterials happen naturally (roads drawn over water).

  const distToPolyline = (x: number, z: number, line: [number, number][]) => {
    let best = Infinity;
    for (let i = 1; i < line.length; i++) best = Math.min(best, segDist(x, z, line[i - 1], line[i]));
    return best;
  };
  const roadLines = roads.map((rd) => ({ pts: rd.line.map((p) => proj.project(p)), w: rd.width }));

  // Elevated metro: arc on the west side.
  const metro: [number, number][] = [];
  for (let i = 0; i <= 30; i++) {
    const a = -Math.PI / 2 + (i / 30) * Math.PI * 0.9;
    metro.push([x0 + W * 0.18 + Math.cos(a) * W * 0.25, Math.sin(a) * D * 0.55]);
  }

  const buildings: Building[] = [];
  const trees: LngLat[] = [];
  let bid = 0;
  let w = 0;
  for (let x = x0 + 4; x < x1 - 4; x += w + 0.6 + r() * 1.5) {
    w = 5 + r() * 7;
    let d = 0;
    for (let z = z0 + 4; z < z1 - 4; z += d + 0.6 + r() * 2) {
      d = 8 + r() * 12;
      const cx = x + w / 2;
      const cz = z + d / 2;
      const clearance = Math.max(w, d) / 2 + 3;
      if (distToPolyline(cx, cz, river) < riverWidth / 2 + 14) {
        if (r() < 0.35) trees.push(ll(cx, cz));
        continue;
      }
      if (distToPolyline(cx, cz, metro) < 10) continue;
      if (roadLines.some((l) => distToPolyline(cx, cz, l.pts) < l.w / 2 + clearance)) continue;
      if (r() < 0.12) {
        trees.push(ll(cx, cz));
        continue;
      }
      const tower = r() < 0.015;
      const levels = tower ? 18 + Math.floor(r() * 20) : 2 + Math.floor(r() * r() * 7);
      const ring: LngLat[] = [ll(x, z), ll(x + w, z), ll(x + w, z + d), ll(x, z + d)];
      const roof: Building['roof'] = !tower && levels <= 3 && r() < 0.5 ? (r() < 0.5 ? 'gabled' : 'hipped') : 'flat';
      buildings.push({
        id: `demo/b/${bid++}`,
        polygon: [ring],
        height: levels * 3.3,
        minHeight: 0,
        kind: tower ? 'office' : 'house',
        archetype: tower ? 'office' : levels <= 5 ? 'tube' : 'generic',
        heightSource: 'heuristic',
        footprintSource: 'demo',
        roof,
        color: tower ? pick(r, ['#5b7fa6', '#e8d98a', '#9fb6c9']) : pick(r, FACADE_COLORS),
        roofColor: roof === 'flat' ? '#d2cbbb' : pick(r, ROOF_COLORS),
      });
    }
  }

  // Row of trees along the river banks.
  for (let i = 0; i < river.length - 1; i++) {
    const [ax, az] = river[i];
    const [bx, bz] = river[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    for (let s = 0; s < len; s += 9) {
      const t = s / len;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      for (const side of [-1, 1]) {
        const off = side * (riverWidth / 2 + 6);
        trees.push(ll(px + nx * off, pz + nz * off));
      }
    }
  }

  return {
    bbox,
    buildings,
    roads,
    rails: [{ id: 'demo/rail/0', line: metro.map(([x, z]) => ll(x, z)), kind: 'light_rail', layer: 2, bridge: true, tunnel: false }],
    areas: [
      {
        id: 'demo/pitch',
        polygon: [[ll(W * 0.18, D * 0.18), ll(W * 0.18 + 70, D * 0.18), ll(W * 0.18 + 70, D * 0.18 + 45), ll(W * 0.18, D * 0.18 + 45)]],
        kind: 'grass',
        sub: 'pitch',
      },
      {
        id: 'demo/field',
        polygon: [[ll(x0 + 20, z1 - 120), ll(x0 + 180, z1 - 120), ll(x0 + 180, z1 - 20), ll(x0 + 20, z1 - 20)]],
        kind: 'field',
      },
      // MAH-006 parks (see mahendraParks.ts): a small walled
      // statue-park rectangle fronting the E–W arterial (the real
      // Mahendra Statue Park is ~35×25 m) and a large triangular
      // park in the south (the real Campus Rd park is ~3 ha).
      {
        id: 'demo/park/statue',
        polygon: [[ll(W * 0.30 - 17.5, D * 0.03 - 12.5), ll(W * 0.30 + 17.5, D * 0.03 - 12.5), ll(W * 0.30 + 17.5, D * 0.03 + 12.5), ll(W * 0.30 - 17.5, D * 0.03 + 12.5)]],
        kind: 'park',
      },
      {
        id: 'demo/park/triangular',
        polygon: [[ll(W * 0.02, D * 0.26), ll(W * 0.34, D * 0.30), ll(W * 0.16, D * 0.48)]],
        kind: 'park',
      },
      // MAH-007 Khula Manch (see madannChowk.ts): a grass field
      // NW of the demo Madann Chowk junction (the real field is
      // the open ground NW of the bazaar junction).
      {
        id: 'demo/chowk/field',
        polygon: [[ll(W * 0.086 - 100, -D * 0.026 - 100), ll(W * 0.086 - 10, -D * 0.026 - 100), ll(W * 0.086 - 10, -D * 0.026 - 10), ll(W * 0.086 - 100, -D * 0.026 - 10)]],
        kind: 'grass',
      },
      // MAH-014 cricket ground (see westernFrontage.ts): an
      // open grass area north of the demo Airport Road, west
      // of the demo University Road (the real Bajinath
      // cricket ground sits behind the Airport Rd north
      // frontage). Smaller than demo/field so MAH-012's
      // pitch candidate is untouched; north of Airport Rd
      // so it is never a MAH-013 vacant-west area.
      {
        id: 'demo/west/cricket',
        polygon: [[ll(gobralyaX - 60, airportZ - 110), ll(gobralyaX + 60, airportZ - 110), ll(gobralyaX + 60, airportZ - 20), ll(gobralyaX - 60, airportZ - 20)]],
        kind: 'grass',
      },
    ],
    waterways: [{ id: 'demo/river', line: river.map(([x, z]) => ll(x, z)), width: riverWidth }],
    trees,
    pois: [
      { id: 'demo/poi', pos: ll(W * 0.3, -D * 0.3), name: 'Phuc Khanh Temple', kind: 'place_of_worship' },
      { id: 'demo/fuel/0', pos: ll(-W * 0.2, 18), name: 'Demo Petrol Pump', kind: 'fuel' },
      { id: 'demo/fuel/1', pos: ll(W * 0.25, -18), name: 'Demo Fuel Station', kind: 'fuel' },
      { id: 'demo/ev/0', pos: ll(-W * 0.05, 16), name: 'Demo EV Charging', kind: 'charging_station' },
      { id: 'demo/ev/1', pos: ll(W * 0.35, 16), name: 'Demo Fast Charging', kind: 'charging_station' },
      { id: 'demo/school/0', pos: ll(-W * 0.3, -D * 0.25), name: 'Demo Secondary School', kind: 'school' },
      { id: 'demo/school/1', pos: ll(W * 0.1, D * 0.3), name: 'Demo Primary School', kind: 'school' },
      { id: 'demo/school/2', pos: ll(W * 0.4, -D * 0.35), name: 'Demo College', kind: 'college' },
      { id: 'demo/bus/0', pos: ll(W * 0.05, 28), name: 'Demo Bus Park', kind: 'bus_station' },
      { id: 'demo/hospital/0', pos: ll(-W * 0.32, D * 0.05), name: 'Demo Provincial Hospital', kind: 'hospital' },
      { id: 'demo/market/0', pos: ll(-W * 0.15, -25), name: 'Demo Vegetable Market', kind: 'marketplace' },
      // MAH-004 municipal anchors (see municipal.ts): the executive
      // office east of centre, City Hall to the north, the
      // Multipurpose Building north-east — the real arrangement,
      // scaled to the demo grid.
      { id: 'demo/municipal/0', pos: ll(W * 0.28, D * 0.05), name: 'Demo Municipal Executive Office', kind: 'townhall' },
      { id: 'demo/municipal/1', pos: ll(W * 0.05, -D * 0.38), name: 'Demo City Hall', kind: 'townhall' },
      { id: 'demo/municipal/2', pos: ll(W * 0.42, -D * 0.10), name: 'Demo Multipurpose Building', kind: 'townhall' },
      // MAH-005 government-cluster anchors (see districtAdmin.ts):
      // the District Administration Office west of a N–S street
      // (Hospital Link), the CDO Quarter south of it, the Traffic
      // Office north near the E–W road (NH01), and the Court /
      // Ayurved / Survey / Inland Revenue offices east of the
      // street — the real arrangement, scaled to the demo grid.
      // City Police is a label only (no building modelled).
      { id: 'demo/gov/0', pos: ll(W * 0.213, -D * 0.332), name: 'Demo District Administration Office', kind: 'government' },
      { id: 'demo/gov/1', pos: ll(W * 0.213, -D * 0.226), name: 'Demo CDO Quarter', kind: 'government' },
      { id: 'demo/gov/2', pos: ll(W * 0.213, -D * 0.415), name: 'Demo District Traffic Office', kind: 'government' },
      { id: 'demo/gov/3', pos: ll(W * 0.350, -D * 0.347), name: 'Demo District Court', kind: 'government' },
      { id: 'demo/gov/4', pos: ll(W * 0.350, -D * 0.166), name: 'Demo Inland Revenue Office', kind: 'government' },
      { id: 'demo/gov/5', pos: ll(W * 0.350, -D * 0.264), name: 'Demo Survey Office', kind: 'government' },
      { id: 'demo/gov/6', pos: ll(W * 0.350, -D * 0.302), name: 'Demo Ayurved Dispensary', kind: 'government' },
      { id: 'demo/gov/7', pos: ll(W * 0.167, -D * 0.400), name: 'Demo City Police', kind: 'government' },
      // MAH-006 park anchors (see mahendraParks.ts).
      { id: 'demo/park/0', pos: ll(W * 0.30, D * 0.03), name: 'Demo Mahendra Statue Park', kind: 'park' },
      { id: 'demo/park/1', pos: ll(W * 0.174, D * 0.346), name: 'Demo Triangular Park', kind: 'park' },
      // MAH-007 Madann Chowk anchor (see madannChowk.ts): on a
      // demo grid junction, with the grass field NW of it.
      { id: 'demo/chowk/0', pos: ll(W * 0.086, -D * 0.026), name: 'Demo Madann Chowk', kind: 'attraction' },
      // MAH-008 Eye Hospital anchor (see eyeHospital.ts): south
      // of an E–W grid road on the east side — the real
      // compound fronts an E–W road with the blocks behind it.
      // The demo Provincial Hospital (west) keeps AREA-004's
      // torana + garden; the eye anchor builds its own layout.
      { id: 'demo/eye/0', pos: ll(W * 0.342, D * 0.208), name: 'Demo Mahendranagar Eye Hospital', kind: 'hospital' },
      // MAH-011 medical anchors (see hospitalRoad.ts): a
      // pharmacy + dental clinic on the north side of the
      // demo Hospital Road, the veterinary hospital on its
      // south side, an optical shop just north of the road
      // (the real one fronts Hospital Link), and a Red Cross
      // warehouse between the two corridors — the real
      // arrangement, scaled to the demo grid. Kinds are NOT
      // 'hospital' so AREA-004's anchor pick is untouched.
      { id: 'demo/med/0', pos: ll(W * 0.26, -D * 0.026 + 58), name: 'Demo Medico Pharmacy', kind: 'pharmacy' },
      { id: 'demo/med/1', pos: ll(W * 0.23, -D * 0.026 + 58), name: 'Demo Dental Hospital', kind: 'clinic' },
      { id: 'demo/med/2', pos: ll(W * 0.36, -D * 0.026 + 88), name: 'Demo Veterinary Hospital', kind: 'veterinary' },
      { id: 'demo/med/3', pos: ll(W * 0.315, -D * 0.026 + 46), name: 'Demo Optical Care', kind: 'optician' },
      { id: 'demo/med/4', pos: ll(W * 0.29, -D * 0.026 + 105), name: 'Demo Red Cross Warehouse', kind: 'warehouse' },
      // MAH-012 education anchors (see universityRoad.ts):
      // the Science Campus + Sunrise + a girls hostel along
      // the demo Science Campus Road (east), the Multiple
      // Campus + University + an academy school along the
      // demo University Road (west) — the real arrangement
      // (Science Campus east, Multiple Campus/FWU west,
      // Sunrise on its connector), scaled to the demo grid.
      // Kinds are 'education' (not school/college) so
      // AREA-006's campus anchor pick and the school-yard
      // counts are untouched; MAH-012 classifies by name.
      { id: 'demo/edu/0', pos: ll(scienceX + 25, D * 0.25), name: 'Demo Science Campus', kind: 'education' },
      { id: 'demo/edu/1', pos: ll(universityX + 25, D * 0.20), name: 'Demo Multiple Campus', kind: 'education' },
      { id: 'demo/edu/2', pos: ll(universityX - 25, -D * 0.05), name: 'Demo University', kind: 'education' },
      { id: 'demo/edu/3', pos: ll(scienceX + 25, D * 0.05), name: 'Demo Sunrise School', kind: 'education' },
      { id: 'demo/edu/4', pos: ll(universityX + 25, -D * 0.15), name: 'Demo Academy School', kind: 'education' },
      { id: 'demo/edu/5', pos: ll(scienceX - 25, D * 0.35), name: 'Demo Girls Hostel', kind: 'education' },
      // MAH-013 corner-shop anchors (see residentialBlocks.ts):
      // verified shops sit only on main-road edges (Campus Rd,
      // Shalghadi Rd) — one on the west block's Campus Rd edge,
      // one on the south block's Science Campus Road edge, and
      // a decoy deep inside the south lanes that must never
      // become a corner shop. Kind 'convenience' is inert for
      // every earlier system (not a POI-detail kind, not a
      // traffic attractor, not a vendor food kind).
      { id: 'demo/shop/0', pos: ll(universityX - 12, airportZ + 40), name: 'Demo Kirana Store', kind: 'convenience' },
      { id: 'demo/shop/1', pos: ll(scienceX + 12, eyeMargZ + 40), name: 'Demo Corner Store', kind: 'convenience' },
      { id: 'demo/shop/2', pos: ll(scienceX + 60, eyeMargZ + 200), name: 'Demo Lane Kirana', kind: 'convenience' },
      // MAH-014 western-frontage anchors (see
      // westernFrontage.ts): an Ace school on the demo
      // Gobralya frontage (the real Ace Public School
      // compound), the Simsar Villa hotel south along the
      // frontage (the real hotel at the bend), the Ncell
      // tower in the fields west of the road, and a shop
      // on the Airport Rd north frontage (the real Ward 4
      // ribbon shops; north of Airport Rd, so it can never
      // be a MAH-013 corner shop). Kinds are 'education' /
      // 'hotel' / 'tower' / 'convenience' — none is a
      // POI-detail kind or a traffic attractor, and 'Demo
      // Ace Public' carries no school/college word, so
      // MAH-012 never claims it as an institution anchor.
      { id: 'demo/west/0', pos: ll(gobralyaX + 20, airportZ + 60), name: 'Demo Ace Public', kind: 'education' },
      { id: 'demo/west/1', pos: ll(gobralyaX + 20, airportZ + 200), name: 'Demo Simsar Villa', kind: 'hotel' },
      { id: 'demo/west/2', pos: ll(gobralyaX - 60, airportZ + 120), name: 'Demo Ncell Tower', kind: 'tower' },
      { id: 'demo/west/3', pos: ll(gobralyaX + 40, airportZ - 15), name: 'Demo Highway Store', kind: 'convenience' },
    ],
    // Realism Round 5: a small transmission line (3 towers) across the
    // north fields and two compound walls + a fence, so the bench and
    // tests exercise the infrastructure renderer honestly. Passive
    // geometry only — no derivation reads these fields.
    barriers: [
      { id: 'demo/wall/0', kind: 'wall', line: [ll(x0 + W * 0.58, z0 + D * 0.72), ll(x0 + W * 0.66, z0 + D * 0.72), ll(x0 + W * 0.66, z0 + D * 0.8), ll(x0 + W * 0.58, z0 + D * 0.8), ll(x0 + W * 0.58, z0 + D * 0.72)] },
      { id: 'demo/wall/1', kind: 'wall', line: [ll(x0 + W * 0.12, z0 + D * 0.84), ll(x0 + W * 0.2, z0 + D * 0.84)] },
      { id: 'demo/fence/0', kind: 'fence', line: [ll(x0 + W * 0.3, z0 + D * 0.86), ll(x0 + W * 0.42, z0 + D * 0.86), ll(x0 + W * 0.42, z0 + D * 0.92)] },
    ],
    powerTowers: [ll(x0 + W * 0.15, z0 + D * 0.2), ll(x0 + W * 0.45, z0 + D * 0.2), ll(x0 + W * 0.75, z0 + D * 0.2)],
    powerLines: [
      { id: 'demo/power/0', line: [ll(x0 + W * 0.02, z0 + D * 0.2), ll(x0 + W * 0.15, z0 + D * 0.2), ll(x0 + W * 0.45, z0 + D * 0.2), ll(x0 + W * 0.75, z0 + D * 0.2), ll(x0 + W * 0.98, z0 + D * 0.2)] },
    ],
    source: 'Demo (offline)',
  };
}

function segDist(px: number, pz: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  return Math.hypot(px - (a[0] + t * dx), pz - (a[1] + t * dz));
}
