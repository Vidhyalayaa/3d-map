import * as THREE from 'three';

/**
 * TREE SILHOUETTES: near-only leaf-cluster cards.
 *
 * The stylised crown is ~30 triangles of displaced icosahedron/octahedron
 * lobes, so at street level its outline is a polygon however good the
 * shading is. Real canopies have a ragged outline of leaf clusters with
 * sky showing through. Each tree gets a shell of small cards around its
 * crown, cut into leaf clusters by a procedural mask (no texture), lit
 * with the crown's own mass normal so they read as part of the canopy.
 *
 * Budget: cards render only for the nearest trees (LeafCardLod writes
 * the nearest ≤ CARD_MAX_TREES instances within CARD_RADIUS into the
 * front of the instance buffer and sets `count`), and they shrink into
 * the crown between CARD_FADE_START and CARD_RADIUS, so nothing pops.
 * One draw call per tile that has trees near the camera; no shadow pass
 * either way (the solid crown casts the canopy shadow, and receiving it
 * printed the crown's shadow-map texels as squares on cards inside it).
 */

export const CARD_NAME = 'tree-leaf-cards';
/** Cards render within this distance (m) of the camera… */
export const CARD_RADIUS = 60;
/** …and are full size inside this one. */
export const CARD_FADE_START = 38;
/** Per mesh (tile) cap on trees drawn with cards. */
export const CARD_MAX_TREES = 220;
/** Cards per tree (each is a two-sided quad = 4 triangles). */
export const CARDS_PER_TREE = 26;

