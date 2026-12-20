import * as THREE from 'three';

const CELL = 400;
const EVICT_AFTER_MS = 5000;
const dynamicLamp = (name: string) => /^(lampBulbs|lampPools)$/.test(name);
/** Never split into cells: tree leaf cards pick their nearest instances at
 *  runtime (leafCards.ts LeafCardLod), so a far twin would draw them all. */
const runtimeInstanced = (name: string) => name === 'tree-leaf-cards';
/** PERF PLAN P1: a feature whose projected radius is below this many
 * pixels at its nearest point is skipped (small-feature culling). */
export const MIN_FEATURE_PX = 1.5;
/** Merged decorative building details (balconies, tanks…) have no
 * per-instance size; treat each as a feature of about this radius (m). */
const DETAIL_FEATURE_RADIUS = 3;
/** Ground-cover sources wider than this stay exempt from size culling. */
const MAX_CULLABLE_FEATURE = 40;

type RenderMesh = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
interface Chunk {
  mesh: RenderMesh;
  bounds: THREE.Box3;
  detail: boolean;
  enabled: boolean;
  lastVisible: number;
  resident: boolean;
  managedVisible: boolean;
  /** True when this mesh is one cell of a sliced source that has a far twin. */
  sliced: boolean;
  /** World radius of one repeated feature (one instance / one detail), or Infinity when unknown. */
  feature: number;
}

/** Per-frame view inputs for distance culling (PERF PLAN P1). All optional:
 * without them update() behaves exactly as before. */
export interface CullView {
  /** Pixels per world unit at distance 1: drawingBufferHeight / (2·tan(fov/2)). */
  pxPerUnit?: number;
  /** Distance beyond which fogged meshes are fully fog-coloured everywhere
   * on screen: fog.far widened for off-axis view depth (see fogCullDistance). */
  fogCullDistance?: number;
  /** Shadow camera footprint; caster visibility changes inside it change shadowSignature. */
  shadowBox?: THREE.Box3;
}

/** Radius of one repeated feature of a mesh: per-instance radius (scaled)
 * for instanced meshes, a fixed radius for merged detail meshes, Infinity
 * (never size-culled) for merged geometry whose parts are unknown. */
function featureRadius(mesh: RenderMesh, detail: boolean): number {
  const inst = mesh as THREE.InstancedMesh;
  if (inst.isInstancedMesh) {
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const r = g.boundingSphere?.radius ?? Infinity;
    const e = inst.instanceMatrix.array as ArrayLike<number>;
    let scale = 0;
    // Max axis scale over instances (column lengths of each 4×4).
    for (let i = 0; i < inst.count; i++) {
      const o = i * 16;
      scale = Math.max(scale,
        Math.hypot(e[o], e[o + 1], e[o + 2]),
        Math.hypot(e[o + 4], e[o + 5], e[o + 6]),
        Math.hypot(e[o + 8], e[o + 9], e[o + 10]));
    }
    const world = mesh.matrixWorld.getMaxScaleOnAxis();
    const radius = r * (scale || 1) * world;
    return radius > MAX_CULLABLE_FEATURE ? Infinity : radius;
  }
  return detail ? DETAIL_FEATURE_RADIUS * mesh.matrixWorld.getMaxScaleOnAxis() : Infinity;
}

type Fogged = THREE.Material & { fog?: boolean };
/** Allocation-free (runs per shown mesh per frame). */
function allFogged(mesh: RenderMesh): boolean {
  const m = mesh.material;
  if (!Array.isArray(m)) return (m as Fogged).fog === true;
  for (let i = 0; i < m.length; i++) if ((m[i] as Fogged).fog !== true) return false;
  return true;
}

/** Small-feature + fog cull for one mesh. Pure so it can be unit-tested. */
export function cullByView(bounds: THREE.Box3, feature: number, fogged: boolean, cameraPos: THREE.Vector3, view?: CullView): boolean {
  return view ? cullAtDistance(bounds.distanceToPoint(cameraPos), feature, fogged, view) : false;
}

/** cullByView with the bounds distance already known. */
function cullAtDistance(d: number, feature: number, fogged: boolean, view: CullView): boolean {
  if (fogged && view.fogCullDistance !== undefined && Number.isFinite(view.fogCullDistance) && d > view.fogCullDistance) return true;
  if (view.pxPerUnit && Number.isFinite(feature) && d > 0) return (feature * view.pxPerUnit) / d < MIN_FEATURE_PX;
  return false;
}

