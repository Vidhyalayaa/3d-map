import * as THREE from 'three';

/**
 * REALISM ROADMAP item 3 — dynamic reflections.
 *
 * A single pooled {@link THREE.CubeCamera} re-renders the actual
 * surroundings (buildings, trees, sky, sun) from the player's eye and
 * feeds the result through a {@link THREE.PMREMGenerator} so it becomes a
 * roughness-prefiltered environment map. Assigned to `scene.environment`,
 * every physical surface that already reads the IBL — car clearcoat, glass,
 * chrome, wet asphalt and water (all set with an `envMapIntensity`) — now
 * mirrors the real scene and the mirror changes as the camera moves, instead
 * of only showing the static procedural-sky gradient.
 *
 * Cost control (keeps the Smoothness Round guarantees):
 *   - one shared cube target + one reused PMREM target, no per-frame allocation;
 *   - a capture happens only when the focus moved past a threshold OR a frame
 *     budget elapsed, never while paused and never in map mode;
 *   - the capture is at a reduced face size and the whole system is off on
 *     mobile / low quality, where the static sky IBL stays.
 *
 * It only ever writes `scene.environment`; {@link restoreTo} puts the caller's
 * static sky IBL back, so turning reflections off restores the previous look
 * exactly. The capture reuses whatever `scene.environment` the sky set a frame
 * earlier (standard one-frame-stale reflection), so no feedback build-up.
 */
export interface ReflectionOptions {
  /** Cube face resolution. 256 keeps clearcoat crisp without a frame spike. */
  faceSize?: number;
  /** Re-capture at least this often even when standing still. */
  everyFrames?: number;
  /** Re-capture early once the focus moves this many metres. */
  moveThreshold?: number;
  /** Eye height above the focus point for the capture camera. */
  eyeHeight?: number;
}

export class DynamicReflections {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly cubeRT: THREE.WebGLCubeRenderTarget;
  private readonly cubeCam: THREE.CubeCamera;
  private readonly pmrem: THREE.PMREMGenerator;
  /** Reused PMREM output; its `.texture` identity is stable across refreshes. */
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private readonly lastPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  private frameAcc = 1e9;
  private readonly everyFrames: number;
  private readonly moveThreshold: number;
  private readonly eyeHeight: number;
  /** True once a capture has produced an env texture. */
  active = false;

  constructor(renderer: THREE.WebGLRenderer, opts: ReflectionOptions = {}) {
    this.renderer = renderer;
    const faceSize = opts.faceSize ?? 256;
    this.everyFrames = opts.everyFrames ?? 18;
    this.moveThreshold = opts.moveThreshold ?? 14;
    this.eyeHeight = opts.eyeHeight ?? 2.2;
    this.cubeRT = new THREE.WebGLCubeRenderTarget(faceSize, {
      type: THREE.HalfFloatType,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.cubeCam = new THREE.CubeCamera(1, 5000, this.cubeRT);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();
  }

  /** The stable prefiltered env texture, or null before the first capture. */
  get texture(): THREE.Texture | null {
    return this.envTarget?.texture ?? null;
  }

  /**
   * Capture the surroundings at `focus` if due, prefilter it, and assign it to
   * `scene.environment`. Returns true when a capture ran this call (so the
   * caller can request an on-demand shadow pass or similar if it wants).
   *
   * Throttled: unless `force` is set, it skips while the focus has barely
   * moved and the frame budget has not elapsed, reusing the last env texture.
   */
  update(scene: THREE.Scene, focus: THREE.Vector3, force = false): boolean {
    const moved = focus.distanceToSquared(this.lastPos) > this.moveThreshold * this.moveThreshold;
    this.frameAcc++;
    if (!force && this.envTarget && !moved && this.frameAcc < this.everyFrames) {
      // Keep the current reflection live without a re-render.
      scene.environment = this.envTarget.texture;
      return false;
    }
    this.frameAcc = 0;
    this.lastPos.copy(focus);

    // Capture from the player's eye. Keep the previous env on the materials
    // during the render (one-frame-stale reflection, the standard trick) so
    // the mirrored buildings and ground are lit, not black.
    this.cubeCam.position.set(focus.x, focus.y + this.eyeHeight, focus.z);
    const prevEnv = scene.environment;
    this.cubeCam.update(this.renderer, scene);
    scene.environment = prevEnv;

    // Prefilter into the reused target so the one texture object keeps its
    // identity (no churn, no per-material re-assignment needed).
    this.envTarget = this.pmrem.fromCubemap(this.cubeRT.texture, this.envTarget ?? undefined);
    scene.environment = this.envTarget.texture;
    this.active = true;
    return true;
  }

  /**
   * Hand `scene.environment` back to the caller's static IBL and go idle. Call
   * when leaving real mode or entering map mode; the next real-mode frame may
   * re-activate reflections, which re-captures from scratch.
   */
  restoreTo(scene: THREE.Scene, staticEnv: THREE.Texture | null): void {
    scene.environment = staticEnv;
    this.active = false;
    this.frameAcc = 1e9;
    this.lastPos.set(Infinity, Infinity, Infinity);
  }

  dispose(): void {
    this.cubeRT.dispose();
    this.envTarget?.dispose();
    this.pmrem.dispose();
  }
}
