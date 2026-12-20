import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { crownGeometry, lampGeometry } from '../src/scene/landscape';
import { carVariantGeometry, vehicleGeometry } from '../src/scene/traffic';
import type { VehicleKind } from '../src/scene/trafficModel';
import { LocalProjection } from '../src/geo/projection';
import type { AreaFeature, Waterway } from '../src/data/types';
import { buildWaterDampField, createGroundAOUniforms, createWaterDampUniforms, waterDampTexture, type WaterDampUniforms } from '../src/scene/groundAO';
import { patchGroundTone } from '../src/scene/visualPatches';
import { patchRoadWear } from '../src/scene/roads';
import { surfaceMaterial } from '../src/scene/realistic';
import { deserializeObjects, serializeObject } from '../src/scene/serialize';
import { AmbientAudio, clampVolume, gainsForEnvironment, masterGainFor, volumeToGain } from '../src/scene/ambientAudio';

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** Vertices belonging to spinning wheels (limb tags 4 front / 5 rear). */
const wheelVerts = (g: THREE.BufferGeometry) => {
  const limb = g.getAttribute('limb') as THREE.BufferAttribute;
  let n = 0;
  for (let i = 0; i < limb.count; i++) if (limb.getX(i) === 4 || limb.getX(i) === 5) n++;
  return n;
};

describe('REALISM ROUND 7 — Part A: crown interior-face cull', () => {
  // The three crown lobes (landscape.ts crownGeometry): centre + radii
  // (r, r·squash, r). A face is culled iff its centroid lies inside
  // another lobe's ellipsoid shrunk by 0.80.
  const LOBES = [
    { c: [0, 4.2, 0], r: [1.9, 1.9, 1.9] },
    { c: [1.05, 3.75, 0.35], r: [1.05, 1.05 * 0.8, 1.05] },
    { c: [-0.95, 3.95, -0.55], r: [0.95, 0.95 * 0.8, 0.95] },
  ];
  const SHRINK = 0.8;
  const inside = (x: number, y: number, z: number, o: (typeof LOBES)[number]) => {
    const dx = (x - o.c[0]) / (o.r[0] * SHRINK);
    const dy = (y - o.c[1]) / (o.r[1] * SHRINK);
    const dz = (z - o.c[2]) / (o.r[2] * SHRINK);
    return dx * dx + dy * dy + dz * dz < 1;
  };

  it('crown is 19 tris (R91: droop form + 0.88 cull; was 23, originally 36)', () => {
    const g = crownGeometry();
    expect(tris(g)).toBe(19);
    expect(g.getAttribute('color')).toBeDefined();
    expect(g.getAttribute('normal')).toBeDefined();
    g.dispose();
  });

  it('no kept face centroid lies inside more than one shrunk lobe ellipsoid (its own)', () => {
    // A kept face may sit inside its OWN lobe's shrunk ellipsoid (face
    // centroids sit near the surface), but never inside another lobe's —
    // that is exactly the cull condition, so any kept centroid inside
    // ≥2 shrunk ellipsoids would have been culled whatever lobe owned it.
    const g = crownGeometry();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    expect(g.index).toBeNull(); // non-indexed: 3 consecutive verts per face
    for (let t = 0; t < pos.count / 3; t++) {
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < 3; k++) {
        cx += pos.getX(t * 3 + k) / 3;
        cy += pos.getY(t * 3 + k) / 3;
        cz += pos.getZ(t * 3 + k) / 3;
      }
      const containing = LOBES.filter((o) => inside(cx, cy, cz, o)).length;
      expect(containing, `face ${t}`).toBeLessThanOrEqual(1);
    }
    g.dispose();
  });

  it('cull preserves the silhouette: bounding box identical to the unculled crown', () => {
    const g = crownGeometry();
    g.computeBoundingBox();
    const b = g.boundingBox!;
    // Unculled (pre-R7) extents, pinned: culled faces are interior, so
    // every extreme vertex survives on a kept face.
    expect(b.min.x).toBeCloseTo(-1.6177446842193604, 6); // ROUND 91 droop/lump extents
    expect(b.min.y).toBeCloseTo(2.027123212814331, 6);
    expect(b.min.z).toBeCloseTo(-1.7521895170211792, 6);
    expect(b.max.x).toBeCloseTo(2.0452113151550293, 6);
    expect(b.max.y).toBeCloseTo(5.761590003967285, 6);
    expect(b.max.z).toBeCloseTo(1.7521895170211792, 6);
    g.dispose();
  });
});

