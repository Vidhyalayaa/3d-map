import { describe, expect, it } from 'vitest';
import { buildRaceRoute } from '../src/scene/raceRoute';
import type { RoadPath } from '../src/scene/roads';
import type { Road } from '../src/data/types';

const road = (id: string, pts: [number, number][], extra: Partial<Road> = {}, heights = pts.map(() => 0)): RoadPath => {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, line: [], cls: 'residential', width: 6, lanes: 2, oneway: false, layer: 0, bridge: false, tunnel: false, ...extra }, pts, heights, dist, length: dist[dist.length - 1] };
};

describe('road race route', () => {
  it('keeps bends and elevations, connects nearby endpoints, and excludes disconnected roads', () => {
    const route = buildRaceRoute([
      road('start', [[0, 0], [10, 0], [10, 10]], {}, [0, 1, 2]),
      road('connected', [[10, 10], [20, 10]]),
      road('remote', [[500, 0], [510, 0]]),
    ], 0);
    // A two-metre endpoint discrepancy is permitted; mapped vertices are retained.
    expect(route.map(p => p.toArray())).toEqual([[0, .25, 0], [10, 1.25, 0], [10, 2.25, 10], [10, .25, 10], [20, .25, 10]]);
    expect(route.every(p => p.x < 500)).toBe(true);
  });

  it('allows reverse traversal only on two-way roads', () => {
    const a = road('a', [[0, 0], [20, 0]]);
    const b = road('b', [[30, 0], [20, 0]], { oneway: true });
    expect(buildRaceRoute([a, b], 0).at(-1)?.x).toBe(20);
    b.road.oneway = false;
    expect(buildRaceRoute([a, b], 0).at(-1)?.x).toBe(30);
  });

  it('excludes tunnels and footpaths and does not connect grade-separated endpoints', () => {
    const a = road('a', [[0, 0], [20, 0]]);
    expect(buildRaceRoute([a, road('tunnel', [[20, 0], [30, 0]], { tunnel: true }), road('walk', [[20, 0], [30, 0]], { cls: 'path' }), road('bridge', [[20, 0], [30, 0]], { bridge: true }, [8, 8])], 0).at(-1)?.x).toBe(20);
    expect(buildRaceRoute([road('walk', [[0, 0], [20, 0]], { cls: 'path' })])).toEqual([]);
  });

  it('selects the longest start, follows the straightest continuation, and caps course distance', () => {
    const route = buildRaceRoute([
      road('short', [[100, 100], [110, 100]]),
      road('start', [[0, 0], [100, 0]]),
      road('turn', [[100, 0], [100, 30]]),
      road('straight', [[100, 0], [150, 0]]),
    ]);
    expect(route[0].toArray()).toEqual([0, .25, 0]);
    expect(route.at(-1)?.toArray()).toEqual([150, .25, 0]);
    expect(buildRaceRoute([road('long', [[0, 0], [2000, 0]])]).at(-1)?.x).toBe(1500);
  });
});
