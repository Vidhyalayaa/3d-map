import * as THREE from 'three';

const CELL = 400;
const EVICT_AFTER_MS = 5000;
const dynamicLamp = (name: string) => /^(lampBulbs|lampPools)$/.test(name);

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

  constructor(meshes: RenderMesh[], enabled: boolean[], farMeshes: RenderMesh[] = [], farEnabled: boolean[] = [], sliced: boolean[] = []) {
    this.meshes = meshes;
    this.chunks = [];
    meshes.forEach((mesh, i) => {
      if (dynamicLamp(mesh.name)) return;
      mesh.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3().setFromObject(mesh);
      const entry = { mesh, bounds, detail: detailName(mesh.name), enabled: enabled[i], lastVisible: -Infinity, resident: false, managedVisible: false, sliced: sliced[i] ?? false };
      // update() must run before first render, allowing near-mode startup to upload only nearby cells.
      mesh.visible = false;
      this.chunks.push(entry);
    });
    farMeshes.forEach((mesh, i) => {
      mesh.visible = false;
      this.far.push({ mesh, enabled: farEnabled[i] ?? true, managedVisible: false });
    });
  }

  update(camera: THREE.PerspectiveCamera, nearMode: boolean, viewDistance=220): { visible: number; total: number } {
    if (this.disposed) return { visible: 0, total: 0 };
    const now = performance.now();
    let visible = 0;
    // Far twins: shown only in far (map) mode, where per-cell culling buys
    // nothing because the whole area is on screen anyway.
    for (const f of this.far) {
      if (f.mesh.visible !== f.managedVisible) f.enabled = f.mesh.visible;
      const show = !nearMode && f.enabled;
      f.mesh.visible = show;
      f.managedVisible = show;
      if (show) visible++;
    }
    for (const c of this.chunks) {
      if (c.mesh.visible !== c.managedVisible) c.enabled = c.mesh.visible;
      // QUALITY ROUND 2: detail radius 80 → 220 m. At 80 m, benches/poles/
      // parked vehicles popped out mid-street in walk mode; 220 m keeps the
      // visible street dressed while still culling the far town.
      const radius = c.detail ? 220 : Math.max(viewDistance, Math.abs(camera.position.y) * 1.5);
      // Box distance keeps broad ground/water primitives visible when they extend near the player.
      // Sliced cells render only in near mode (their far twin covers far mode);
      // unsliced originals render in both modes, as before.
      const show = c.enabled && (nearMode
        ? c.bounds.distanceToPoint(camera.position) < radius + (c.mesh.visible ? 25 : 0)
        : !c.sliced);
      c.mesh.visible = show;
      c.managedVisible = show;
      if (show) { visible++; c.lastVisible = now; c.resident = true; }
      else if (!dynamicLamp(c.mesh.name) && c.resident && now - c.lastVisible >= EVICT_AFTER_MS) {
        c.mesh.geometry.dispose();
        // Instanced matrix/colour buffers belong to the mesh, not its BufferGeometry.
        if ((c.mesh as THREE.InstancedMesh).isInstancedMesh) (c.mesh as THREE.InstancedMesh).dispose();
        c.resident = false;
      }
    }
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

export async function prepareSpatialGraphics(root: THREE.Object3D, onYield: () => Promise<void> = async () => {}, onProgress?: (fraction: number) => void): Promise<SpatialGraphics> {
  root.updateWorldMatrix(true, true);
  const originals: RenderMesh[] = [];
  root.traverse(o => { if ((o as THREE.Mesh).isMesh) originals.push(o as RenderMesh); });
  const meshes: RenderMesh[] = [], enabled: boolean[] = [], sliced: boolean[] = [];
  const farMeshes: RenderMesh[] = [], farEnabled: boolean[] = [];
  const slicer = new TimeSlicer(onYield);
  let done = 0;
  for (const source of originals) {
    const parent = source.parent;
    if (!parent) { done++; continue; }
    let visible = source.visible;
    for (let p = source.parent; p && p !== root.parent; p = p.parent) visible &&= p.visible;
    const chunks = dynamicLamp(source.name) || fitsSingleCell(source) ? [source] : (source as THREE.InstancedMesh).isInstancedMesh ? await instanceChunks(source as THREE.InstancedMesh, slicer) : await triangleChunks(source, slicer);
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