describe('REALISM ROUND 7 — Part A: wheel caps 8→6 (car/bus/truck only)', () => {
  it('per-kind totals: car/bus/truck −8 (4 side wheels × −2), others unchanged', () => {
    expect(tris(vehicleGeometry('car'))).toBe(518); // was 210
    expect(tris(vehicleGeometry('bus'))).toBe(528); // was 220
    expect(tris(vehicleGeometry('truck'))).toBe(554); // was 216
    expect(tris(vehicleGeometry('moto'))).toBe(396); // seg-6 wheels, untouched
    expect(tris(vehicleGeometry('bicycle'))).toBe(272); // seg-6 wheels, untouched
    expect(tris(vehicleGeometry('tempu'))).toBe(438); // seg-6 wheels, untouched
    expect(tris(carVariantGeometry(0))).toBe(518); // was 210
    expect(tris(carVariantGeometry(1))).toBe(578); // was 250
    expect(tris(carVariantGeometry(2))).toBe(544); // was 236
    expect(tris(carVariantGeometry(3))).toBe(524); // was 216
  });

  it('wheel vertex counts pin the R90 dished side wheel (8-seg band + dish cap)', () => {
    // R90: side wheel band 16 tris + dished cap 24 tris = 40 tris
    // = 120 verts (was 22 tris / 66 verts pre-R90).
    for (const kind of ['car', 'bus', 'truck'] as VehicleKind[]) {
      const g = vehicleGeometry(kind);
      expect(wheelVerts(g), kind).toBe(4 * 120);
      g.dispose();
    }
    // Centre-line moto wheels: 8-seg band + both caps = 32 tris.
    expect(wheelVerts(vehicleGeometry('moto'))).toBe(2 * 96);
    // Bicycle keeps 6-seg centre wheels: 24 tris = 72 verts each.
    expect(wheelVerts(vehicleGeometry('bicycle'))).toBe(2 * 72);
    // Tempu: centre front 8-seg (96) + two 8-seg side rears (72 each).
    expect(wheelVerts(vehicleGeometry('tempu'))).toBe(96 + 2 * 72);
  });

  it('6-seg caps still land flat on y=0 (flat-down contact logic preserved)', () => {
    for (const kind of ['car', 'bus', 'truck'] as VehicleKind[]) {
      const g = vehicleGeometry(kind);
      g.computeBoundingBox();
      expect(Math.abs(g.boundingBox!.min.y), `${kind} ground contact`).toBeLessThan(0.002);
      g.dispose();
    }
  });
});

describe('REALISM ROUND 7 — Part A: lamp pole 4→3 sides', () => {
  it('lamp geometry budgets: 12 tris single-arm, 18 double-arm (was 14/20)', () => {
    expect(tris(lampGeometry(false))).toBe(12);
    expect(tris(lampGeometry(true))).toBe(18);
    const g = lampGeometry(true);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeCloseTo(2.6, 1);
    expect(g.boundingBox!.max.y).toBeCloseTo(6, 1); // pole height unchanged
    g.dispose();
  });
});

