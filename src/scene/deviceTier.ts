/**
 * Low-memory device support: pick a safe starting quality preset on the
 * first visit, instead of putting every device on 'high'.
 *
 * 'high' allocates a 4× MSAA HalfFloat composer target (plus its clone),
 * a 4096² shadow map and GTAO at up to 2× pixel ratio. On 2–4 GB phones,
 * integrated GPUs and software renderers that runs out of GPU memory and
 * the browser drops the WebGL context, so the page never finishes loading.
 *
 * recommendQuality() is pure and unit-tested; probeDevice() gathers the
 * inputs from the browser. A saved user choice always wins over this.
 */
import type { QualityPreset } from './qualityPresets';

export interface DeviceInfo {
  /** navigator.deviceMemory in GB (Chromium only; rounded down, max 8). */
  deviceMemory?: number;
  /** navigator.hardwareConcurrency (logical cores). */
  cores?: number;
  /** Touch-first device (pointer: coarse). */
  mobile: boolean;
  /** Unmasked WebGL renderer string, when the browser exposes it. */
  gpu?: string;
  /** gl.MAX_TEXTURE_SIZE. */
  maxTextureSize?: number;
  /** WebGL2 available (the composer's MSAA target needs it). */
  webgl2: boolean;
}

const SOFTWARE_GPU = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i;
/** Older integrated / mobile GPUs that cannot hold the 'high' targets. */
const WEAK_GPU = /intel\(r\) (hd|uhd) graphics( [1-6]\d{2})?\b|intel.*(gma|hd graphics [1-5]\d{3})|mali-[gt]?\d{1,2}\b|mali-4|adreno \(tm\) [3-5]\d{2}|powervr|apple a(8|9|10|11)\b/i;

type Tier = 'low' | 'medium' | 'high';
const RANK: Record<Tier, number> = { low: 0, medium: 1, high: 2 };
const lower = (a: Tier, b: Tier): Tier => (RANK[a] <= RANK[b] ? a : b);

/** Starting preset for this device. Never returns 'ultra' or 'auto'. */
export function recommendQuality(d: DeviceInfo): QualityPreset {
  if (!d.webgl2) return 'low';
  if (d.gpu && SOFTWARE_GPU.test(d.gpu)) return 'low';
  let tier: Tier = 'high';
  if (d.deviceMemory !== undefined) {
    if (d.deviceMemory <= 2) tier = lower(tier, 'low');
    else if (d.deviceMemory <= 4) tier = lower(tier, d.mobile ? 'low' : 'medium');
  }
  if (d.cores !== undefined) {
    if (d.cores <= 2) tier = lower(tier, 'low');
    else if (d.cores <= 4) tier = lower(tier, 'medium');
  }
  if (d.maxTextureSize !== undefined) {
    if (d.maxTextureSize <= 4096) tier = lower(tier, 'low');
    else if (d.maxTextureSize < 8192) tier = lower(tier, 'medium');
  }
  if (d.gpu && WEAK_GPU.test(d.gpu)) tier = lower(tier, 'medium');
  if (d.mobile) tier = lower(tier, 'medium');
  return tier;
}

/** Composer MSAA sample count per preset: the main GPU-memory lever. */
export function msaaSamplesFor(quality: QualityPreset): number {
  if (quality === 'low') return 0;
  if (quality === 'medium') return 2;
  return 4;
}

/** Reads the inputs for recommendQuality() from the browser. Never throws. */
export function probeDevice(): DeviceInfo {
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as Navigator & { deviceMemory?: number };
  const info: DeviceInfo = {
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    cores: typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 ? nav.hardwareConcurrency : undefined,
    mobile: typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches,
    webgl2: false,
  };
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (gl) {
      info.webgl2 = true;
      info.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) info.gpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
      // Free the probe context straight away; browsers cap live contexts.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    /* no WebGL: stays webgl2 = false -> 'low' */
  }
  return info;
}
