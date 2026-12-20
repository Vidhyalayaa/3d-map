import { describe, expect, it } from 'vitest';
import { Traffic, trafficGeometryCacheSize, warmTrafficGeometry } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';

function road(id: string, pts: [number, number][], cls: RoadClass, width: number): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

describe('traffic geometry warm-up', () => {
  it('stops when the budget says so and resumes where it left off', () => {
    let n = 0;
    const done = warmTrafficGeometry(() => n++ < 1);
    const after = trafficGeometryCacheSize();
    expect(done || after >= 1).toBe(true);
    expect(warmTrafficGeometry()).toBe(true);
    expect(trafficGeometryCacheSize()).toBeGreaterThanOrEqual(after);
  });

  it('covers every base the Traffic constructor clones (no cold builds left)', () => {
    expect(warmTrafficGeometry()).toBe(true);
    const before = trafficGeometryCacheSize();
    const paths = [road('w/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12), road('w/b', [[-300, 80], [300, 80]], 'tertiary', 8), road('w/c', [[0, -200], [0, 200]], 'secondary', 10)];
    const t = new Traffic(paths, [], [], 2400, 700, 'left');
    expect(trafficGeometryCacheSize()).toBe(before);
    t.group.traverse((o) => { (o as { geometry?: { dispose(): void } }).geometry?.dispose(); });
  });
});
