import * as THREE from 'three';
import { visualUniforms } from './colorMode';

/**
 * Share of windows lit at a local hour (#25): most homes light up after dusk, fewer after 22h,
 * a few through the night, some again before dawn.
 */
export function litShare(hour: number): number {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 12; // R92 QA: NaN hour poisoned uLit
  const evening = Math.exp(-((h - 20) ** 2) / 6);
  const morning = Math.exp(-((h - 5.5) ** 2) / 0.8);
  return 0.06 + 0.32 * evening + 0.12 * morning;
}

/**
 * Pools of light thrown on the ground by street lamps: one flat quad per lamp with a radial
 * falloff, additive blending, no depth writes. SMOOTHNESS ROUND: a single InstancedMesh for
 * every lamp (was one mesh per 400 m cell — 4 draw calls in the demo at night). A pool quad
 * is 2 triangles, so even a thousand lamps are ~2k triangles of vertex work; one draw call
 * beats per-cell frustum culling, and the fragment cost is unchanged (off-screen quads are
 * clipped before rasterisation). The shared material lives on `group.userData`; the child
 * keeps the name `lampPools` so spatialGraphics leaves it unmanaged, as before.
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
        float a = exp(-r * r * 4.2) * 0.78 + (1.0 - r) * (1.0 - r) * 0.2;
        // ROUND 92: asphalt breakup so pools are not perfect airbrush
        // discs — cheap hash grain in pool space, subtle.
        float grain = fract(sin(dot(floor(vUv * 90.0), vec2(12.9898, 78.233))) * 43758.5453);
        a *= 0.88 + 0.12 * grain;
        gl_FragColor = vec4(vCol * a * uIntensity * vShimmer, 1.0);
      }`,
  });
  const n = bulbs.count;
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  // Mix of old sodium lamps (warm) and newer LED (cool white).
  // ROUND 92: muted from (1.0,0.55,0.22) — full-saturation orange
  // pools read as cartoon; real sodium on asphalt is duller.
  const sodium = new THREE.Color(0.92, 0.58, 0.32);
  const led = new THREE.Color(0.82, 0.86, 0.92);
  const group = new THREE.Group();
  group.name = 'lampPools';
  group.userData.material = mat;
  const pools = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
  pools.count = n;
  const identity = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    bulbs.getMatrixAt(i, m);
    m.decompose(p, q, s);
    const radius = (7.5 + ((i * 7919) % 5) * 0.8) * radiusScale; // ROUND 92: tighter pools (was 9-13 m)
    pos.set(p.x, p.y - lampHeight + 0.09, p.z);
    scale.set(radius * 2, 1, radius * 2);
    pools.setMatrixAt(i, m.compose(pos, identity, scale));
    pools.setColorAt(i, (i * 2654435761) % 10 < 6 ? sodium : led);
  }
  pools.name = 'lampPools';
  pools.renderOrder = -3;
  pools.computeBoundingSphere();
  group.add(pools);
  group.visible = false;
  return group;
}
