import * as THREE from 'three';
import type { Rail, Road, RoadClass } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import { MeshBuilder, ribbon, sampleAlong, type XZ } from './geometry';
import { lin3 } from './visualPatches';

export interface RoadPath {
  road: Road;
  pts: XZ[];
  heights: number[];
  /** Cumulative distance at each vertex. */
  dist: number[];
  length: number;
}

export interface RailPath {
  rail: Rail;
  pts: XZ[];
  heights: number[];
  dist: number[];
  length: number;
}

export interface RoadsResult {
  group: THREE.Group;
  paths: RoadPath[];
  railPaths: RailPath[];
  /** Points suitable for street lamps: [x, y, z, dirX, dirZ]. */
  lampSpots: number[][];
}

const ORDER: RoadClass[] = ['path', 'service', 'residential', 'tertiary', 'secondary', 'primary', 'motorway'];
/** Paved surfaces: light grey asphalt (satellite imagery of Mahendranagar). */
export const ROAD_COLORS: Record<RoadClass, string> = {
  motorway: '#565b64',
  primary: '#5c616a',
  secondary: '#626771',
  tertiary: '#686d77',
  residential: '#6e737d',
  service: '#767b85',
  path: '#cbbf9f',
};
/** Unpaved lanes: tan dust / dirt. */
const DIRT = '#c3ab84';
/** Deterministic per-road tint jitter (±6%) so no two stretches of asphalt match exactly. */
function tinted(hex: string, seedKey: string): THREE.Color {
  let h = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    h ^= seedKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return new THREE.Color(hex).multiplyScalar(0.94 + (((h >>> 0) % 1000) / 1000) * 0.12);
}
/** Open drainage channels along the kerb. */
const DRAIN = '#4a4a48';
const PAVED_SURFACES = new Set(['asphalt', 'paved', 'concrete', 'paving_stones', 'sett', 'cobblestone', 'metal', 'wood', 'concrete:plates', 'concrete:lanes']);
const UNPAVED_SURFACES = new Set(['unpaved', 'dirt', 'earth', 'ground', 'gravel', 'sand', 'mud', 'grass', 'compacted', 'fine_gravel', 'pebblestone', 'rock']);

/**
 * Surface colour for a road. Uses the OSM `surface` tag when the data carries one; older
 * snapshots have none, so fall back to a conservative class inference: service lanes and
 * narrow residential lanes in Mahendranagar are usually unpaved dirt, everything else paved.
 */
export function roadColor(road: Road): string {
  const s = road.surface?.toLowerCase();
  if (s) {
    if (UNPAVED_SURFACES.has(s)) return DIRT;
    if (PAVED_SURFACES.has(s)) return ROAD_COLORS[road.cls];
  }
  if (road.cls === 'service') return DIRT;
  if (road.cls === 'residential' && (road.lanes <= 1 || road.width < 5.5)) return DIRT;
  return ROAD_COLORS[road.cls];
}
const SIDEWALK = '#d9cfb8';
const KERB = '#eeeae0';
const KERB_H = 0.15;
/** aSeed values at/above this mark kerb vertices; the remainder is distance along the road. */
export const KERB_SEED_MARK = 100000;

/**
 * Paints alternating black/white kerb stones (ubiquitous in Mahendranagar's bazaar and
 * on Hospital Link / NH01 junctions) from the per-vertex road distance in aSeed.
 * Zero extra triangles; non-kerb vertices (seed below the mark) are untouched.
 */
export function patchKerbStripes(mat: THREE.Material) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSeed;\nvarying float vKerbSeed;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKerbSeed = aSeed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vKerbSeed;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vKerbSeed > ${KERB_SEED_MARK - 1}.0) {
          float band = step(0.5, fract((vKerbSeed - ${KERB_SEED_MARK}.0) / 1.0));
          vec3 kerb = mix(vec3(0.03, 0.03, 0.035), vec3(0.88, 0.87, 0.83), band);
          // At distance the 1 m bands would shimmer; fade them towards their average
          // grey as a pixel starts covering a whole stone.
          float fade = clamp(fwidth(vKerbSeed) * 1.4, 0.0, 1.0);
          diffuseColor.rgb = mix(kerb, vec3(0.44, 0.44, 0.43), fade * 0.75);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'kerbStripes';
}

