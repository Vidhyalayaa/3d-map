import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector2, Vector3 } from 'three';
import {
  WaterIndex, SwimState, SplashPool, LadderClimb, findMantle, mantlePose,
  waterPace, currentPush, swimEyeY, swimBodyPose,
  SWIM_DEPTH, type ClimbCollider,
} from '../src/scene/swimClimb';
import { Explore } from '../src/scene/explore';
import { LocalProjection } from '../src/geo/projection';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CityData } from '../src/data/types';

const pond = (cx: number, cz: number, half: number) => ({
  rings: [[[cx - half, cz - half], [cx + half, cz - half], [cx + half, cz + half], [cx - half, cz + half]] as [number, number][]],
});

describe('round 76 water index (existing data geometry only)', () => {
  it('pond depth is 0 at the bank and swimmable in the middle', () => {
    const idx = new WaterIndex([pond(0, 0, 20)], []);
    expect(idx.sample(100, 100)).toBeNull();
    const edge = idx.sample(0, -19.5)!;
    expect(edge.kind).toBe('pond');
    expect(edge.depth).toBeLessThan(0.12);
    const mid = idx.sample(0, 0)!;
    expect(mid.depth).toBeGreaterThan(SWIM_DEPTH);
    expect(mid.surfaceY).toBe(0);
    expect(mid.bedY).toBeCloseTo(-mid.depth);
    expect(mid.flowX).toBe(0);
  });

  it('small pond stays wadeable; holes stay dry', () => {
    const small = new WaterIndex([pond(0, 0, 4)], []);
    expect(small.sample(0, 0)!.depth).toBeLessThan(SWIM_DEPTH);
    const holed = new WaterIndex([{
      rings: [pond(0, 0, 20).rings[0], pond(0, 0, 5).rings[0]],
    }], []);
    expect(holed.sample(0, 0)).toBeNull();
    expect(holed.sample(0, -12)).not.toBeNull();
  });

  it('river/canal/stream depth follows mapped width; intermittent is dry', () => {
    const river = new WaterIndex([], [{ pts: [[-100, 0], [100, 0]], width: 34 }]);
    const mid = river.sample(0, 0)!;
    expect(mid.kind).toBe('river');
    expect(mid.depth).toBeCloseTo(3.0, 1);
    expect(mid.flowX).toBeGreaterThan(0); // downstream = data direction
    expect(river.sample(0, 16.5)!.depth).toBeLessThan(0.35); // bank shallows
    expect(river.sample(0, 18)).toBeNull();
    const canal = new WaterIndex([], [{ pts: [[-50, 0], [50, 0]], width: 12 }]);
    expect(canal.sample(0, 0)!.kind).toBe('canal');
    expect(canal.sample(0, 0)!.depth).toBeGreaterThan(SWIM_DEPTH);
    const stream = new WaterIndex([], [{ pts: [[-50, 0], [50, 0]], width: 3 }]);
    expect(stream.sample(0, 0)!.kind).toBe('stream');
    expect(stream.sample(0, 0)!.depth).toBeLessThan(SWIM_DEPTH); // wade only
    const dry = new WaterIndex([], [{ pts: [[-50, 0], [50, 0]], width: 12, intermittent: true }]);
    expect(dry.size).toBe(0);
    expect(dry.sample(0, 0)).toBeNull();
  });

  it('current push is gentle and always escapable upstream', () => {
    const river = new WaterIndex([], [{ pts: [[-100, 0], [100, 0]], width: 60 }]);
    const s = river.sample(0, 0)!;
    const push = currentPush(s, 'swim');
    expect(Math.hypot(push.x, push.z)).toBeLessThan(waterPace('swim', s.depth, false));
    expect(currentPush(s, 'dry')).toEqual({ x: 0, z: 0 });
    expect(currentPush(null, 'swim')).toEqual({ x: 0, z: 0 });
  });
});

