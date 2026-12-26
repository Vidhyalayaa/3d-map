import * as THREE from 'three';
import { type BuildingUniforms, createBuildingMaterial } from './buildings';
import { patchKerbStripes, patchMarkingWear, patchRoadWear, patchGrassBreakup } from './roads';
import { patchBarkTone, patchClothFlutter, patchCloseUpSurface, patchCrownSway, patchFoliageTone, patchGroundTone, patchParkStone, patchWaterGlint, patchWireSway } from './visualPatches';
import { patchLeafCard } from './leafCards';
import { patchEnvDetail } from './envRealism';
import { patchTextureByCode } from './texturePipeline';

/**
 * Plain-data description of the meshes built in the worker. Typed arrays are transferred,
 * not copied. Materials are described by kind + parameters because functions
 * (onBeforeCompile) cannot cross the worker boundary.
 */
export interface MaterialDesc {
  kind: 'lambert' | 'standard' | 'basic' | 'buildings';
  color: [number, number, number];
  params: Record<string, number | boolean>;
  userData: Record<string, number>;
}

export interface ObjectDesc {
  type: 'mesh' | 'instanced';
  name: string;
  attributes: Record<string, { array: Float32Array | Uint16Array | Uint32Array; itemSize: number; instanced?: boolean }>;
  index?: Uint16Array | Uint32Array;
  groups: { start: number; count: number; materialIndex: number }[];
  materials: MaterialDesc[];
  renderOrder: number;
  castShadow: boolean;
  receiveShadow: boolean;
  visible: boolean;
  matrix: number[];
  count?: number;
  instanceMatrix?: Float32Array;
  instanceColor?: Float32Array;
}

const PARAM_KEYS = [
  'vertexColors', 'depthWrite', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'flatShading',
  'roughness', 'metalness', 'toneMapped', 'transparent', 'opacity', 'side',
] as const;

/**
 * State threaded through one deserialize (one streamed tile). `buildings` lets
 * exact + prototype buildings share one uniforms object. `matCache` (PERF PLAN
 * P2, cause #8) collapses meshes with an identical material description onto one
 * material instance *within this tile*, so a tile no longer mints hundreds of
 * distinct materials/programs — the tile-attach shader-compile hitch the world
 * bench measured (200–1499 ms long tasks). The cache is per-tile on purpose:
 * sharing across tiles would let one tile's eviction dispose a material another
 * still uses (disposeSubtree disposes each material once per subtree).
 */
type DeserializeShared = { buildings?: BuildingUniforms; matCache?: Map<string, THREE.Material> };

/** Canonical key for a material description. Only materials that are identical
 *  in every field — kind, colour and all baked params/userData (which carry the
 *  tile-level spatial constants) — collapse together, so appearance is unchanged. */
function tileMaterialKey(d: MaterialDesc): string {
  const params = Object.keys(d.params).sort().map((k) => `${k}=${String(d.params[k])}`).join(',');
  const ud = Object.keys(d.userData).sort().map((k) => `${k}=${d.userData[k]}`).join(',');
  return `${d.kind}|${d.color.join('/')}|${params}|${ud}`;
}

function describeMaterial(m: THREE.Material): MaterialDesc {
  const kind: MaterialDesc['kind'] = m.userData.isBuildingMaterial
    ? 'buildings'
    : (m as THREE.MeshStandardMaterial).isMeshStandardMaterial
      ? 'standard'
      : (m as THREE.MeshBasicMaterial).isMeshBasicMaterial
        ? 'basic'
        : 'lambert';
  const params: Record<string, number | boolean> = {};
  for (const k of PARAM_KEYS) {
    const v = (m as unknown as Record<string, unknown>)[k];
    if (typeof v === 'number' || typeof v === 'boolean') params[k] = v;
  }
  const userData: Record<string, number> = {};
  for (const [k, v] of Object.entries(m.userData)) if (typeof v === 'number') userData[k] = v;
  const c = (m as THREE.MeshLambertMaterial).color;
  return { kind, color: c ? [c.r, c.g, c.b] : [1, 1, 1], params, userData };
}