/** Crown lobes in crown-local space (see landscape.ts crownGeometry). */
const LOBES: { c: [number, number, number]; r: number; squash: number; weight: number }[] = [
  { c: [0, 4.2, 0], r: 1.9, squash: 1, weight: 0.62 },
  { c: [1.05, 3.75, 0.35], r: 1.05, squash: 0.8, weight: 0.2 },
  { c: [-0.95, 3.95, -0.55], r: 0.95, squash: 0.8, weight: 0.18 },
];
/** Same mass centre the crown's foliage normals bend toward. */
const MASS_CENTRE = new THREE.Vector3(0, 3.6, 0);

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The card shell for one crown. Attributes: position, normal (radial
 * mass normal, identical on both faces so the back face never lights
 * inverted), color (the crown's baked height shade), aCardUv (mask
 * coordinates), aCardC (card centre, for the distance shrink), aCardN
 * (the card's true plane normal, for the edge-on fade).
 */
export function leafCardGeometry(count = CARDS_PER_TREE, seed = 91): THREE.BufferGeometry {
  const rnd = mulberry(seed);
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], ctr: number[] = [], pln: number[] = [];
  const dir = new THREE.Vector3(), n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const centre = new THREE.Vector3(), radial = new THREE.Vector3(), tmp = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    // Pick a lobe by weight, then a direction biased away from the
    // underside (cards under the crown are never seen against the sky).
    let pick = rnd(), lobe = LOBES[0];
    for (const l of LOBES) { if (pick < l.weight) { lobe = l; break; } pick -= l.weight; }
    do { dir.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1); } while (dir.lengthSq() > 1 || dir.lengthSq() < 0.05);
    dir.normalize();
    dir.y = dir.y * 0.8 + 0.12;
    dir.normalize();
    // Centre a little inside the lobe surface so about half of each card
    // pokes out past the outline.
    const reach = lobe.r * (0.86 + rnd() * 0.16);
    centre.set(lobe.c[0] + dir.x * reach, lobe.c[1] + dir.y * reach * lobe.squash, lobe.c[2] + dir.z * reach);
    // Card plane: mostly facing outward, tilted at random so cards on the
    // outline are seen at an angle, not edge-on.
    n.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize().multiplyScalar(0.85).add(tmp.copy(dir).multiplyScalar(0.55)).normalize();
    a.set(0, 1, 0).cross(n);
    if (a.lengthSq() < 1e-4) a.set(1, 0, 0);
    a.normalize();
    b.copy(n).cross(a).normalize();
    const spin = rnd() * Math.PI * 2, cs = Math.cos(spin), sn = Math.sin(spin);
    const u = a.clone().multiplyScalar(cs).addScaledVector(b, sn);
    const v = a.clone().multiplyScalar(-sn).addScaledVector(b, cs);
    const half = (0.55 + rnd() * 0.3) * (lobe.r / 1.9 * 0.45 + 0.55);
    radial.copy(centre).sub(MASS_CENTRE).normalize();
    const shade = THREE.MathUtils.clamp(0.5 + (centre.y - 2.4) / 3.4, 0.48, 1.08) * (0.8 + rnd() * 0.14);
    const corner = (su: number, sv: number) => tmp.copy(centre).addScaledVector(u, su * half).addScaledVector(v, sv * half);
    const quad: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    // Front, then back with reversed winding: both faces carry the same
    // radial normal (FrontSide material, no faceDirection flip).
    for (const order of [quad, [...quad].reverse()]) {
      for (const [su, sv] of order) {
        const p = corner(su, sv);
        pos.push(p.x, p.y, p.z);
        nor.push(radial.x, radial.y, radial.z);
        col.push(shade, shade, shade);
        uv.push((su + 1) / 2, (sv + 1) / 2);
        ctr.push(centre.x, centre.y, centre.z);
        pln.push(n.x, n.y, n.z);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aCardUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCardC', new THREE.Float32BufferAttribute(ctr, 3));
  g.setAttribute('aCardN', new THREE.Float32BufferAttribute(pln, 3));
  return g;
}

/**
 * Leaf-cluster mask + distance shrink. Chains with patchCrownSway /
 * patchFoliageTone (they share the crown's local space, so cards sway
 * with their crown). Idempotent; re-applied after worker
 * deserialisation from `userData.leafCard`.
 */
export function patchLeafCard(mat: THREE.Material) {
  if (mat.userData.leafCardPatched) return;
  mat.userData.leafCardPatched = true;
  mat.userData.leafCard = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aCardUv;\nattribute vec3 aCardC;\nattribute vec3 aCardN;\nvarying vec2 vCardUv;\nvarying float vCardSeed;\nvarying float vCardFacing;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vCardUv = aCardUv;
          vec3 cardW = aCardC;
          vCardSeed = fract(dot(aCardC, vec3(1.7, 3.1, 2.3)));
          #ifdef USE_INSTANCING
            cardW = (instanceMatrix * vec4(aCardC, 1.0)).xyz;
            vCardSeed = fract(vCardSeed + dot(instanceMatrix[3].xz, vec2(0.131, 0.217)));
          #endif
          cardW = (modelMatrix * vec4(cardW, 1.0)).xyz;
          vec3 cardN = aCardN;
          #ifdef USE_INSTANCING
            cardN = mat3(instanceMatrix) * cardN;
          #endif
          cardN = normalize(mat3(modelMatrix) * cardN);
          vCardFacing = abs(dot(cardN, normalize(cardW - cameraPosition)));
          float cardK = 1.0 - smoothstep(${CARD_FADE_START.toFixed(1)}, ${CARD_RADIUS.toFixed(1)}, distance(cardW, cameraPosition));
          transformed = aCardC + (transformed - aCardC) * cardK;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vCardUv;
varying float vCardSeed;
varying float vCardFacing;
float lcHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float lcNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(lcHash(i), lcHash(i + vec2(1, 0)), u.x), mix(lcHash(i + vec2(0, 1)), lcHash(i + vec2(1, 1)), u.x), u.y); }`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        {
          // A ragged cluster: radial falloff broken by two noise scales,
          // then small leaf-sized gaps near its edge. Per-card seed so no
          // two clusters share an outline.
          vec2 p = vCardUv * 2.0 - 1.0;
          float s = vCardSeed * 57.0;
          float body = 1.0 - length(p) * 1.12;
          body += (lcNoise(vCardUv * 4.5 + s) - 0.5) * 0.85 + (lcNoise(vCardUv * 11.0 - s) - 0.5) * 0.4;
          // Cards seen edge-on thin out instead of showing as slivers.
          body -= (1.0 - smoothstep(0.15, 0.55, vCardFacing)) * 1.1;
          if (body < 0.12) discard;
          if (body < 0.42 && lcNoise(vCardUv * 21.0 + s * 1.3) > 0.7) discard;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Inner leaves of a cluster sit in its own shade.
        diffuseColor.rgb *= 0.82 + 0.26 * clamp(1.0 - length(vCardUv * 2.0 - 1.0), 0.0, 1.0);`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|leafCard2`;
  mat.needsUpdate = true;
}

/** Trees hidden by a zero-scale matrix (palms drawn by their own mesh). */
function hiddenAt(m: Float32Array, i: number) {
  const o = i * 16;
  return m[o] === 0 && m[o + 1] === 0 && m[o + 2] === 0 && m[o + 5] === 0;
}

interface Tracked {
  mesh: THREE.InstancedMesh;
  matrices: Float32Array;
  colors: Float32Array | null;
  total: number;
  /** Instance positions in world space (x, z), computed once. */
  xz: Float32Array;
}

/**
 * Picks, per card mesh, the nearest trees to the camera and packs them at
 * the front of the instance buffers. Trees are static, so it repacks only
 * after the camera has moved CARD_REPACK_M.
 */
export const CARD_REPACK_M = 4;
export class LeafCardLod {
  private tracked: Tracked[] = [];
  private lastCam = new THREE.Vector3(Infinity, Infinity, Infinity);
  private order: number[] = [];

  /** Finds the card meshes under a freshly attached group. */
  register(root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh || mesh.name !== CARD_NAME) return;
      if (this.tracked.some((t) => t.mesh === mesh)) return;
      // The buffer holds every tree; count is the drawn prefix (0 as built).
      const total = mesh.instanceMatrix.count;
      // Bounds computed from a 0..220 prefix would be wrong; the drawn set
      // is already limited to ~60 m around the camera.
      mesh.frustumCulled = false;
      const matrices = new Float32Array(mesh.instanceMatrix.array as Float32Array);
      const colors = mesh.instanceColor ? new Float32Array(mesh.instanceColor.array as Float32Array) : null;
      const xz = new Float32Array(total * 2);
      const v = new THREE.Vector3();
      for (let i = 0; i < total; i++) {
        if (hiddenAt(matrices, i)) { xz[i * 2] = xz[i * 2 + 1] = NaN; continue; }
        v.set(matrices[i * 16 + 12], matrices[i * 16 + 13], matrices[i * 16 + 14]).applyMatrix4(mesh.matrixWorld);
        xz[i * 2] = v.x; xz[i * 2 + 1] = v.z;
      }
      mesh.count = 0;
      this.tracked.push({ mesh, matrices, colors, total, xz });
    });
    this.lastCam.set(Infinity, Infinity, Infinity);
  }

  /** Forget the card meshes under a group that is being removed. */
  unregister(root: THREE.Object3D) {
    const gone = new Set<THREE.Object3D>();
    root.traverse((o) => { if (o.name === CARD_NAME) gone.add(o); });
    if (gone.size) this.tracked = this.tracked.filter((t) => !gone.has(t.mesh));
  }

  clear() { this.tracked = []; this.lastCam.set(Infinity, Infinity, Infinity); }

  /** Registered but not (yet) in a scene: a tile still being attached. */
  private static attached(mesh: THREE.Object3D) {
    let o: THREE.Object3D = mesh;
    while (o.parent) o = o.parent;
    return (o as THREE.Scene).isScene === true;
  }

  /** Number of trees currently drawn with cards (tests, bench). */
  get drawn() { return this.tracked.reduce((n, t) => n + t.mesh.count, 0); }

  update(camPos: THREE.Vector3) {
    if (!this.tracked.length) return;
    if (this.lastCam.distanceToSquared(camPos) < CARD_REPACK_M * CARD_REPACK_M) return;
    // A tile registered before it is attached repacks once it appears.
    let pending = false;
    // 3D distance to the crown (~4 m up), matching the shader's shrink: a
    // high map camera draws no cards even straight above a park.
    const dy = camPos.y - 4;
    const r2 = CARD_RADIUS * CARD_RADIUS - dy * dy;
    for (const t of this.tracked) {
      if (!LeafCardLod.attached(t.mesh)) { pending = true; continue; }
      const order = this.order;
      order.length = 0;
      for (let i = 0; i < t.total; i++) {
        const dx = t.xz[i * 2] - camPos.x, dz = t.xz[i * 2 + 1] - camPos.z;
        if (dx * dx + dz * dz <= r2) order.push(i); // NaN (hidden) never passes
      }
      if (order.length > CARD_MAX_TREES) {
        const d = (i: number) => (t.xz[i * 2] - camPos.x) ** 2 + (t.xz[i * 2 + 1] - camPos.z) ** 2;
        order.sort((a, b) => d(a) - d(b));
        order.length = CARD_MAX_TREES;
      }
      if (r2 <= 0) order.length = 0;
      const dstM = t.mesh.instanceMatrix.array as Float32Array;
      const dstC = t.mesh.instanceColor?.array as Float32Array | undefined;
      for (let k = 0; k < order.length; k++) {
        const i = order[k];
        dstM.set(t.matrices.subarray(i * 16, i * 16 + 16), k * 16);
        if (dstC && t.colors) dstC.set(t.colors.subarray(i * 3, i * 3 + 3), k * 3);
      }
      if (order.length || t.mesh.count) {
        t.mesh.count = order.length;
        t.mesh.instanceMatrix.needsUpdate = true;
        if (t.mesh.instanceColor) t.mesh.instanceColor.needsUpdate = true;
      }
    }
    if (!pending) this.lastCam.copy(camPos);
  }
}