function cell(x: number, z: number) { return `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; }
function detailName(name: string) { return /detail|balcon|roofhut|roof-hut|tank|railing|slab/i.test(name); }

/** Copy original raw components, including integer building IDs and normalized colours. */
function subsetAttribute(attr: THREE.BufferAttribute, indices: number[]): THREE.BufferAttribute {
  const Source = attr.array.constructor as { new(length: number): THREE.TypedArray };
  const values = new Source(indices.length * attr.itemSize);
  for (let i = 0; i < indices.length; i++) {
    for (let c = 0; c < attr.itemSize; c++) values[i * attr.itemSize + c] = attr.array[indices[i] * attr.itemSize + c];
  }
  const instanced = (attr as THREE.InstancedBufferAttribute).isInstancedBufferAttribute;
  const copy = instanced
    ? new THREE.InstancedBufferAttribute(values, attr.itemSize, attr.normalized, (attr as THREE.InstancedBufferAttribute).meshPerAttribute)
    : new THREE.BufferAttribute(values, attr.itemSize, attr.normalized);
  copy.name = attr.name;
  copy.setUsage(attr.usage);
  return copy;
}

function copyObject(source: RenderMesh, target: RenderMesh) {
  target.name = source.name;
  target.userData = { ...source.userData, spatialSource: source.name };
  target.renderOrder = source.renderOrder;
  target.castShadow = source.castShadow;
  target.receiveShadow = source.receiveShadow;
  target.layers.mask = source.layers.mask;
  target.matrixAutoUpdate = false;
  if (source.matrixAutoUpdate) source.updateMatrix();
  target.matrix.copy(source.matrix);
  target.frustumCulled = true;
}

async function triangleChunks(source: RenderMesh, slicer?: TimeSlicer): Promise<RenderMesh[]> {
  const g = source.geometry;
  const position = g.getAttribute('position');
  if (!position || Object.values(g.attributes).some(a => (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) || Object.keys(g.morphAttributes).length) return [source];
  const count = g.index?.count ?? position.count;
  const buckets = new Map<number, { vertices: number[]; materials: number[] }>();
  // Groups are walked once with a moving pointer (offsets increase
  // monotonically); the old per-triangle groups.find() was quadratic on
  // grouped geometries and could freeze loading for minutes.
  const groups = [...g.groups].sort((a, b) => a.start - b.start);
  let gi = 0;
  // Raw-array fast path: merged city meshes sit at the origin with an
  // identity world matrix, so centroids need no matrix math; positions and
  // indices are read straight from their typed arrays, and cells are
  // numeric keys. This keeps million-triangle walks in the seconds range.
  const pos = position.array as ArrayLike<number>;
  const idx = g.index ? (g.index.array as ArrayLike<number>) : null;
  const e = source.matrixWorld.elements;
  const identity = e[0] === 1 && e[5] === 1 && e[10] === 1 && e[15] === 1
    && e[1] === 0 && e[2] === 0 && e[3] === 0 && e[4] === 0 && e[6] === 0 && e[7] === 0
    && e[8] === 0 && e[9] === 0 && e[11] === 0 && e[12] === 0 && e[13] === 0 && e[14] === 0;
  const point = new THREE.Vector3(), tmp = new THREE.Vector3();
  for (let offset = 0; offset + 2 < count; offset += 3) {
    const v0 = idx ? idx[offset] : offset;
    const v1 = idx ? idx[offset + 1] : offset + 1;
    const v2 = idx ? idx[offset + 2] : offset + 2;
    let cx: number, cz: number;
    if (identity) {
      cx = Math.floor(((pos[v0 * 3] + pos[v1 * 3] + pos[v2 * 3]) / 3) / CELL);
      cz = Math.floor(((pos[v0 * 3 + 2] + pos[v1 * 3 + 2] + pos[v2 * 3 + 2]) / 3) / CELL);
    } else {
      point.set(0, 0, 0)
        .add(tmp.fromBufferAttribute(position, v0))
        .add(tmp.fromBufferAttribute(position, v1))
        .add(tmp.fromBufferAttribute(position, v2));
      point.multiplyScalar(1 / 3).applyMatrix4(source.matrixWorld);
      cx = Math.floor(point.x / CELL); cz = Math.floor(point.z / CELL);
    }
    const key = (cx + 4096) * 8192 + (cz + 4096);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = { vertices: [], materials: [] });
    bucket.vertices.push(v0, v1, v2);
    while (gi < groups.length && offset >= groups[gi].start + groups[gi].count) gi++;
    const group = gi < groups.length && offset >= groups[gi].start ? groups[gi] : undefined;
    bucket.materials.push(group?.materialIndex ?? 0);
    if (slicer && (offset & 0x3fff) === 0) await slicer.maybeYield();
  }
  if (buckets.size <= 1) return [source];
  return [...buckets.values()].map(bucket => {
    const geometry = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) geometry.setAttribute(name, subsetAttribute(a as THREE.BufferAttribute, bucket.vertices));
    if (g.groups.length || Array.isArray(source.material)) {
      for (let i = 0; i < bucket.materials.length;) {
        let end = i + 1;
        while (end < bucket.materials.length && bucket.materials[end] === bucket.materials[i]) end++;
        geometry.addGroup(i * 3, (end - i) * 3, bucket.materials[i]);
        i = end;
      }
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const chunk = new THREE.Mesh(geometry, source.material);
    copyObject(source, chunk);
    return chunk;
  });
}

async function instanceChunks(source: THREE.InstancedMesh, slicer?: TimeSlicer): Promise<RenderMesh[]> {
  if (Object.values(source.geometry.attributes).some(attr => (attr as THREE.InstancedBufferAttribute).isInstancedBufferAttribute && (attr as THREE.InstancedBufferAttribute).meshPerAttribute !== 1)) return [source];
  const groups = new Map<string, number[]>();
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  for (let i = 0; i < source.count; i++) {
    source.getMatrixAt(i, matrix);
    point.setFromMatrixPosition(matrix).applyMatrix4(source.matrixWorld);
    const key = cell(point.x, point.z);
    let group = groups.get(key);
    if (!group) groups.set(key, group = []);
    group.push(i);
    if (slicer && (i & 0x3ff) === 0) await slicer.maybeYield();
  }
  if (groups.size <= 1) return [source];
  return [...groups.values()].map(indices => {
    // Each chunk owns its buffer objects, so evicting one cannot invalidate another chunk.
    const geometry = source.geometry.clone();
    for (const [name, attr] of Object.entries(source.geometry.attributes)) {
      const a = attr as THREE.InstancedBufferAttribute;
      if (a.isInstancedBufferAttribute) {
        // Shared instancing rates are uncommon here; preserve them as a safe unsplit fallback.
        if (a.meshPerAttribute !== 1) { geometry.dispose(); return null; }
        geometry.setAttribute(name, subsetAttribute(a, indices));
      }
    }
    const chunk = new THREE.InstancedMesh(geometry, source.material, indices.length);
    copyObject(source, chunk);
    indices.forEach((original, next) => {
      source.getMatrixAt(original, matrix); chunk.setMatrixAt(next, matrix);
      if (source.instanceColor) {
        const color = new THREE.Color(); source.getColorAt(original, color); chunk.setColorAt(next, color);
      }
    });
    chunk.computeBoundingBox(); chunk.computeBoundingSphere();
    return chunk;
  }).filter((m): m is THREE.InstancedMesh => m !== null);
}

interface FarTwin {
  mesh: RenderMesh;
  enabled: boolean;
  managedVisible: boolean;
  bounds: THREE.Box3;
  feature: number;
}

/** Linear fog uses view depth, which is shorter than straight-line distance
 * off-axis. A point at distance d appears at depth ≥ d·cos(half-diagonal
 * FOV), so fog.far / that cosine is the safe straight-line cull distance. */
export function fogCullDistance(fogFar: number, fovDeg: number, aspect: number): number {
  const tv = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  const cos = 1 / Math.sqrt(1 + tv * tv * (1 + aspect * aspect));
  return fogFar / cos;
}

/** Static world graphics partitioned into independently visible, independently uploaded cells.
 * This manages GPU residency/render work; selected-bbox source data remains on the CPU.
 *
 * Far LOD: every sliced source mesh is also kept whole as a "far twin". In map
 * (far) mode the twins render instead of the per-cell slices — one draw call
 * per source instead of one per cell — while near mode keeps the sliced,
 * distance-culled representation exactly as before. Same geometry, same
 * materials, same visuals; only the batching granularity changes.
 */
export class SpatialGraphics {
  readonly meshes: RenderMesh[];
  private chunks: Chunk[];
  private far: FarTwin[] = [];
  private disposed = false;
  /** PERF PLAN P1: hash of the shadow casters visible inside the shadow box
   * after the last update(); changes only when the shadow map content would. */
  shadowSignature = 0;

  constructor(meshes: RenderMesh[], enabled: boolean[], farMeshes: RenderMesh[] = [], farEnabled: boolean[] = [], sliced: boolean[] = []) {
    this.meshes = meshes;
    this.chunks = [];
    meshes.forEach((mesh, i) => {
      if (dynamicLamp(mesh.name) || runtimeInstanced(mesh.name)) return;
      mesh.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3().setFromObject(mesh);
      const detail = detailName(mesh.name);
      const entry = { mesh, bounds, detail, enabled: enabled[i], lastVisible: -Infinity, resident: false, managedVisible: false, sliced: sliced[i] ?? false, feature: featureRadius(mesh, detail) };
      // update() must run before first render, allowing near-mode startup to upload only nearby cells.
      mesh.visible = false;
      this.chunks.push(entry);
    });
    farMeshes.forEach((mesh, i) => {
      mesh.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3().setFromObject(mesh);
      mesh.visible = false;
      this.far.push({ mesh, enabled: farEnabled[i] ?? true, managedVisible: false, bounds, feature: featureRadius(mesh, detailName(mesh.name)) });
    });
  }

  update(camera: THREE.PerspectiveCamera, nearMode: boolean, viewDistance=220, view?: CullView): { visible: number; total: number } {
    if (this.disposed) return { visible: 0, total: 0 };
    const now = performance.now();
    let visible = 0;
    let sig = 0;
    const shadowBox = view?.shadowBox;
    const noteCaster = (mesh: RenderMesh, bounds: THREE.Box3, index: number) => {
      if (mesh.castShadow && (!shadowBox || shadowBox.intersectsBox(bounds))) sig = (Math.imul(sig, 31) + index + 1) | 0;
    };
    // Far twins: shown only in far (map) mode, where per-cell culling buys
    // nothing because the whole area is on screen anyway. PERF PLAN P1:
    // twins smaller than a pixel or beyond fog-far are skipped, so the
    // map view no longer pays for every prop in every resident tile.
    for (let i = 0; i < this.far.length; i++) {
      const f = this.far[i];
      if (f.mesh.visible !== f.managedVisible) f.enabled = f.mesh.visible;
      const show = !nearMode && f.enabled && !(view && cullAtDistance(f.bounds.distanceToPoint(camera.position), f.feature, allFogged(f.mesh), view));
      f.mesh.visible = show;
      f.managedVisible = show;
      if (show) { visible++; noteCaster(f.mesh, f.bounds, -1 - i); }
    }
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (c.mesh.visible !== c.managedVisible) c.enabled = c.mesh.visible;
      // QUALITY ROUND 2: detail radius 80 → 220 m. At 80 m, benches/poles/
      // parked vehicles popped out mid-street in walk mode; 220 m keeps the
      // visible street dressed while still culling the far town.
      const radius = c.detail ? 220 : Math.max(viewDistance, Math.abs(camera.position.y) * 1.5);
      // Box distance keeps broad ground/water primitives visible when they extend near the player.
      // Sliced cells render only in near mode (their far twin covers far mode);
      // unsliced originals render in both modes, as before.
      // One distance per cell per frame, shared by the radius test and the view cull.
      const d = c.enabled && (nearMode || !c.sliced) ? c.bounds.distanceToPoint(camera.position) : Infinity;
      const show = c.enabled && (nearMode
        ? d < radius + (c.mesh.visible ? 25 : 0)
        : !c.sliced) && !(view && cullAtDistance(d, c.feature, allFogged(c.mesh), view));
      c.mesh.visible = show;
      c.managedVisible = show;
      if (show) { visible++; c.lastVisible = now; c.resident = true; noteCaster(c.mesh, c.bounds, i); }
      else if (!dynamicLamp(c.mesh.name) && c.resident && now - c.lastVisible >= EVICT_AFTER_MS) {
        c.mesh.geometry.dispose();
        // Instanced matrix/colour buffers belong to the mesh, not its BufferGeometry.
        if ((c.mesh as THREE.InstancedMesh).isInstancedMesh) (c.mesh as THREE.InstancedMesh).dispose();
        c.resident = false;
      }
    }
    this.shadowSignature = sig;
    return { visible, total: this.chunks.length + this.far.length };
  }

  /** Release spatial manager references. Scene owner still owns meshes/materials and final disposal. */
  dispose() { this.disposed = true; this.chunks = []; this.far = []; this.meshes.length = 0; }
}

/** True when the mesh's world bounds fit inside one CELL — chunking would
 * produce a single bucket and return the source unchanged, so skip the
 * per-triangle walk entirely (the common case for props and detail meshes). */
function fitsSingleCell(source: RenderMesh): boolean {
  const inst = source as THREE.InstancedMesh;
  if (inst.isInstancedMesh) inst.computeBoundingBox();
  else if (!source.geometry.boundingBox) source.geometry.computeBoundingBox();
  const box = (inst.isInstancedMesh ? inst.boundingBox : source.geometry.boundingBox)?.clone();
  if (!box) return false;
  box.applyMatrix4(source.matrixWorld);
  return Math.floor(box.min.x / CELL) === Math.floor(box.max.x / CELL)
    && Math.floor(box.min.z / CELL) === Math.floor(box.max.z / CELL);
}

/** Yields whenever a time slice is exhausted, so chunking a huge streamed
 * world never freezes the page (or the loading bar). The yield races the
 * caller's frame callback against a zero timer: waiting a whole frame per
 * slice made loading take minutes on slow frame rates, while a timer yield
 * still lets the browser repaint the progress bar between slices. */
export class TimeSlicer {
  private deadline = 0;
  constructor(private yieldFn: () => Promise<void>, private budgetMs = 40) {
    if (!Number.isFinite(budgetMs) || budgetMs < 0) this.budgetMs = 40;
  }
  async maybeYield(): Promise<void> {
    const now = performance.now();
    if (now < this.deadline) return;
    await Promise.race([this.yieldFn(), new Promise<void>((r) => setTimeout(r, 0))]);
    this.deadline = performance.now() + this.budgetMs;
  }
}

/** PERF PLAN P1: slice budget while the game is running (streamed tiles).
 * 40 ms slices held a frame for 2–3 vsyncs; 8 ms keeps 60 fps pacing. The
 * initial build behind the loading screen keeps the default 40 ms. */
export const STREAMING_SLICE_MS = 8;

export async function prepareSpatialGraphics(root: THREE.Object3D, onYield: () => Promise<void> = async () => {}, onProgress?: (fraction: number) => void, budgetMs = 40): Promise<SpatialGraphics> {
  root.updateWorldMatrix(true, true);
  const originals: RenderMesh[] = [];
  root.traverse(o => { if ((o as THREE.Mesh).isMesh) originals.push(o as RenderMesh); });
  const meshes: RenderMesh[] = [], enabled: boolean[] = [], sliced: boolean[] = [];
  const farMeshes: RenderMesh[] = [], farEnabled: boolean[] = [];
  const slicer = new TimeSlicer(onYield, budgetMs);
  let done = 0;
  for (const source of originals) {
    const parent = source.parent;
    if (!parent) { done++; continue; }
    let visible = source.visible;
    for (let p = source.parent; p && p !== root.parent; p = p.parent) visible &&= p.visible;
    const chunks = dynamicLamp(source.name) || runtimeInstanced(source.name) || fitsSingleCell(source) ? [source] : (source as THREE.InstancedMesh).isInstancedMesh ? await instanceChunks(source as THREE.InstancedMesh, slicer) : await triangleChunks(source, slicer);
    const wasSliced = chunks.length > 0 && chunks[0] !== source;
    if (wasSliced) {
      // Keep the source in the graph as the far twin; the slices join it under
      // the same parent. The manager hides one representation or the other.
      // Source geometry may be shared with an unsplit mesh. Do not dispose shared buffers here.
      parent.add(...chunks);
      farMeshes.push(source);
      farEnabled.push(visible);
    }
    const actual = chunks.length ? chunks : [source];
    meshes.push(...actual); enabled.push(...actual.map(() => visible)); sliced.push(...actual.map(() => wasSliced));
    done++;
    onProgress?.(originals.length ? done / originals.length : 1);
    await slicer.maybeYield();
  }
  root.updateWorldMatrix(true, true);
  return new SpatialGraphics(meshes, enabled, farMeshes, farEnabled, sliced);
}

/**
 * PERF PLAN P1: bake the local matrices of a placed, static world tile and
 * stop three.js recomposing them every frame. Measured: updateMatrixWorld was
 * ~21 % of walk-view main-thread time at 12 tiles (~7.7k objects) because
 * every object had matrixAutoUpdate=true and recomposed + re-multiplied its
 * matrix each frame. Frozen objects still inherit their parent's matrixWorld
 * if it ever changes (three skips only the local compose).
 *
 * `live` subtrees (e.g. swinging park gates) keep auto-updating. Anything
 * that must move an object inside a frozen tile later has to call
 * `object.updateMatrix()` itself — see docs/PERFORMANCE-PLAN.md.
 */
export function freezeStaticTransforms(root: THREE.Object3D, live: ReadonlySet<THREE.Object3D> = new Set()): number {
  let frozen = 0;
  const visit = (o: THREE.Object3D) => {
    if (live.has(o)) return;
    if (o.matrixAutoUpdate) { o.updateMatrix(); o.matrixAutoUpdate = false; frozen++; }
    for (const child of o.children) visit(child);
  };
  visit(root);
  root.updateMatrixWorld(true);
  return frozen;
}