/** Flattens a built group into transferable descriptions (world matrices baked per object). */
export function serializeObject(root: THREE.Object3D): { objects: ObjectDesc[]; transfer: ArrayBuffer[] } {
  const objects: ObjectDesc[] = [];
  const transfer: ArrayBuffer[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    const attributes: ObjectDesc['attributes'] = {};
    for (const [name, attr] of Object.entries(g.attributes)) {
      const a = attr as THREE.BufferAttribute;
      attributes[name] = { array: a.array as Float32Array, itemSize: a.itemSize, instanced: (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute || undefined };
      transfer.push(a.array.buffer as ArrayBuffer);
    }
    const desc: ObjectDesc = {
      type: (o as THREE.InstancedMesh).isInstancedMesh ? 'instanced' : 'mesh',
      name: o.name,
      attributes,
      index: g.index ? (g.index.array as Uint16Array | Uint32Array) : undefined,
      groups: g.groups.map((x) => ({ start: x.start, count: x.count, materialIndex: x.materialIndex ?? 0 })),
      materials: (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(describeMaterial),
      renderOrder: o.renderOrder,
      castShadow: o.castShadow,
      receiveShadow: o.receiveShadow,
      visible: o.visible,
      matrix: o.matrixWorld.toArray(),
    };
    if (g.index) transfer.push(g.index.array.buffer as ArrayBuffer);
    const inst = o as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      desc.count = inst.count;
      desc.instanceMatrix = inst.instanceMatrix.array as Float32Array;
      transfer.push(desc.instanceMatrix.buffer as ArrayBuffer);
      if (inst.instanceColor) {
        desc.instanceColor = inst.instanceColor.array as Float32Array;
        transfer.push(desc.instanceColor.buffer as ArrayBuffer);
      }
    }
    objects.push(desc);
  });
  // Shared geometries (e.g. trunks/crowns reuse nothing today) would list a buffer twice; dedupe.
  return { objects, transfer: [...new Set(transfer)] };
}

// ---------- PERF PLAN P2: shared material cache for deserialized tiles ----------
// Streamed tiles carried ~6 copies of every material (measured in game: 575
// materials, 98 distinct descriptions across 8 tiles), each with its own
// patched onBeforeCompile closure. Identical descriptions now share one
// material, reference-counted per tile so eviction only disposes it when the
// last tile using it goes. Materials that end up holding per-tile state
// (building selection uniforms, ground-AO / water-damp fields bound after
// attach) are detected on first creation and never shared.
interface SharedEntry { mat: THREE.Material; refs: number; key: string }
const sharedMaterials = new Map<string, SharedEntry>();
const sharedByMaterial = new WeakMap<THREE.Material, SharedEntry>();
const unshareable = new Set<string>();

function hasPerTileState(m: THREE.Material): boolean {
  const u = m.userData;
  return !!(u.uniforms || u.groundAOUniforms || u.waterDampUniforms);
}

function materialKey(d: MaterialDesc): string | null {
  if (d.kind === 'buildings') return null;
  try { return JSON.stringify([d.kind, d.color, d.params, d.userData]); } catch { return null; }
}

/** Per-deserialize-call acquisition: one reference per tile per material. */
type Acquired = Set<THREE.Material>;

function sharedMaterial(d: MaterialDesc, shared: DeserializeShared, acquired: Acquired | null): THREE.Material {
  const key = acquired ? materialKey(d) : null;
  if (key === null || unshareable.has(key)) return createMaterial(d, shared);
  let entry = sharedMaterials.get(key);
  if (!entry) {
    const mat = createMaterial(d, shared);
    if (hasPerTileState(mat)) { unshareable.add(key); return mat; }
    entry = { mat, refs: 0, key };
    sharedMaterials.set(key, entry);
    sharedByMaterial.set(mat, entry);
  }
  if (!acquired!.has(entry.mat)) { acquired!.add(entry.mat); entry.refs++; }
  return entry.mat;
}

/**
 * Release one tile's reference to `m`. Returns true when the caller should
 * dispose it: it was never shared, or this tile was its last user.
 */