/**
 * Road surface wear for the stylised view: patched repairs, tonal variation and
 * dusty light patches on dirt lanes, all from world position (no textures, no
 * extra triangles). The per-vertex aLat (-1..1 across the carriageway) adds
 * Terai dust bleeding in from the edges and faint polished wheel tracks.
 * The realistic view has its own asphalt shader.
 */
export function patchRoadWear(mat: THREE.Material) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoadWPos;\nattribute float aLat;\nvarying float vRoadLat;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRoadWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoadLat = aLat;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRoadWPos;
        varying float vRoadLat;
        float roadHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float roadNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(roadHash(i), roadHash(i + vec2(1, 0)), u.x), mix(roadHash(i + vec2(0, 1)), roadHash(i + vec2(1, 1)), u.x), u.y); }
        float roadFbm(vec2 p) { return 0.65 * roadNoise(p) + 0.35 * roadNoise(p * 2.3 + 5.0); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 rp = vRoadWPos.xz;
          vec3 baseCol = diffuseColor.rgb;
          // Large tonal drift so no two stretches of road match.
          diffuseColor.rgb *= 0.90 + 0.16 * roadFbm(rp * 0.06);
          // Darker repaired patches.
          float repair = smoothstep(0.62, 0.67, roadFbm(rp * 0.045 + 7.0));
          diffuseColor.rgb *= 1.0 - 0.13 * repair;
          // Fine surface grain.
          diffuseColor.rgb *= 0.96 + 0.08 * roadNoise(rp * 3.0);
          // Dirt lanes (light surfaces): pale dust patches drifting across them.
          float dirt = smoothstep(0.28, 0.42, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 1.0, 0.87), dirt * roadFbm(rp * 0.35 + 2.0) * 0.55);
          // Dust bleeding in from both edges (Terai roads are never swept clean):
          // strongest right at the kerb line, patchy along the road.
          float edge = smoothstep(0.55, 1.0, abs(vRoadLat));
          float dustPatch = 0.55 + 0.45 * roadFbm(rp * 0.22 + 9.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.47, 0.35), edge * dustPatch * 0.38);
          // Faint polished wheel tracks where tyres run, either side of centre.
          float track = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
          diffuseColor.rgb *= 1.0 - 0.06 * track;
          // Footpaths (path class colour, ±6% per-road tint included in the
          // band): stone pavers with joints, per-paver tone and a
          // foot-polished worn centre line.
          float pathMask = 1.0 - smoothstep(0.055, 0.10, distance(baseCol, ${lin3(ROAD_COLORS.path)}));
          if (pathMask > 0.001) {
            vec2 pc = rp / 0.42;
            vec2 pf = fract(pc);
            float joint = smoothstep(0.0, 0.07, min(min(pf.x, 1.0 - pf.x), min(pf.y, 1.0 - pf.y)));
            float paverTone = 0.9 + 0.18 * roadHash(floor(pc));
            diffuseColor.rgb *= mix(1.0, mix(0.76, paverTone, joint), pathMask);
            float wornCentre = 1.0 - smoothstep(0.15, 0.5, abs(vRoadLat));
            diffuseColor.rgb *= 1.0 - 0.09 * wornCentre * pathMask;
          }
          // Sidewalks (concrete slab colour): laid-slab joints and per-slab
          // tone, so footpaths read as concrete slabs (the bazaar standard,
          // and the surface that meets Central Park's gates) instead of
          // one flat ribbon.
          float walkMask = 1.0 - smoothstep(0.04, 0.08, distance(baseCol, ${lin3(SIDEWALK)}));
          if (walkMask > 0.001) {
            vec2 sc = rp / 1.1;
            vec2 sf = fract(sc);
            float sJoint = smoothstep(0.0, 0.05, min(min(sf.x, 1.0 - sf.x), min(sf.y, 1.0 - sf.y)));
            float slabTone = 0.93 + 0.11 * roadHash(floor(sc));
            diffuseColor.rgb *= mix(1.0, mix(0.80, slabTone, sJoint), walkMask);
          }
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'roadWear';
}
const PARAPET = '#cfc9be';
/** Depth of covered tunnels below the street (m). */
export const TUNNEL_DEPTH = 6.5;
/** Shallower than this, a tunnel ramp is an open cut; deeper, it is covered. */
export const TUNNEL_COVERED = -4.8;
const DECK = '#8f8a82';

