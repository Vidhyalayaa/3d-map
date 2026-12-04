import { MathUtils } from 'three';

/** Walk-mode pitch limit (~52°): enough to look up at buildings or down at
 * ground detail, never enough to flip the view to bare sky or under the floor. */
export const WALK_PITCH_LIMIT = 0.9;
/** Radians of turn per pixel of mouse/touch travel — one value for drag and pointer lock alike. */
export const LOOK_SENSITIVITY = 0.0026;
/** Most turn a single pointer event may apply; pointer-lock engage spikes and synthetic jumps are clipped. */
export const LOOK_EVENT_LIMIT = 0.35;
/** Exponential approach rate (1/s) for smoothed look. */
export const LOOK_DAMPING = 20;
/** Exponential approach rate (1/s) for smoothed zoom. */
export const ZOOM_DAMPING = 8;
/** Chase-camera distance multiplier bounds (1 = the mode's default framing). */
export const ZOOM_MIN = 0.55;
export const ZOOM_MAX = 2.6;
/** First-person lens zoom for close inspection: default and narrowest field of view. */
export const WALK_FOV = 65;
export const WALK_FOV_MIN = 30;

export function clampPitch(pitch: number): number {
  return Number.isFinite(pitch) ? MathUtils.clamp(pitch, -WALK_PITCH_LIMIT, WALK_PITCH_LIMIT) : 0;
}

/** Turn from one pointer event's pixel travel. Mouse right turns right, mouse up looks up.
 * `scale` (<1 when zoomed in close) makes the look finer for inspection. */
export function lookDelta(dx: number, dy: number, scale = 1): { dyaw: number; dpitch: number } {
  const s = Number.isFinite(scale) ? MathUtils.clamp(scale, 0.1, 2) : 1;
  const turn = (px: number) => {
    const v = Number.isFinite(px) ? -px * LOOK_SENSITIVITY * s : 0;
    return MathUtils.clamp(v, -LOOK_EVENT_LIMIT, LOOK_EVENT_LIMIT);
  };
  return { dyaw: turn(dx), dpitch: turn(dy) };
}

/** Exponential damping that takes the short way around the circle. */
export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  if (!(dt > 0)) return current;
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (1 - Math.exp(-lambda * dt));
}

export function clampZoom(scale: number): number {
  return Number.isFinite(scale) ? MathUtils.clamp(scale, ZOOM_MIN, ZOOM_MAX) : 1;
}

export function clampFov(fov: number): number {
  return Number.isFinite(fov) ? MathUtils.clamp(fov, WALK_FOV_MIN, WALK_FOV) : WALK_FOV;
}

/** How close the view is, as a 0.35–1 factor: 1 at default framing,
 * smaller when zoomed in. Drives finer look sensitivity and a slower
 * inspection pace at close range. Pass fov/WALK_FOV (first person)
 * or the chase zoom scale (third person). */
export function closeScale(ratio: number): number {
  return Number.isFinite(ratio) ? MathUtils.clamp(ratio, 0.35, 1) : 1;
}

/** Dolly factor from a wheel event: >1 moves the camera farther, <1 closer. */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1;
  const pixels = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1);
  return MathUtils.clamp(Math.exp(pixels * 0.0012), 0.5, 2);
}

/** Dolly factor from a pinch: fingers apart (next > previous) moves closer. */
export function pinchFactor(previous: number, next: number): number {
  if (!(previous > 0) || !(next > 0)) return 1;
  return MathUtils.clamp(previous / next, 0.5, 2);
}