export function releaseTileMaterial(m: THREE.Material): boolean {
  const entry = sharedByMaterial.get(m);
  if (!entry) return true;
  entry.refs--;
  if (entry.refs > 0) return false;
  sharedMaterials.delete(entry.key);
  sharedByMaterial.delete(m);
  return true;
}

/** Forget every shared material (whole-world rebuild disposes them all). */
export function clearSharedTileMaterials(): void {
  sharedMaterials.clear();
  unshareable.clear();
}

/** Bench/test hook: live shared entries and their reference counts. */
export function sharedTileMaterialStats(): { entries: number; refs: number } {
  let refs = 0;
  for (const e of sharedMaterials.values()) refs += e.refs;
  return { entries: sharedMaterials.size, refs };
}

function createMaterial(d: MaterialDesc, shared: DeserializeShared): THREE.Material {
  const tileKey = shared.matCache ? tileMaterialKey(d) : '';
  if (shared.matCache) {
    const hit = shared.matCache.get(tileKey);
    if (hit) return hit;
  }
  const m =
    d.kind === 'buildings'
      ? createBuildingMaterial(shared.buildings, !!d.params.flatShading)
      : d.kind === 'standard'
        ? new THREE.MeshStandardMaterial()
        : d.kind === 'basic'
          ? new THREE.MeshBasicMaterial()
          : new THREE.MeshLambertMaterial();
  m.setValues(d.params as THREE.MaterialParameters);
  (m as THREE.MeshLambertMaterial).color?.setRGB(d.color[0], d.color[1], d.color[2]);
  Object.assign(m.userData, d.userData);
  // Black/white kerb striping shader (roads.ts) — re-applied after the worker boundary.
  if (d.userData.kerbStripes) patchKerbStripes(m);
  // Worn road paint (roads.ts) — same treatment.
  if (d.userData.markingWear) patchMarkingWear(m);
  // Road wear shader (roads.ts) — same treatment. The bazaar, bus-park,
  // hospital, temple and campus band centres ride along as numeric userData
  // (bazaarX/bazaarZ, busParkX/busParkZ, hospitalX/hospitalZ,
  // templeX/templeZ, campusX/campusZ) when present.
  if (d.userData.roadWear) patchRoadWear(
    m,
    d.userData.bazaarRoad ? [d.userData.bazaarX, d.userData.bazaarZ] : null,
    d.userData.busParkRoad ? [d.userData.busParkX, d.userData.busParkZ] : null,
    d.userData.hospitalRoad ? [d.userData.hospitalX, d.userData.hospitalZ] : null,
    d.userData.templeRoad ? [d.userData.templeX, d.userData.templeZ] : null,
    d.userData.campusRoad ? [d.userData.campusX, d.userData.campusZ] : null,
    d.userData.lanesRoad ? { minX: d.userData.lanesMinX, maxX: d.userData.lanesMaxX, minZ: d.userData.lanesMinZ, maxZ: d.userData.lanesMaxZ } : null,
    d.userData.busStationRoad ? { minX: d.userData.bsMinX, maxX: d.userData.bsMaxX, minZ: d.userData.bsMinZ, maxZ: d.userData.bsMaxZ } : null,
    d.userData.municipalRoad ? {
      minX: d.userData.muMinX, maxX: d.userData.muMaxX, minZ: d.userData.muMinZ, maxZ: d.userData.muMaxZ,
      cityHall: d.userData.muCityR > 0 ? [d.userData.muCityX, d.userData.muCityZ] as [number, number] : null,
      multipurpose: d.userData.muMultiR > 0 ? [d.userData.muMultiX, d.userData.muMultiZ] as [number, number] : null,
    } : null,
    d.userData.districtAdminRoad ? {
      minX: d.userData.daMinX, maxX: d.userData.daMaxX, minZ: d.userData.daMinZ, maxZ: d.userData.daMaxZ,
      compound: null, anchor: [0, 0] as [number, number],
    } : null,
  );
  // Visual patches (visualPatches.ts) — same treatment.
  if (d.userData.groundTone) patchGroundTone(
    m,
    d.userData.bazaarGround ? [d.userData.bazaarX, d.userData.bazaarZ] : null,
    d.userData.busParkGround ? [d.userData.busParkX, d.userData.busParkZ] : null,
    d.userData.hospitalGround ? [d.userData.hospitalX, d.userData.hospitalZ] : null,
    d.userData.templeGround ? [d.userData.templeX, d.userData.templeZ] : null,
    d.userData.campusGround ? [d.userData.campusX, d.userData.campusZ] : null,
    d.userData.lanesGround ? { minX: d.userData.lanesMinX, maxX: d.userData.lanesMaxX, minZ: d.userData.lanesMinZ, maxZ: d.userData.lanesMaxZ } : null,
    d.userData.busStationGround ? { minX: d.userData.bsMinX, maxX: d.userData.bsMaxX, minZ: d.userData.bsMinZ, maxZ: d.userData.bsMaxZ } : null,
    d.userData.municipalGround ? {
      minX: d.userData.muMinX, maxX: d.userData.muMaxX, minZ: d.userData.muMinZ, maxZ: d.userData.muMaxZ,
      cityHall: d.userData.muCityR > 0 ? [d.userData.muCityX, d.userData.muCityZ] as [number, number] : null,
      multipurpose: d.userData.muMultiR > 0 ? [d.userData.muMultiX, d.userData.muMultiZ] as [number, number] : null,
    } : null,
    d.userData.districtAdminGround ? {
      minX: d.userData.daMinX, maxX: d.userData.daMaxX, minZ: d.userData.daMinZ, maxZ: d.userData.daMaxZ,
      compound: null, anchor: [0, 0] as [number, number],
    } : null,
  );
  // GRASS BREAKUP (roads.ts): verges and greens, after road wear / ground tone.
  if (d.userData.grassBreakup) { delete m.userData.grassBreakupPatched; patchGrassBreakup(m); }
  if (d.userData.parkStone) patchParkStone(m);
  if (d.userData.clothFlutter) patchClothFlutter(m); // ROUND 120
  if (d.userData.wireSway) patchWireSway(m); // ROUND 126
  if (d.userData.waterGlint) patchWaterGlint(m, !!d.userData.waterFlow);
  if (d.userData.crownSway) patchCrownSway(m, d.userData.crownSwayBase ?? 2.2, d.userData.crownSwaySpan ?? 3.5, d.userData.crownSwayAmp ?? 0.07);
  if (d.userData.foliageTone) patchFoliageTone(m, d.userData.foliageBase ?? 2.2, d.userData.foliageSpan ?? 3.5, d.userData.foliageStrength ?? 1, d.userData.foliageGrad ?? 0.35, d.userData.foliageEdge ?? 0);
  if (d.userData.leafCard) { delete m.userData.leafCardPatched; patchLeafCard(m); }
  if (d.userData.barkTone) patchBarkTone(m);
  if (d.userData.closeUpSurface) patchCloseUpSurface(m);
  // ROUND 87 detail-mesh close-up shader (envRealism.ts) — same treatment.
  // R89: envDetailPatched is numeric, so it rode across the worker
  // boundary and made patchEnvDetail no-op here (detail shader lost
  // after deserialize); clear the guard before re-applying.
  delete m.userData.envDetailPatched;
  if (d.userData.envDetail) patchEnvDetail(m, d.userData.envDetail);
  // ROUND 89 texture detail (texturePipeline.ts) — applied last so it
  // executes first in the fragment (under windows/detail paint/mono).
  if (d.userData.texKind) patchTextureByCode(m, d.userData.texKind, d.userData.texExtra ?? 0);
  // Exact and prototype buildings share one set of uniforms (night, selection…).
  if (d.kind === 'buildings') shared.buildings = m.userData.uniforms;
  if (shared.matCache) shared.matCache.set(tileKey, m);
  return m;
}