const key = (p: XZ) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

function cumulative(pts: XZ[]): number[] {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return d;
}

/** Height profile that ramps from the ground to `h` unless an end joins another elevated way. */
function profile(dist: number[], h: number, joinedStart: boolean, joinedEnd: boolean): number[] {
  const L = dist[dist.length - 1];
  const ramp = Math.min(L * 0.45, 25 + h * 9);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return dist.map((d) => {
    const a = joinedStart ? 1 : smooth(Math.min(1, d / ramp));
    const b = joinedEnd ? 1 : smooth(Math.min(1, (L - d) / ramp));
    return h * Math.min(a, b);
  });
}

export function elevationOf(r: { bridge: boolean; layer: number }, length: number, base = 6.5): number {
  if (!r.bridge) return 0;
  const h = base * Math.max(1, r.layer);
  // Short bridges (over canals, rivers) only hump a little.
  return length < 90 ? Math.min(h, 1 + length * 0.04) : h;
}

export function buildRoads(roads: Road[], rails: Rail[], proj: LocalProjection): RoadsResult {
  const group = new THREE.Group();
  group.name = 'roads';
  const paths: RoadPath[] = [];

  const sorted = roads
    .filter((r) => r.line.length >= 2)
    .sort((a, b) => ORDER.indexOf(a.cls) - ORDER.indexOf(b.cls));

  // Endpoint index of elevated ways, so connected flyover segments stay up.
  const elevatedEnds = new Map<string, number>();
  const tunnelEnds = new Map<string, number>();
  const pre = sorted.map((road) => {
    let pts = road.line.map((p) => proj.project(p));
    // Tunnels change depth along their ramps, so they need vertices every few metres (#25).
    if (road.tunnel) pts = densify(pts, 4);
    const dist = cumulative(pts);
    const h = elevationOf(road, dist[dist.length - 1]);
    const ends = road.tunnel ? tunnelEnds : h > 3 ? elevatedEnds : null;
    if (ends) for (const p of [pts[0], pts[pts.length - 1]]) ends.set(key(p), (ends.get(key(p)) ?? 0) + 1);
    return { road, pts, dist, h };
  });

  // Street junctions (graph degree ≥ 3): kerbs stop short of them so crossings stay open.
  const degree = new Map<string, { n: number; r: number }>();
  for (const { road, pts, h } of pre) {
    if (road.tunnel || h > 3 || road.cls === 'path') continue;
    pts.forEach((p, i) => {
      const e = degree.get(key(p)) ?? { n: 0, r: 0 };
      e.n += i === 0 || i === pts.length - 1 ? 1 : 2;
      e.r = Math.max(e.r, road.width / 2 + 2.5);
      degree.set(key(p), e);
    });
  }
  const junctionR = (p: XZ) => {
    const e = degree.get(key(p));
    return e && e.n >= 3 ? e.r : 0;
  };
  const sidewalks = new MeshBuilder().setColor(SIDEWALK);
  const ground = new MeshBuilder();
  const elevated = new MeshBuilder();
  const marks = new MeshBuilder().setColor('#faf8f1');
  const elevMarks = new MeshBuilder().setColor('#faf8f1');
  const pillars: [number, number, number, number][] = [];
  /** Cross beams on top of flyover pillars: x, z, top y, length, heading. */
  const caps: [number, number, number, number, number][] = [];
  const tunnelCover = new MeshBuilder().setColor('#1d2027');
  const lampSpots: number[][] = [];

  for (const { road, pts, dist, h } of pre) {
    if (road.tunnel) {
      const joined = (p: XZ) => (tunnelEnds.get(key(p)) ?? 0) > 1;
      const heights = profile(dist, TUNNEL_DEPTH, joined(pts[0]), joined(pts[pts.length - 1])).map((y) => -y);
      paths.push({ road, pts, heights, dist, length: dist[dist.length - 1] });
      buildTunnel(road, pts, heights, ground, elevated, tunnelCover);
      continue;
    }
    const elevatedWay = h > 3;
    const heights = elevatedWay
      ? profile(dist, h, (elevatedEnds.get(key(pts[0])) ?? 0) > 1, (elevatedEnds.get(key(pts[pts.length - 1])) ?? 0) > 1)
      : dist.map(() => 0);
    if (h > 0 && !elevatedWay) {
      // Small hump bridge.
      const L = dist[dist.length - 1];
      for (let i = 0; i < heights.length; i++) heights[i] = h * Math.sin((Math.PI * dist[i]) / L);
    }
    const length = dist[dist.length - 1];
    paths.push({ road, pts, heights, dist, length });

    const isElevated = heights.some((y) => y > 0.8);
    const lift = isElevated ? heights.map((y) => y + 0.02) : heights.map(() => 0);

    if (!isElevated && road.cls !== 'path' && road.cls !== 'service') {
      ribbon(sidewalks, pts, lift, road.width + 4);
      // Raised kerb stones on both edges (v0.0.5), cut back at junctions.
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const t0 = junctionR(a) / L, t1 = 1 - junctionR(b) / L;
        if (L < 0.5 || t1 - t0 < 0.5 / L) continue;
        const seg: XZ[] = [
          [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0],
          [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1],
        ];
        // aSeed carries distance along the road (offset by a marker) so the kerb
        // shader can paint alternating black/white stones with no extra triangles.
        const seeds = [KERB_SEED_MARK + dist[i] + t0 * L, KERB_SEED_MARK + dist[i] + t1 * L];
        for (const side of [-1, 1]) ribbon(elevated.setColor(KERB), seg, [KERB_H, KERB_H], 0.25, { offset: side * (road.width / 2 + 0.12), skirt: KERB_H, seeds });
      }
      // Open drainage channels just outside the kerb, on the sidewalk ribbon (0 extra draw
      // calls: they ride in the merged ground mesh, drawn after the sidewalks).
      for (const side of [-1, 1]) ribbon(ground.setColor(DRAIN), pts, lift.map((y) => y + 0.005), 0.45, { offset: side * (road.width / 2 + 0.62) });
    }
    if (isElevated) {
      ribbon(elevated.setColor(DECK), pts, lift.map((y) => y - 0.01), road.width + 1.2, { skirt: 1.3 });
      ribbon(elevated.setColor(ROAD_COLORS[road.cls]), pts, lift, road.width);
      // Concrete parapets along both edges make the deck read clearly against the street below (#25).
      for (const side of [-1, 1]) {
        ribbon(elevated.setColor(PARAPET), pts, lift.map((y) => y + 1.05), 0.4, { offset: side * (road.width / 2 + 0.4), skirt: 1.1 });
      }
      sampleAlong(pts, 28, (x, z, dx, dz, i, d) => {
        const y = interp(dist, heights, i, d);
        if (y > 3) {
          pillars.push([x, z, y - 2.3, Math.max(1.4, road.width * 0.18)]);
          caps.push([x, z, y - 1.3, road.width + 1.2, Math.atan2(dx, dz)]);
        }
      });
    } else {
      // aLat across the carriageway lets the wear shader bleed dust in from the edges.
      ribbon(ground.setColor(tinted(roadColor(road), road.id)), pts, lift, road.width, { lat: true });
      if (road.bridge && h > 0) {
        // Small bridges over canals: low railings.
        for (const side of [-1, 1]) {
          ribbon(elevated.setColor(PARAPET), pts, heights.map((y) => y + 0.9), 0.3, { offset: side * (road.width / 2 + 0.3), skirt: 0.9 });
        }
      }
    }

    if (road.lanes >= 2 && road.cls !== 'path' && road.cls !== 'service') {
      const mm = isElevated ? elevMarks : marks;
      // Solid edge lines on through roads, just inside the kerb.
      if (road.cls !== 'residential') {
        const edgeY = lift.map((y) => y + 0.04);
        for (const side of [-1, 1]) ribbon(mm, pts, edgeY, 0.12, { offset: side * (road.width / 2 - 0.35) });
      }
      const dash = road.cls === 'residential' ? 2 : 3;
      sampleAlong(pts, dash * 2.5, (x, z, dx, dz, i, d) => {
        const y = (isElevated ? interp(dist, heights, i, d) : 0) + 0.04;
        const hx = dx * dash * 0.5;
        const hz = dz * dash * 0.5;
        const nx = -dz * 0.09;
        const nz = dx * 0.09;
        mm.quad(
          { x: x - hx - nx, y, z: z - hz - nz },
          { x: x - hx + nx, y, z: z - hz + nz },
          { x: x + hx + nx, y, z: z + hz + nz },
          { x: x + hx - nx, y, z: z + hz - nz },
        );
      });
    }

    if (road.cls === 'residential' && !isElevated) {
      // Alleys and small streets: one lamp every ~30 m, alternating sides (#25).
      let k = 0;
      sampleAlong(pts, 30, (x, z, dx, dz) => {
        const side = k++ % 2 ? 1 : -1;
        const off = side * (road.width / 2 + 0.4);
        lampSpots.push([x - dz * off, 0, z + dx * off, dx * side, dz * side]);
      });
    }
    if (['motorway', 'primary', 'secondary', 'tertiary'].includes(road.cls)) {
      sampleAlong(pts, 32, (x, z, dx, dz, i, d) => {
        const y = isElevated ? interp(dist, heights, i, d) : 0;
        for (const side of [-1, 1]) {
          const off = side * (road.width / 2 + (isElevated ? 0.3 : 1.2));
          lampSpots.push([x - dz * off, y, z + dx * off, dx * side, dz * side]);
        }
      });
    }
  }

  // Zebra crossings on each arm of a junction (degree ≥ 3), set back just outside the
  // junction box so they sit where pedestrians cross, clear of the kerb cut-backs.
  for (const { road, pts, heights } of paths) {
    if (road.tunnel || road.cls === 'path' || road.cls === 'service' || road.cls === 'motorway') continue;
    if (road.width < 5 || heights.some((y) => y > 0.8)) continue;
    const arms: { at: XZ; next: XZ }[] = [
      { at: pts[0], next: pts[1] },
      { at: pts[pts.length - 1], next: pts[pts.length - 2] },
    ];
    for (const { at, next } of arms) {
      const jr = junctionR(at);
      if (!jr) continue;
      const dx = next[0] - at[0], dz = next[1] - at[1];
      const len = Math.hypot(dx, dz);
      if (len < jr + 3.4) continue;
      const ux = dx / len, uz = dz / len;
      const nx = -uz, nz = ux;
      const cx = at[0] + ux * (jr + 1.6), cz = at[1] + uz * (jr + 1.6);
      const halfLen = 1.3; // stripe length along the road
      const halfW = road.width / 2 - 0.4;
      for (let s = -halfW + 0.3; s + 0.3 <= halfW; s += 1.1) {
        const px = cx + nx * s, pz = cz + nz * s;
        marks.quad(
          { x: px - ux * halfLen - nx * 0.3, y: 0.045, z: pz - uz * halfLen - nz * 0.3 },
          { x: px - ux * halfLen + nx * 0.3, y: 0.045, z: pz - uz * halfLen + nz * 0.3 },
          { x: px + ux * halfLen + nx * 0.3, y: 0.045, z: pz + uz * halfLen + nz * 0.3 },
          { x: px + ux * halfLen - nx * 0.3, y: 0.045, z: pz + uz * halfLen - nz * 0.3 },
        );
      }
    }
  }

  const flat = (mb: MeshBuilder, order: number, name: string, glow = 0) => {
    if (mb.empty) return;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
    mat.userData.streetGlow = glow;
    // Road wear shader (re-applied after the worker boundary via this flag).
    // Sidewalks share it: the shader's slab branch keys on their colour.
    if (name === 'roads' || name === 'sidewalks') { mat.userData.roadWear = 1; patchRoadWear(mat); }
    const m = new THREE.Mesh(mb.build(false, false, name === 'roads' || name === 'sidewalks'), mat);
    m.renderOrder = order;
    m.receiveShadow = true;
    m.name = name;
    group.add(m);
  };
  flat(sidewalks, -7, 'sidewalks', 0.3);
  flat(ground, -6, 'roads', 0.45);
  flat(marks, -5, 'markings');

  const rail = buildRails(rails, proj, elevated, pillars);
  if (rail.ballast) group.add(rail.ballast);

  if (!elevated.empty) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.userData.streetGlow = 0.35;
    mat.userData.kerbStripes = 1;
    patchKerbStripes(mat);
    const m = new THREE.Mesh(elevated.build(true), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = 'elevated';
    group.add(m);
  }
  if (!elevMarks.empty) {
    const m = new THREE.Mesh(
      elevMarks.build(),
      new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    group.add(m);
  }
  if (!tunnelCover.empty) {
    // Covered tunnel sections: a dark band on the surface marks where the road runs underground.
    const m = new THREE.Mesh(tunnelCover.build(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false }));
    m.renderOrder = -4;
    m.name = 'tunnelCover';
    group.add(m);
  }
  if (caps.length) {
    const geo = new THREE.BoxGeometry(1, 1, 1.6).translate(0, -0.5, 0);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#9b958b' }), caps.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    caps.forEach(([x, z, y, len, a], i) => inst.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, a + Math.PI / 2), new THREE.Vector3(len, 1, 1))));
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = 'pillarCaps';
    group.add(inst);
  }
  if (pillars.length) {
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#a39d93' }), pillars.length);
    const m = new THREE.Matrix4();
    pillars.forEach(([x, z, h, w], i) => inst.setMatrixAt(i, m.makeScale(w, h, w).setPosition(x, 0, z)));
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = 'pillars';
    group.add(inst);
  }

  return { group, paths, railPaths: rail.paths, lampSpots };
}