describe('round 76 swim state', () => {
  const sample = (depth: number) => ({
    kind: 'pond' as const, depth, surfaceY: 0, bedY: -depth, flowX: 0, flowZ: 0, edgeDist: 5,
  });

  it('walk -> wade -> swim -> wade -> dry with hysteresis and splashes', () => {
    const swim = new SwimState();
    expect(swim.update(null, 0.1, 0).mode).toBe('dry');
    const enter = swim.update(sample(0.5), 0.1, 1);
    expect(enter.mode).toBe('wade');
    expect(enter.entered).toBe(true);
    expect(swim.update(sample(1.6), 0.1, 1).mode).toBe('swim');
    // Hysteresis: 1.1 m keeps swimming, 0.9 m drops to wade.
    expect(swim.update(sample(1.1), 0.1, 1).mode).toBe('swim');
    expect(swim.update(sample(0.9), 0.1, 1).mode).toBe('wade');
    const exit = swim.update(null, 0.1, 1);
    expect(exit.mode).toBe('dry');
    expect(exit.exited).toBe(true);
    expect(swim.wet).toBeGreaterThan(0.5);
  });

  it('pace: swim slower than walk/run, wade slows with depth', () => {
    expect(waterPace('swim', 2, false)).toBeLessThan(2);
    expect(waterPace('swim', 2, true)).toBeLessThan(5);
    expect(waterPace('wade', 1.2, false)).toBeLessThan(waterPace('wade', 0.2, false));
    expect(waterPace('dry', 0, false)).toBe(0);
  });

  it('eye stays above the surface; body pose prone swimming, feet on bed wading', () => {
    for (let p = 0; p < 20; p++) expect(swimEyeY(0, p * 0.7)).toBeGreaterThan(0.25);
    const swimPose = swimBodyPose('swim', 2, 1, 1.5);
    expect(swimPose.pitch).toBeLessThan(-1);
    expect(swimPose.backShift).toBeGreaterThan(0.5);
    const wadePose = swimBodyPose('wade', 0.8, 0, 1);
    expect(wadePose.rootY).toBeCloseTo(-0.8);
    expect(swimBodyPose('dry', 0, 0, 0).pitch).toBe(0);
  });

  it('stroke splashes fire while moving, not while still', () => {
    const swim = new SwimState();
    swim.update(sample(2), 0.1, 0);
    let strokes = 0;
    for (let i = 0; i < 30; i++) if (swim.update(sample(2), 0.1, 1.4).stroke) strokes++;
    expect(strokes).toBeGreaterThan(2);
    const still = new SwimState();
    still.update(sample(2), 0.1, 0);
    for (let i = 0; i < 30; i++) expect(still.update(sample(2), 0.1, 0).stroke).toBe(false);
  });
});