/** Conservative bounding sphere from the position AABB (one pass, no
 *  per-vertex sqrt). THREE's computeBoundingSphere was the long pole of
 *  the deserialize slice on big merged meshes; a slightly larger sphere
 *  only makes frustum culling marginally more conservative. */
function fastBoundingSphere(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position');
  if (!pos) { g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0); return; }
  const a = pos.array as Float32Array;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < a.length; i += 3) {
    const x = a[i], y = a[i + 1], z = a[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) { g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0); return; }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  const r = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), r);
}

/** Same idea for an InstancedMesh: sphere over instance translations,
 *  expanded by the geometry radius. */
function fastInstancedBoundingSphere(inst: THREE.InstancedMesh): void {
  const a = inst.instanceMatrix.array as Float32Array;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < inst.count; i++) {
    const x = a[i * 16 + 12], y = a[i * 16 + 13], z = a[i * 16 + 14];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) { inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0); return; }
  const geoR = inst.geometry.boundingSphere?.radius ?? 0;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  const r = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2 + geoR;
  inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), r);
}

function deserializeOne(d: ObjectDesc, shared: DeserializeShared, acquired: Acquired | null = null): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(d.attributes)) g.setAttribute(name, a.instanced ? new THREE.InstancedBufferAttribute(a.array, a.itemSize) : new THREE.BufferAttribute(a.array, a.itemSize));
  if (d.index) g.setIndex(new THREE.BufferAttribute(d.index, 1));
  for (const gr of d.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  fastBoundingSphere(g);
  const mats = d.materials.map((m) => sharedMaterial(m, shared, acquired));
  const material = mats.length === 1 ? mats[0] : mats;
  let obj: THREE.Mesh;
  if (d.type === 'instanced') {
    const inst = new THREE.InstancedMesh(g, material, d.count ?? 0);
    inst.instanceMatrix = new THREE.InstancedBufferAttribute(d.instanceMatrix!, 16);
    if (d.instanceColor) inst.instanceColor = new THREE.InstancedBufferAttribute(d.instanceColor, 3);
    fastInstancedBoundingSphere(inst);
    obj = inst;
  } else {
    obj = new THREE.Mesh(g, material);
  }
  obj.name = d.name;
  obj.renderOrder = d.renderOrder;
  obj.castShadow = d.castShadow;
  obj.receiveShadow = d.receiveShadow;
  obj.visible = d.visible;
  obj.matrixAutoUpdate = false;
  obj.matrix.fromArray(d.matrix);
  return obj;
}

