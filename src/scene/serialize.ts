import * as THREE from 'three';
import { type BuildingUniforms, createBuildingMaterial } from './buildings';
import { patchKerbStripes, patchMarkingWear, patchRoadWear } from './roads';
import { patchBarkTone, patchCrownSway, patchFoliageTone, patchGroundTone, patchParkStone, patchWaterGlint } from './visualPatches';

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

function createMaterial(d: MaterialDesc, shared: { buildings?: BuildingUniforms }): THREE.Material {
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
  if (d.userData.parkStone) patchParkStone(m);
  if (d.userData.waterGlint) patchWaterGlint(m, !!d.userData.waterFlow);
  if (d.userData.crownSway) patchCrownSway(m, d.userData.crownSwayBase ?? 2.2, d.userData.crownSwaySpan ?? 3.5, d.userData.crownSwayAmp ?? 0.07);
  if (d.userData.foliageTone) patchFoliageTone(m, d.userData.foliageBase ?? 2.2, d.userData.foliageSpan ?? 3.5, d.userData.foliageStrength ?? 1, d.userData.foliageGrad ?? 0.35);
  if (d.userData.barkTone) patchBarkTone(m);
  // Exact and prototype buildings share one set of uniforms (night, selection…).
  if (d.kind === 'buildings') shared.buildings = m.userData.uniforms;
  return m;
}

export function deserializeObjects(objects: ObjectDesc[]): THREE.Group {
  const group = new THREE.Group();
  const shared: { buildings?: BuildingUniforms } = {};
  for (const d of objects) {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(d.attributes)) g.setAttribute(name, a.instanced ? new THREE.InstancedBufferAttribute(a.array, a.itemSize) : new THREE.BufferAttribute(a.array, a.itemSize));
    if (d.index) g.setIndex(new THREE.BufferAttribute(d.index, 1));
    for (const gr of d.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.computeBoundingSphere();
    const mats = d.materials.map((m) => createMaterial(m, shared));
    const material = mats.length === 1 ? mats[0] : mats;
    let obj: THREE.Mesh;
    if (d.type === 'instanced') {
      const inst = new THREE.InstancedMesh(g, material, d.count ?? 0);
      inst.instanceMatrix = new THREE.InstancedBufferAttribute(d.instanceMatrix!, 16);
      if (d.instanceColor) inst.instanceColor = new THREE.InstancedBufferAttribute(d.instanceColor, 3);
      inst.computeBoundingSphere();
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
    group.add(obj);
  }
  return group;
}