describe('round 76 mantle / vault', () => {
  const fence: ClimbCollider = {
    ring: [[-5, -2.2], [5, -2.2], [5, -1.8], [-5, -1.8]], height: 0.9,
  };
  const blockedBy = (cols: ClimbCollider[]) => (x: number, z: number, r: number) =>
    cols.some((c) => x > Math.min(...c.ring.map((p) => p[0])) - r
      && x < Math.max(...c.ring.map((p) => p[0])) + r
      && z > Math.min(...c.ring.map((p) => p[1])) - r
      && z < Math.max(...c.ring.map((p) => p[1])) + r);

  it('mantles a 0.9 m fence, landing clear on the far side', () => {
    const plan = findMantle(0, -1.2, 0, -1, [fence], blockedBy([fence]))!;
    expect(plan).not.toBeNull();
    expect(plan.kind).toBe('mantle');
    expect(plan.landZ).toBeLessThan(-2.2);
    expect(plan.topY).toBeCloseTo(0.9);
  });

  it('running vaults a low bench; walking mantles it', () => {
    const bench: ClimbCollider = { ring: [[-1, -1.6], [1, -1.6], [1, -1.1], [-1, -1.1]], height: 0.55 };
    expect(findMantle(0, -0.6, 0, -1, [bench], blockedBy([bench]), { running: true })!.kind).toBe('vault');
    expect(findMantle(0, -0.6, 0, -1, [bench], blockedBy([bench]))!.kind).toBe('mantle');
  });

  it('refuses tall walls, thick buildings, blocked landings and kerbs', () => {
    const wall: ClimbCollider = { ...fence, height: 1.7 }; // park boundary wall
    expect(findMantle(0, -1.2, 0, -1, [wall], blockedBy([wall]))).toBeNull();
    const building: ClimbCollider = {
      ring: [[-5, -12], [5, -12], [5, -1.8], [-5, -1.8]], height: 1.1,
    };
    expect(findMantle(0, -1.2, 0, -1, [building], blockedBy([building]))).toBeNull();
    const behind: ClimbCollider = { ring: [[-5, -3.4], [5, -3.4], [5, -2.9], [-5, -2.9]], height: 2 };
    expect(findMantle(0, -1.2, 0, -1, [fence, behind], blockedBy([fence, behind]))).toBeNull();
    const kerb: ClimbCollider = { ...fence, height: 0.14 };
    expect(findMantle(0, -1.2, 0, -1, [kerb], blockedBy([kerb]))).toBeNull();
    expect(findMantle(0, 3, 0, -1, [fence], blockedBy([fence]))).toBeNull(); // too far
  });

  it('pose feet clear the top mid-traversal and land at ground', () => {
    const plan = findMantle(0, -1.2, 0, -1, [fence], blockedBy([fence]))!;
    expect(mantlePose(plan, 0).y).toBeCloseTo(0);
    expect(mantlePose(plan, 0.55).y).toBeGreaterThanOrEqual(plan.topY);
    const end = mantlePose(plan, 1);
    expect(end.y).toBeCloseTo(0);
    expect(end.z).toBeCloseTo(plan.landZ);
    expect(mantlePose(plan, 0.5).pitch).toBeLessThan(0); // forward lean
  });
});

describe('round 76 ladder volumes + splash pool', () => {
  it('generic ladder: attach faced, climb, exit top forward / bottom back', () => {
    const ladder = { x: 0, z: -2, yaw: 0, baseY: 0, topY: 3 };
    const climb = new LadderClimb();
    expect(climb.tryAttach(0, 5, 0, [ladder])).toBe(false); // too far
    expect(climb.tryAttach(0, -1.4, Math.PI, [ladder])).toBe(false); // facing away
    expect(climb.tryAttach(0, -1.4, 0, [ladder])).toBe(true);
    let r = climb.update(0.1, true, false);
    expect(r.y).toBeGreaterThan(0);
    for (let i = 0; i < 40 && !r.exited; i++) r = climb.update(0.1, true, false);
    expect(r.exited).toBe('top');
    expect(r.exitY).toBe(3);
    expect(r.exitZ).toBeLessThan(-2); // stepped forward onto structure
    expect(climb.active).toBe(false);
    expect(climb.tryAttach(0, -1.4, 0, [ladder])).toBe(true);
    climb.update(0.1, true, false);
    r = climb.update(0.5, false, true);
    expect(r.exited).toBe('bottom');
    expect(r.exitZ).toBeGreaterThan(-2);
  });

  it('splash pool spawns, falls and empties within its cap', () => {
    const pool = new SplashPool();
    pool.spawn(0, 0, 0, 1, 1.3);
    pool.update(0.05);
    expect(pool.alive).toBeGreaterThan(0);
    expect(pool.alive).toBeLessThanOrEqual(160);
    for (let i = 0; i < 30; i++) pool.update(0.1);
    expect(pool.alive).toBe(0);
    pool.spawn(0, 0, 0, 1, 0);
    pool.clear();
    expect(pool.alive).toBe(0);
  });
});