export function deserializeObjects(objects: ObjectDesc[]): THREE.Group {
  const group = new THREE.Group();
  const shared: DeserializeShared = { matCache: new Map() };
  for (const d of objects) group.add(deserializeOne(d, shared));
  return group;
}

/**
 * SMOOTHNESS ROUND: time-sliced deserialize for the load/streaming path.
 * The synchronous version was a 90–226 ms main-thread block in the demo
 * bench (bounding-sphere scans over every merged mesh); this yields to
 * the frame loop whenever a slice exceeds the budget, so the loading
 * overlay and any already-playable world stay responsive. Returns the
 * group plus the longest single slice (ms) for bench reporting.
 */
export async function deserializeObjectsSliced(
  objects: ObjectDesc[],
  yieldFrame: () => Promise<void>,
  budgetMs = 12,
  /** PERF PLAN P2: share identical materials with other streamed tiles. The
   *  caller must then dispose this group's materials via releaseTileMaterial. */
  shareMaterials = false,
): Promise<{ group: THREE.Group; maxSliceMs: number }> {
  const group = new THREE.Group();
  const shared: DeserializeShared = { matCache: new Map() };
  const acquired: Acquired | null = shareMaterials ? new Set() : null;
  // Stage 8: a NaN budget never yields (one long main-thread slice).
  if (!Number.isFinite(budgetMs)) budgetMs = 12;
  budgetMs = Math.max(0, budgetMs);
  let maxSliceMs = 0;
  let sliceStart = performance.now();
  for (let i = 0; i < objects.length; i++) {
    group.add(deserializeOne(objects[i], shared, acquired));
    const now = performance.now();
    if (now - sliceStart >= budgetMs && i + 1 < objects.length) {
      maxSliceMs = Math.max(maxSliceMs, now - sliceStart);
      await yieldFrame();
      sliceStart = performance.now();
    }
  }
  maxSliceMs = Math.max(maxSliceMs, performance.now() - sliceStart);
  return { group, maxSliceMs };
}
