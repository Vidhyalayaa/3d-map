import * as THREE from 'three';
import { visualUniforms } from './colorMode';

/**
 * Share of windows lit at a local hour (#25): most homes light up after dusk, fewer after 22h,
 * a few through the night, some again before dawn.
 */
export function litShare(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const evening = Math.exp(-((h - 20) ** 2) / 6);
  const morning = Math.exp(-((h - 5.5) ** 2) / 0.8);
  return 0.06 + 0.32 * evening + 0.12 * morning;
}

/**
 * Pools of light thrown on the ground by street lamps: one flat quad per lamp with a radial
 * falloff, additive blending, no depth writes. Instances are bucketed into ~200 m cells, each
 * its own InstancedMesh with a real bounding sphere, so the GPU only rasterises the pools near
 * the camera instead of every lamp in the city (the shared material lives on `group.userData`).
 * Children keep the name `lampPools` so spatialGraphics leaves them unmanaged, as before.
 */
export function createLampPools(bulbs: THREE.InstancedMesh, lampHeight = 6, radiusScale = 1): THREE.Group {
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uIntensity: { value: 0 }, uTime: visualUniforms.uTime },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vShimmer;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vCol = instanceColor;
        // Animation Round 1: each lamp breathes very slightly (±5%) on its
        // own phase; a rare lamp (hash < 4%) flickers like a tired sodium
        // tube. Subtle enough that the steady bulb mesh never disagrees.
        float h = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        float ph = h * 40.0;
        vShimmer = 0.95 + 0.05 * sin(uTime * 1.7 + ph) * sin(uTime * 0.43 + ph * 1.3);
        if (h < 0.04) {
          float dip = smoothstep(0.92, 1.0, sin(uTime * 2.3 + ph * 7.0) * sin(uTime * 0.31 + ph));
          vShimmer *= 1.0 - 0.45 * dip;
        }
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vShimmer;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        // Bright core under the lamp, long soft tail.
        float a = exp(-r * r * 3.6) * 0.8 + (1.0 - r) * (1.0 - r) * 0.22;
        gl_FragColor = vec4(vCol * a * uIntensity * vShimmer, 1.0);
      }`,
  });
  const n = bulbs.count;
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  // Mix of old sodium lamps (orange) and newer LED (white), as in Vietnamese cities.
  const sodium = new THREE.Color(1.0, 0.55, 0.22);
  const led = new THREE.Color(0.85, 0.88, 1.0);
  // 400 m cells: still tight enough for real frustum culling at street level, but
  // far fewer pool meshes (draw calls) than the original 200 m grid.
  const CELL = 400;
  const buckets = new Map<string, { m: THREE.Matrix4; c: THREE.Color }[]>();
  for (let i = 0; i < n; i++) {
    bulbs.getMatrixAt(i, m);
    m.decompose(p, q, s);
    const radius = (9 + ((i * 7919) % 5)) * radiusScale;
    const mat4 = new THREE.Matrix4().compose(
      new THREE.Vector3(p.x, p.y - lampHeight + 0.09, p.z),
      new THREE.Quaternion(),
      new THREE.Vector3(radius * 2, 1, radius * 2),
    );
    const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    list.push({ m: mat4, c: (i * 2654435761) % 10 < 6 ? sodium : led });
  }
  const group = new THREE.Group();
  group.name = 'lampPools';
  group.userData.material = mat;
  for (const list of buckets.values()) {
    const pools = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      pools.setMatrixAt(i, it.m);
      pools.setColorAt(i, it.c);
    });
    pools.name = 'lampPools';
    pools.renderOrder = -3;
    pools.computeBoundingSphere();
    group.add(pools);
  }
  group.visible = false;
  return group;
}