describe('round 76 explore integration', () => {
  const bbox = { south: 28.96, west: 80.17, north: 28.968, east: 80.178 };
  const proj = new LocalProjection(bbox);
  const ringAt = (cx: number, cz: number, half: number) => [
    proj.unproject(cx - half, cz - half), proj.unproject(cx + half, cz - half),
    proj.unproject(cx + half, cz + half), proj.unproject(cx - half, cz + half),
  ];

  function makeExplore(data: Partial<CityData>) {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { querySelector: () => null, hidden: false }));
    const camera = new PerspectiveCamera(65, 1, 0.15, 20000);
    const controls = { target: new Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls;
    const scene = new Scene();
    const explore = new Explore(camera, controls, scene,
      Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement);
    const full = { bbox, roads: [], buildings: [], areas: [], waterways: [], trees: [], pois: [], source: 'test', ...data } as unknown as CityData;
    return { camera, scene, explore, full };
  }

  it('walks into a data pond: wade, swim with eye at surface, exit dry far side', () => {
    const { camera, explore, full } = makeExplore({
      areas: [{ id: 'pond', kind: 'water', polygon: [ringAt(0, -32, 20)] }],
    } as Partial<CityData>);
    try {
      let splashes = 0;
      explore.onSplash = () => { splashes++; };
      explore.start('walk', full);
      expect(explore.debugSwimClimb().waterBodies).toBeGreaterThan(0);
      expect(explore.debugSwimClimb().laddersPlaced).toBe(0); // none evidenced
      camera.position.set(0, 1.6, 0);
      explore.hold('KeyW', true);
      let sawWade = false, sawSwim = false, swimEye = 0;
      for (let i = 0; i < 900; i++) {
        explore.update(0.1);
        if (explore.waterMode === 'wade') sawWade = true;
        if (explore.waterMode === 'swim') { sawSwim = true; swimEye = camera.position.y; }
        if (sawSwim && explore.waterMode === 'dry' && camera.position.z < -52) break;
      }
      expect(sawWade).toBe(true);
      expect(sawSwim).toBe(true);
      expect(swimEye).toBeGreaterThan(0.2);
      expect(swimEye).toBeLessThan(0.6);
      expect(explore.waterMode).toBe('dry'); // climbed out the far bank
      expect(splashes).toBeGreaterThan(0);
      explore.stop();
      expect(explore.waterMode).toBe('dry');
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('Space mantles over a low fence collider instead of jumping', () => {
    const { camera, explore, full } = makeExplore({});
    try {
      explore.setExtraColliders([{
        ring: [new Vector2(-5, -2.2), new Vector2(5, -2.2), new Vector2(5, -1.8), new Vector2(-5, -1.8)],
        height: 0.9,
      }]);
      explore.start('walk', full);
      camera.position.set(0, 1.6, -1.2);
      explore.update(0.05); // settle ground/prompt
      explore.hold('Space', true);
      explore.update(0.05);
      expect(explore.debugSwimClimb().mantling).toBe(true);
      explore.hold('Space', false);
      for (let i = 0; i < 20; i++) explore.update(0.1);
      expect(explore.debugSwimClimb().mantling).toBe(false);
      expect(camera.position.z).toBeLessThan(-2.4); // landed beyond the fence
      expect(camera.position.y).toBeGreaterThan(1.4); // back at eye height
      explore.stop();
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('tall wall still blocks and Space only jumps', () => {
    const { camera, explore, full } = makeExplore({});
    try {
      explore.setExtraColliders([{
        ring: [new Vector2(-5, -2.2), new Vector2(5, -2.2), new Vector2(5, -1.8), new Vector2(-5, -1.8)],
        height: 1.7,
      }]);
      explore.start('walk', full);
      camera.position.set(0, 1.6, -1.2);
      explore.update(0.05);
      explore.hold('Space', true);
      explore.update(0.05);
      expect(explore.debugSwimClimb().mantling).toBe(false);
      explore.hold('Space', false);
      explore.stop();
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });
});