function buildRails(
  rails: Rail[],
  proj: LocalProjection,
  elevated: MeshBuilder,
  pillars: [number, number, number, number][],
): { paths: RailPath[]; ballast?: THREE.Mesh } {
  const out: RailPath[] = [];
  const ballast = new MeshBuilder();
  for (const rail of rails) {
    if (rail.tunnel || rail.line.length < 2) continue;
    const pts = rail.line.map((p) => proj.project(p));
    const dist = cumulative(pts);
    const L = dist[dist.length - 1];
    const up = rail.bridge || rail.layer > 0;
    const h = up ? 9 * Math.max(1, rail.layer > 0 ? Math.min(rail.layer, 2) * 0.75 : 1) : 0;
    const heights = up && L > 120 ? dist.map(() => h) : dist.map(() => (up ? Math.min(h, 2) : 0));
    out.push({ rail, pts, heights, dist, length: L });

    const tram = rail.kind === 'tram';
    if (heights[0] > 3) {
      ribbon(elevated.setColor('#b7b1a6'), pts, heights, 9, { skirt: 1.6 });
      // Parapets.
      for (const side of [-1, 1]) {
        ribbon(elevated.setColor('#c9c3b8'), pts, heights.map((y) => y + 0.9), 0.35, { offset: side * 4.3, skirt: 0.9 });
      }
      sampleAlong(pts, 30, (x, z) => pillars.push([x, z, h - 1.6, 2.2]));
    } else if (!tram) {
      ribbon(ballast.setColor('#9c948a'), pts, heights.map((y) => y + 0.03), 4.2);
    }
    const target = heights[0] > 3 ? elevated : ballast;
    for (const side of [-1, 1]) {
      for (const gauge of heights[0] > 3 ? [-1.9, 1.9] : [0]) {
        ribbon(target.setColor('#5d5a57'), pts, heights.map((y) => y + 0.12), 0.18, { offset: gauge + side * 0.72 });
      }
    }
  }
  if (ballast.empty) return { paths: out };
  // Ground-level tracks are drawn as a flat layer like roads.
  const m = new THREE.Mesh(ballast.build(), new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false }));
  m.renderOrder = -6;
  m.receiveShadow = true;
  m.name = 'rails';
  return { paths: out, ballast: m };
}