/** Run a material's onBeforeCompile against a fake shader carrying every include the patches touch (R3 pattern). */
function compile(mat: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> } {
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n#include <dithering_fragment>\n}',
    uniforms: {} as Record<string, unknown>,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader as unknown as { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> };
}

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);
type XZ2 = [number, number];
const mkWaterway = (id: string, pts: XZ2[], width: number, intermittent = false): Waterway => ({
  id,
  line: pts.map(([x, z]) => proj.unproject(x, z)),
  width,
  ...(intermittent ? { intermittent: true } : {}),
});
const mkWaterArea = (id: string, cx: number, cz: number, w: number, d: number): AreaFeature => ({
  id,
  polygon: [[
    proj.unproject(cx - w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz + d / 2),
    proj.unproject(cx - w / 2, cz + d / 2),
  ]],
  kind: 'water',
});

describe('REALISM ROUND 7 — Part B: water-damp ground field', () => {
  const at = (field: { data: Uint8Array; size: number }, x: number, z: number) => {
    const c = Math.min(field.size - 1, Math.max(0, Math.floor(((x + 100) / 200) * field.size)));
    const r = Math.min(field.size - 1, Math.max(0, Math.floor(((z + 100) / 200) * field.size)));
    return field.data[r * field.size + c];
  };

  it('is 0 on the water, 255 far away, and rises monotonically from the bank', () => {
    const field = buildWaterDampField([mkWaterway('wd/1', [[-80, 0], [80, 0]], 4)], [], proj, 200, 200, 256)!;
    expect(field).not.toBeNull();
    expect(at(field, 0, 0)).toBe(0); // on the centreline
    expect(at(field, -99, -99)).toBe(255); // far corner
    // Monotonic non-decreasing along +z from the bank (z=2) outward.
    let prev = -1;
    for (let z = 2; z <= 12; z += 1) {
      const v = at(field, 0, z);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(at(field, 0, 12)).toBe(255); // beyond the 6 m falloff (texel ~0.78 m)
    expect(at(field, 0, 3)).toBeLessThan(128); // just off the bank: still damp
  });

  it('rasterises water area polygons (ponds) as water', () => {
    const field = buildWaterDampField([], [mkWaterArea('wd/pond', 30, -20, 20, 16)], proj, 200, 200, 256)!;
    expect(field).not.toBeNull();
    expect(at(field, 30, -20)).toBe(0);
    expect(at(field, -99, 99)).toBe(255);
  });

  it('returns null with no water (intermittent dry beds excluded) and is deterministic', () => {
    expect(buildWaterDampField([], [], proj, 200, 200, 64)).toBeNull();
    expect(buildWaterDampField([mkWaterway('wd/dry', [[-50, 0], [50, 0]], 3, true)], [], proj, 200, 200, 64)).toBeNull();
    const ws = [mkWaterway('wd/2', [[-60, 10], [0, -15], [60, 10]], 6), mkWaterway('wd/3', [[-20, -70], [-20, 70]], 2)];
    const a = buildWaterDampField(ws, [mkWaterArea('wd/p2', 40, 40, 14, 14)], proj, 200, 200, 128)!;
    const b = buildWaterDampField(ws, [mkWaterArea('wd/p2', 40, 40, 14, 14)], proj, 200, 200, 128)!;
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  });

  it('builds a mipmapped red-channel texture at field size (AO shape)', () => {
    const field = buildWaterDampField([mkWaterway('wd/4', [[-40, 0], [40, 0]], 5)], [], proj, 100, 100, 64)!;
    const tex = waterDampTexture(field);
    expect(tex.image.width).toBe(64);
    expect(tex.image.height).toBe(64);
    expect(tex.format).toBe(THREE.RedFormat);
    tex.dispose();
  });
});

describe('REALISM ROUND 7 — Part B: water-damp shader hooks', () => {
  it('stylised ground samples the field at strength 0; roads never do (bridges stay dry)', () => {
    const ground = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(ground);
    const sg = compile(ground);
    expect(sg.fragmentShader).toContain('uWaterDamp');
    expect(sg.fragmentShader).toContain('uWaterDampStrength');
    expect(sg.uniforms.uWaterDamp).toBeDefined();
    expect((ground.userData.waterDampUniforms as WaterDampUniforms).uWaterDampStrength.value).toBe(0);
    const road = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchRoadWear(road);
    const sr = compile(road);
    expect(sr.fragmentShader).toContain('uGroundAO'); // road AO unchanged
    expect(sr.fragmentShader).not.toContain('uWaterDamp');
    expect(road.userData.waterDampUniforms).toBeUndefined();
    ground.dispose();
    road.dispose();
  });

  it('real soil/greens sample the field; real asphalt/pavers do not', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    orig.userData.groundAOUniforms = createGroundAOUniforms();
    orig.userData.waterDampUniforms = createWaterDampUniforms();
    const soil = surfaceMaterial(orig, 'soil');
    expect(compile(soil).fragmentShader).toContain('uWaterDamp');
    expect(soil.customProgramCacheKey()).toContain('WD');
    const greens = surfaceMaterial(orig, 'greens');
    expect(compile(greens).fragmentShader).toContain('uWaterDamp');
    const asphalt = surfaceMaterial(orig, 'asphalt');
    const sa = compile(asphalt).fragmentShader;
    expect(sa).toContain('uGroundAO'); // asphalt keeps contact AO
    expect(sa).not.toContain('uWaterDamp'); // …but never the damp field
    const pavers = surfaceMaterial(orig, 'pavers');
    expect(compile(pavers).fragmentShader).not.toContain('uWaterDamp');
    // Without the uniforms on the source, soil stays unpatched.
    const bare = new THREE.MeshLambertMaterial({ vertexColors: true });
    const bareSoil = surfaceMaterial(bare, 'soil');
    expect(compile(bareSoil).fragmentShader).not.toContain('uWaterDamp');
    soil.dispose(); greens.dispose(); asphalt.dispose(); pavers.dispose(); bareSoil.dispose(); orig.dispose(); bare.dispose();
  });

  it('survives the worker boundary: serialize/deserialize re-creates the damp uniforms at strength 0', () => {
    const group = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(mat);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 1, 10), mat);
    mesh.name = 'ground';
    group.add(mesh);
    const { objects } = serializeObject(group);
    const back = deserializeObjects(objects);
    let found: THREE.Material | undefined;
    back.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) found = m.material as THREE.Material;
    });
    expect(found).toBeDefined();
    const dampU = found!.userData.waterDampUniforms as WaterDampUniforms | undefined;
    expect(dampU).toBeDefined();
    expect(dampU!.uWaterDampStrength.value).toBe(0);
    mat.dispose();
  });
});

