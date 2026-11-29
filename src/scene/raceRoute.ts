import { Vector3 } from 'three';
import type { RoadPath } from './roads';

const JOIN_METRES = 2;
const MAX_ROADS = 20;
const MAX_METRES = 1500;

function vertices(path: RoadPath, reverse = false): Vector3[] {
  const points = path.pts.map(([x, z], i) => new Vector3(x, (path.heights[i] ?? 0) + .25, z));
  return reverse ? points.reverse() : points;
}

/** A connected, directed course on existing road geometry, never a straight-line shortcut. */
export function buildRaceRoute(paths: RoadPath[], start?: number): Vector3[] {
  const usable = paths.map((path, index) => ({ path, index })).filter(({ path }) =>
    path.road.cls !== 'path' && !path.road.tunnel && path.pts.length > 1 &&
    path.length > 1 && path.pts.every(([x, z], i) => Number.isFinite(x) && Number.isFinite(z) && Number.isFinite(path.heights[i] ?? 0)));
  if (!usable.length) return [];
  const first = usable.find(p => p.index === start) ?? usable.reduce((a, b) => a.path.length >= b.path.length ? a : b);
  const visited = new Set<string>([first.path.road.id]);
  const route: Vector3[] = [];
  let distance = 0;
  const append = (points: Vector3[]) => {
    for (const point of points) {
      const last = route.at(-1);
      if (!last) { route.push(point); continue; }
      const span = last.distanceTo(point);
      if (span < 1e-6) continue;
      if (distance + span >= MAX_METRES) {
        route.push(last.clone().lerp(point, (MAX_METRES - distance) / span));
        distance = MAX_METRES;
        return;
      }
      route.push(point);
      distance += span;
    }
  };
  append(vertices(first.path));
  while (visited.size < MAX_ROADS && distance < MAX_METRES && route.length > 1) {
    const end = route[route.length - 1];
    const incoming = end.clone().sub(route[route.length - 2]).normalize();
    let best: { points: Vector3[]; id: string; score: number; length: number } | undefined;
    for (const { path } of usable) {
      if (visited.has(path.road.id)) continue;
      for (const reverse of path.road.oneway ? [false] : [false, true]) {
        const points = vertices(path, reverse);
        if (points[0].distanceTo(end) > JOIN_METRES) continue;
        const next = points.find(p => p.distanceTo(points[0]) > 1e-6);
        if (!next) continue;
        const score = incoming.dot(next.clone().sub(points[0]).normalize());
        if (!best || score > best.score + 1e-6 || (Math.abs(score - best.score) <= 1e-6 && path.length > best.length)) {
          best = { points, id: path.road.id, score, length: path.length };
        }
      }
    }
    if (!best) break;
    visited.add(best.id);
    append(best.points);
  }
  return route.length > 1 ? route : [];
}