/** Inserts vertices so that no segment is longer than `step` metres. */
export function densify(pts: XZ[], step: number): XZ[] {
  const out: XZ[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/**
 * Underpass (hầm chui): open-cut ramps are drawn with their road surface going down between
 * retaining walls; where the tunnel is covered, only a dark band on the surface shows its course,
 * and a portal face closes each ramp.
 */
function buildTunnel(road: Road, pts: XZ[], heights: number[], ground: MeshBuilder, walls: MeshBuilder, cover: MeshBuilder) {
  const runs: { open: boolean; from: number; to: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const open = heights[i] > TUNNEL_COVERED;
    const last = runs[runs.length - 1];
    if (last && last.open === open) last.to = i;
    else runs.push({ open, from: Math.max(0, i - 1), to: i });
  }
  for (const run of runs) {
    const p = pts.slice(run.from, run.to + 1);
    const h = heights.slice(run.from, run.to + 1);
    if (p.length < 2) continue;
    if (run.open) {
      ribbon(ground.setColor(ROAD_COLORS[road.cls]), p, h, road.width);
      for (const side of [-1, 1]) {
        // Dark cut walls going down to the road, a light coping on top.
        ribbon(walls.setColor('#6f6c66'), p, p.map(() => 0.65), 0.45, { offset: side * (road.width / 2 + 0.25), skirt: TUNNEL_DEPTH + 0.65 });
        ribbon(walls.setColor(PARAPET), p, p.map(() => 0.72), 0.55, { offset: side * (road.width / 2 + 0.25) });
      }
    } else {
      ribbon(cover, p, p.map(() => 0.06), road.width + 0.8);
    }
  }
  // Portal faces where an open ramp meets the covered section.
  for (let k = 1; k < runs.length; k++) {
    const i = runs[k].from;
    const j = Math.min(i + 1, pts.length - 1);
    const [x, z] = pts[i];
    const dx = pts[j][0] - x, dz = pts[j][1] - z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len * (road.width / 2 + 0.5), nz = dx / len * (road.width / 2 + 0.5);
    const y0 = heights[i];
    const face = (yb: number, yt: number) => walls.quad({ x: x - nx, y: yb, z: z - nz }, { x: x + nx, y: yb, z: z + nz }, { x: x + nx, y: yt, z: z + nz }, { x: x - nx, y: yt, z: z - nz });
    walls.setColor('#16181d');
    face(y0, -0.6);
    walls.setColor(PARAPET);
    face(-0.6, 0.8);
  }
}

export function interp(dist: number[], values: number[], i: number, d: number): number {
  const a = dist[i];
  const b = dist[i + 1] ?? a;
  const t = b > a ? (d - a) / (b - a) : 0;
  return values[i] + ((values[i + 1] ?? values[i]) - values[i]) * Math.min(1, Math.max(0, t));
}

/** Position on a path at distance d (with optional lateral offset to the right). */
export function pointAt(path: { pts: XZ[]; heights: number[]; dist: number[] }, d: number, offset: number, out: THREE.Vector3, dir: THREE.Vector3) {
  const { pts, dist, heights } = path;
  let lo = 0;
  let hi = dist.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] <= d) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const seg = dist[hi] - dist[lo] || 1;
  const t = Math.min(1, Math.max(0, (d - dist[lo]) / seg));
  const dx = (b[0] - a[0]) / seg;
  const dz = (b[1] - a[1]) / seg;
  const y = heights[lo] + (heights[hi] - heights[lo]) * t;
  out.set(a[0] + (b[0] - a[0]) * t - dz * offset, y, a[1] + (b[1] - a[1]) * t + dx * offset);
  dir.set(dx, (heights[hi] - heights[lo]) / seg, dz).normalize();
}