describe('REALISM ROUND 7 — Part B: city-wide pothole patches', () => {
  it('stylised road wear carries the city-wide potholes beside the crack network', () => {
    const road = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchRoadWear(road);
    const s = compile(road).fragmentShader;
    expect(s).toContain('potCity');
    expect(s).toContain('crackFade'); // distance-faded like the cracks
    road.dispose();
  });

  it('real asphalt carries matching matte potholes; real soil does not', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    const asphalt = surfaceMaterial(orig, 'asphalt');
    expect(compile(asphalt).fragmentShader).toContain('potCity');
    const soil = surfaceMaterial(orig, 'soil');
    expect(compile(soil).fragmentShader).not.toContain('potCity');
    asphalt.dispose(); soil.dispose(); orig.dispose();
  });
});

describe('REALISM ROUND 7 — Part B: ambient sound pure logic', () => {
  it('water gain rises monotonically with proximity; town is higher by day', () => {
    const w0 = gainsForEnvironment(0, 1).water;
    const w1 = gainsForEnvironment(0.5, 1).water;
    const w2 = gainsForEnvironment(1, 1).water;
    expect(w1).toBeGreaterThan(w0);
    expect(w2).toBeGreaterThan(w1);
    expect(gainsForEnvironment(0, 1).town).toBeGreaterThan(gainsForEnvironment(0, 0).town);
    // Wind/nature are gentle constants.
    expect(gainsForEnvironment(0, 0).wind).toBe(gainsForEnvironment(1, 1).wind);
    expect(gainsForEnvironment(0, 0).nature).toBe(gainsForEnvironment(1, 1).nature);
  });

  it('every layer gain stays at or below the 0.15 cap across the environment grid', () => {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      for (const d of [0, 0.5, 1]) {
        const g = gainsForEnvironment(p, d);
        for (const v of [g.wind, g.water, g.town, g.nature]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(0.15);
        }
      }
    }
    // Out-of-range inputs clamp instead of exploding.
    expect(gainsForEnvironment(5, -2).water).toBe(gainsForEnvironment(1, 0).water);
    expect(gainsForEnvironment(Number.NaN, Number.NaN).town).toBe(gainsForEnvironment(0, 0).town);
  });

  it('volume clamps, follows a perceptual curve, and mute forces the master to 0', () => {
    expect(clampVolume(-1)).toBe(0);
    expect(clampVolume(2)).toBe(1);
    expect(clampVolume(Number.NaN)).toBe(0);
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(1)).toBe(1);
    expect(volumeToGain(0.5)).toBeLessThan(0.5); // square law: quiet lower half
    expect(volumeToGain(0.75)).toBeGreaterThan(volumeToGain(0.5));
    expect(masterGainFor(0.5, true)).toBe(0);
    expect(masterGainFor(0.5, false)).toBe(volumeToGain(0.5));
    expect(masterGainFor(1, true)).toBe(0);
  });
});

