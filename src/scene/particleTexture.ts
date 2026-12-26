import * as THREE from 'three';

/**
 * Soft round sprite for `THREE.Points` systems (smoke, dust, spray), generated
 * once with no DOM so it is offline-safe and deterministic. Without a map a
 * Point renders as a hard opaque square, so particles read as blocks; a
 * feathered radial alpha makes each one a soft puff instead. Shared module
 * singleton — one 64×64 texture for the whole app, lives for its lifetime.
 */
let softParticleTex: THREE.DataTexture | null = null;

export function softParticleTexture(): THREE.DataTexture {
  if (softParticleTex) return softParticleTex;
  const S = 64, data = new Uint8Array(S * S * 4), c = (S - 1) / 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    const d = Math.min(1, Math.hypot((x - c) / c, (y - c) / c));
    // Soft core, feathered rim (smoothstep) so there is no hard edge.
    const s = 1 - d * d * (3 - 2 * d);
    data[i] = data[i + 1] = data[i + 2] = 255;
    data[i + 3] = Math.round(Math.max(0, Math.min(1, s)) * 255);
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  softParticleTex = tex;
  return tex;
}
