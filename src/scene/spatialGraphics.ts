import * as THREE from 'three';

const CELL = 100;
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

function triangleChunks(source: RenderMesh): RenderMesh[] {
  const g = source.geometry;
  const position = g.getAttribute('position');
  if (!position || Object.values(g.attributes).some(a => (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) || Object.keys(g.morphAttributes).length) return [source];
  const count = g.index?.count ?? position.count;
  const buckets = new Map<string, { vertices: number[]; materials: number[] }>();
  const point = new THREE.Vector3();
  for (let offset = 0; offset + 2 < count; offset += 3) {
    const vertices = [0, 1, 2].map(n => g.index ? g.index.getX(offset + n) : offset + n);
    point.set(0, 0, 0);
    for (const vertex of vertices) point.add(new THREE.Vector3().fromBufferAttribute(position, vertex));
    point.multiplyScalar(1 / 3).applyMatrix4(source.matrixWorld);
    const key = cell(point.x, point.z);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = { vertices: [], materials: [] });
    bucket.vertices.push(...vertices);
    const group = g.groups.find(gr => offset >= gr.start && offset < gr.start + gr.count);
    bucket.materials.push(group?.materialIndex ?? 0);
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

function instanceChunks(source: THREE.InstancedMesh): RenderMesh[] {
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

/** Static world graphics partitioned into independently visible, independently uploaded cells.
 * This manages GPU residency/render work; selected-bbox source data remains on the CPU.
 */
export class SpatialGraphics {
  readonly meshes: RenderMesh[];
  private chunks: Chunk[];
  private disposed = false;

  constructor(meshes: RenderMesh[], enabled: boolean[]) {
    this.meshes = meshes;
    this.chunks = [];
    meshes.forEach((mesh, i) => {
      if (dynamicLamp(mesh.name)) return;
      mesh.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3().setFromObject(mesh);
      const entry = { mesh, bounds, detail: detailName(mesh.name), enabled: enabled[i], lastVisible: -Infinity, resident: false, managedVisible: false };
      // update() must run before first render, allowing near-mode startup to upload only nearby cells.
      mesh.visible = false;
      this.chunks.push(entry);
    });
  }

  update(camera: THREE.PerspectiveCamera, nearMode: boolean, viewDistance=220): { visible: number; total: number } {
    if (this.disposed) return { visible: 0, total: 0 };
    const now = performance.now();
    let visible = 0;
    for (const c of this.chunks) {
      if (c.mesh.visible !== c.managedVisible) c.enabled = c.mesh.visible;
      const radius = c.detail ? 80 : Math.max(viewDistance, Math.abs(camera.position.y) * 1.5);
      // Box distance keeps broad ground/water primitives visible when they extend near the player.
      const show = c.enabled && (!nearMode || c.bounds.distanceToPoint(camera.position) < radius + (c.mesh.visible ? 25 : 0));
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
    return { visible, total: this.chunks.length };
  }

  /** Release spatial manager references. Scene owner still owns meshes/materials and final disposal. */
  dispose() { this.disposed = true; this.chunks = []; this.meshes.length = 0; }
}

export async function prepareSpatialGraphics(root: THREE.Object3D, onYield: () => Promise<void> = async () => {}): Promise<SpatialGraphics> {
  root.updateWorldMatrix(true, true);
  const originals: RenderMesh[] = [];
  root.traverse(o => { if ((o as THREE.Mesh).isMesh) originals.push(o as RenderMesh); });
  const meshes: RenderMesh[] = [], enabled: boolean[] = [];
  for (const source of originals) {
    const parent = source.parent;
    if (!parent) continue;
    let visible = source.visible;
    for (let p = source.parent; p && p !== root.parent; p = p.parent) visible &&= p.visible;
    const chunks = dynamicLamp(source.name) ? [source] : (source as THREE.InstancedMesh).isInstancedMesh ? instanceChunks(source as THREE.InstancedMesh) : triangleChunks(source);
    if (chunks.length && chunks[0] !== source) {
      parent.remove(source);
      parent.add(...chunks);
      // Source geometry may be shared with an unsplit mesh. Do not dispose shared buffers here.
    }
    const actual = chunks.length ? chunks : [source];
    meshes.push(...actual); enabled.push(...actual.map(() => visible));
    await onYield();
  }
  root.updateWorldMatrix(true, true);
  return new SpatialGraphics(meshes, enabled);
}