class FakeParam {
  value = 0;
  calls: [number, number, number][] = [];
  setTargetAtTime(v: number, t: number, tc: number) {
    this.calls.push([v, t, tc]);
    this.value = v;
  }
}
class FakeNode {
  connects = 0;
  disconnects = 0;
  connect() { this.connects++; }
  disconnect() { this.disconnects++; }
}
class FakeGain extends FakeNode { gain = new FakeParam(); }
class FakeFilter extends FakeNode { type = ''; frequency = new FakeParam(); Q = new FakeParam(); }
class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  playbackRate = new FakeParam(); // R98 per-layer decorrelation
  started = 0;
  stopped = 0;
  start() { this.started++; }
  stop() { this.stopped++; }
}
class FakeOsc extends FakeNode {
  type = '';
  frequency = new FakeParam();
  started = 0;
  stopped = 0;
  start() { this.started++; }
  stop() { this.stopped++; }
}
class FakeContext {
  sampleRate = 8000;
  currentTime = 0;
  state = 'running';
  destination = new FakeNode();
  suspends = 0;
  sources: FakeSource[] = [];
  gains: FakeGain[] = [];
  filters: FakeFilter[] = [];
  oscs: FakeOsc[] = [];
  createBuffer(_ch: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  createBiquadFilter() { const f = new FakeFilter(); this.filters.push(f); return f; }
  createGain() { const g = new FakeGain(); this.gains.push(g); return g; }
  createOscillator() { const o = new FakeOsc(); this.oscs.push(o); return o; }
  suspend() { this.suspends++; this.state = 'suspended'; return Promise.resolve(); }
  resume() { this.state = 'running'; return Promise.resolve(); }
}

describe('REALISM ROUND 7 — Part B: AmbientAudio graph (fake context)', () => {
  const mkAudio = () => {
    const fake = new FakeContext();
    let factoryCalls = 0;
    const audio = new AmbientAudio({
      createContext: () => {
        factoryCalls++;
        return fake as unknown as AudioContext;
      },
    });
    return { fake, audio, factoryCalls: () => factoryCalls };
  };

  it('start builds the layered graph; double start/stop are safe; stop suspends and disconnects', () => {
    const { fake, audio, factoryCalls } = mkAudio();
    expect(audio.running).toBe(false);
    expect(audio.start()).toBe(true);
    expect(audio.running).toBe(true);
    expect(factoryCalls()).toBe(1);
    // R98: one decorrelated source per layer (was 1 shared mono).
    // R146: +1 bazaar-murmur layer = 5 sources.
    expect(fake.sources).toHaveLength(5);
    expect(fake.sources[0].started).toBe(1);
    expect(fake.sources[0].loop).toBe(true);
    expect(fake.filters.map((f) => f.type)).toEqual(['lowpass', 'bandpass', 'lowpass', 'highpass', 'bandpass']); // R146 murmur
    expect(fake.filters.map((f) => f.frequency.value)).toEqual([400, 800, 180, 2500, 520]); // R146
    expect(fake.oscs).toHaveLength(3); // wind + nature swells + R146 murmur breathe
    // Double start: no rebuild, no second context.
    expect(audio.start()).toBe(true);
    expect(factoryCalls()).toBe(1);
    expect(fake.sources).toHaveLength(5); // R146
    audio.stop();
    expect(audio.running).toBe(false);
    expect(fake.sources[0].stopped).toBe(1);
    expect(fake.suspends).toBe(1);
    expect(fake.sources[0].disconnects).toBeGreaterThan(0);
    audio.stop(); // safe while stopped
    expect(fake.suspends).toBe(1);
    // Start again rebuilds cleanly on the same context.
    expect(audio.start()).toBe(true);
    expect(fake.sources).toHaveLength(10); // R98 4 + R146 murmur = 5 per rebuild
    expect(audio.running).toBe(true);
    audio.stop();
  });

  it('setEnvironment applies the pure gains and throttles rapid calls', () => {
    const { fake, audio } = mkAudio();
    audio.start();
    const internals = audio as unknown as { lastEnvAt: number };
    internals.lastEnvAt = 0; // defeat the start-time stamp so the next call applies
    audio.setEnvironment({ waterProximity: 1, dayFactor: 0 });
    // gains[0] is the master; layer gains follow in wind/water/town/nature order.
    const layers = fake.gains.slice(1, 5);
    const last = (g: FakeGain) => g.gain.calls[g.gain.calls.length - 1]?.[0];
    const expected = gainsForEnvironment(1, 0);
    expect(last(layers[0])).toBeCloseTo(expected.wind, 6);
    expect(last(layers[1])).toBeCloseTo(expected.water, 6);
    expect(last(layers[2])).toBeCloseTo(expected.town, 6);
    expect(last(layers[3])).toBeCloseTo(expected.nature, 6);
    const counts = layers.map((g) => g.gain.calls.length);
    audio.setEnvironment({ waterProximity: 0, dayFactor: 1 }); // <250 ms later: ignored
    expect(layers.map((g) => g.gain.calls.length)).toEqual(counts);
    audio.stop();
  });

  it('volume and mute drive the master gain', () => {
    const { fake, audio } = mkAudio();
    audio.setVolume(2);
    expect(audio.volume).toBe(1);
    audio.setVolume(0.5);
    expect(audio.currentMasterGain()).toBe(volumeToGain(0.5));
    audio.setMuted(true);
    expect(audio.currentMasterGain()).toBe(0);
    audio.start();
    const master = fake.gains[0];
    audio.setMuted(false);
    expect(master.gain.calls[master.gain.calls.length - 1][0]).toBe(volumeToGain(0.5));
    audio.setMuted(true);
    expect(master.gain.calls[master.gain.calls.length - 1][0]).toBe(0);
    audio.stop();
  });

  it('without an AudioContext the constructor never throws and start no-ops false', () => {
    const noCtx = new AmbientAudio({ createContext: () => null });
    expect(noCtx.start()).toBe(false);
    expect(noCtx.running).toBe(false);
    noCtx.stop(); // safe
    const dflt = new AmbientAudio(); // node has no AudioContext
    expect(dflt.start()).toBe(false);
    expect(dflt.running).toBe(false);
  });
});
