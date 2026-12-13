/**
 * AAA STAGE 5 / A7 (round 67) — foot placement / ground contact.
 *
 * Pure logic shared by the player (Explore) and NPCs (People):
 * one ground-height sampler over the real road segments (with a
 * kerb blend so feet do not pop at the carriageway edge), a
 * step-up / step-down / fall resolver so feet stay planted on
 * slopes, kerbs and door steps without floating or sinking, and
 * slope grip helpers (slow uphill, slide only past the grip
 * limit). No geometry is invented: heights come from the road
 * data the scene already built; off-road ground is y=0, the
 * flat town plane the rest of the engine assumes.
 */

/** Tallest rise a walker steps onto in one move (kerb ~0.14 m,
 *  door step 0.14 m, a low plinth). Above this it is a wall. */
export const STEP_UP_MAX = 0.45;
/** Deepest drop the feet snap down without going airborne. */
export const STEP_DOWN_SNAP = 0.6;
/** Steepest walkable grade (rise/run). The interior stair is
 *  3.05 m over ~4.2 m = 0.73, so the limit sits above it. */
export const MAX_WALK_GRADE = 0.85;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function canStepUp(fromY: number, toY: number): boolean {
  return Number.isFinite(fromY) && Number.isFinite(toY) && toY - fromY <= STEP_UP_MAX;
}

/** Grade (rise/run) between two ground samples. */
export function slopeGrade(fromY: number, toY: number, distance: number): number {
  if (!Number.isFinite(fromY + toY + distance) || distance <= 0) return 0;
  return (toY - fromY) / distance;
}

/**
 * Pace multiplier on a slope: uphill slows, gentle downhill
 * helps a little, and past the grip grade the walker can only
 * creep (the slide helper below takes over). gradeAlong is the
 * signed grade in the direction of travel.
 */
export function slopeSpeedFactor(gradeAlong: number): number {
  if (!Number.isFinite(gradeAlong)) return 1;
  if (gradeAlong > MAX_WALK_GRADE) return 0.25;
  if (gradeAlong > 0) return clamp(1 - gradeAlong * 0.55, 0.5, 1);
  return clamp(1 - gradeAlong * 0.18, 1, 1.12);
}

/**
 * Downhill slide velocity (m/s) when the ground gradient beats
 * shoe grip; zero on any walkable slope. People are never
 * harmed by it — it is a footing slide, capped gentle.
 */
export function slopeSlide(gradX: number, gradZ: number, grip = MAX_WALK_GRADE): { x: number; z: number } {
  const mag = Math.hypot(gradX, gradZ);
  if (!Number.isFinite(mag) || mag <= grip || mag === 0) return { x: 0, z: 0 };
  const speed = Math.min(2.2, (mag - grip) * 3.2);
  return { x: (-gradX / mag) * speed, z: (-gradZ / mag) * speed };
}

export interface GroundState { y: number; grounded: boolean; steppedUp: boolean; landed: boolean }

/**
 * Stateful foot resolver. Feed it the sampled ground height
 * under the walker each frame:
 * - rise within STEP_UP_MAX: feet lift smoothly onto it
 *   (kerb/step/stair tread, no pop, no sink);
 * - rise beyond it: refused (y held) — the caller treats the
 *   move as blocked, so nobody climbs a wall by walking;
 * - drop within STEP_DOWN_SNAP: feet follow down promptly
 *   (no floating off a kerb);
 * - deeper drop: airborne fall under gravity until contact,
 *   then a single landed flag (no bounce, no harm).
 */
export class GroundContact {
  y = 0;
  private vy = 0;
  private prevTarget: number | null = null;
  grounded = true;

  snap(y: number): void {
    this.y = Number.isFinite(y) ? y : 0;
    this.vy = 0;
    this.prevTarget = this.y;
    this.grounded = true;
  }

  update(targetY: number, dt: number): GroundState {
    if (!Number.isFinite(targetY) || !Number.isFinite(dt) || dt <= 0) {
      return { y: this.y, grounded: this.grounded, steppedUp: false, landed: false };
    }
    const targetRise = this.prevTarget === null ? 0 : targetY - this.prevTarget;
    this.prevTarget = targetY;
    const diff = targetY - this.y;
    if (diff > 0) {
      if (!canStepUp(this.y, targetY) && this.grounded) {
        return { y: this.y, grounded: true, steppedUp: false, landed: false };
      }
      // Fast critically-damped lift: a 0.14 m kerb is taken in
      // ~0.1 s, a stair ramp (target rising continuously) is
      // tracked with centimetre lag at run pace.
      const lift = diff * (1 - Math.exp(-16 * dt));
      // Feedforward for a continuously rising target (stair
      // ramp at run pace): track the ramp instead of lagging
      // a tread behind. A one-frame step (kerb) gets no
      // feedforward, so it still eases.
      const feed = targetRise > 0 && targetRise < 0.08 ? targetRise * 0.92 : 0;
      this.y += Math.min(diff, Math.max(lift, Math.min(diff, 2.6 * dt)) + feed);
      if (targetY - this.y < 0.002) this.y = targetY;
      this.vy = 0;
      const landed = !this.grounded;
      this.grounded = true;
      return { y: this.y, grounded: true, steppedUp: diff > 0.03, landed };
    }
    if (diff >= -STEP_DOWN_SNAP && this.grounded) {
      // Step down: follow promptly so feet never hover.
      const drop = -diff * (1 - Math.exp(-14 * dt));
      this.y -= Math.min(-diff, Math.max(drop, Math.min(-diff, 2.2 * dt)));
      if (this.y - targetY < 0.002) this.y = targetY;
      return { y: this.y, grounded: true, steppedUp: false, landed: false };
    }
    // Airborne: gravity fall to the sampled ground.
    this.grounded = false;
    this.vy -= 9.81 * dt;
    this.y += this.vy * dt;
    if (this.y <= targetY) {
      this.y = targetY;
      this.vy = 0;
      this.grounded = true;
      return { y: this.y, grounded: true, steppedUp: false, landed: true };
    }
    return { y: this.y, grounded: false, steppedUp: false, landed: false };
  }
}

// ------------------------------------------------------------------
// Road ground sampler (grid-indexed; replaces the O(n) scan the
// drive code used per frame, and gives walkers/NPCs the same
// heights vehicles already rode on).
// ------------------------------------------------------------------

export interface GroundSegment {
  ax: number; az: number; bx: number; bz: number;
  ay: number; by: number; width: number; surface: string;
}

export interface GroundSample {
  /** Ground height at the point (kerb-blended at road edges). */
  height: number;
  onRoad: boolean;
  surface: string;
  distance: number;
}

const CELL = 40;
/** Beyond this from every segment the answer is the flat plane. */
const QUERY_RADIUS = 20;

export class RoadGroundSampler {
  private cells = new Map<string, GroundSegment[]>();
  readonly size: number;

  constructor(segments: readonly GroundSegment[]) {
    this.size = segments.length;
    for (const s of segments) {
      const minX = Math.min(s.ax, s.bx) - QUERY_RADIUS, maxX = Math.max(s.ax, s.bx) + QUERY_RADIUS;
      const minZ = Math.min(s.az, s.bz) - QUERY_RADIUS, maxZ = Math.max(s.az, s.bz) + QUERY_RADIUS;
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++) {
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
          const key = `${cx}:${cz}`;
          const cell = this.cells.get(key) ?? [];
          cell.push(s);
          this.cells.set(key, cell);
        }
      }
    }
  }

  sample(x: number, z: number): GroundSample {
    let distance = Infinity, height = 0, width = 6, surface = 'asphalt';
    const cell = this.cells.get(`${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`);
    if (cell) {
      for (const s of cell) {
        const dx = s.bx - s.ax, dz = s.bz - s.az;
        const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
        if (d < distance) {
          distance = d;
          height = s.ay + (s.by - s.ay) * t;
          width = s.width;
          surface = s.surface;
        }
      }
    }
    if (!Number.isFinite(distance) || distance > QUERY_RADIUS) {
      return { height: 0, onRoad: false, surface: 'offroad', distance };
    }
    const half = width / 2;
    if (distance <= half) return { height, onRoad: true, surface, distance };
    // Kerb blend: carriageway height eases to the flat plane
    // over 0.6 m past the edge, so a foot crossing the kerb
    // rises/falls gradually instead of popping by the full
    // road height in one frame. (Legacy drive code cut height
    // to 0 at half+1 m; inside that band this only smooths.)
    const edge = clamp(1 - (distance - half) / 0.6, 0, 1);
    return { height: height * edge * edge * (3 - 2 * edge), onRoad: false, surface: 'offroad', distance };
  }

  /** Signed grade along a heading, sampled ±span metres. */
  gradeAlong(x: number, z: number, dirX: number, dirZ: number, span = 3): number {
    const len = Math.hypot(dirX, dirZ);
    if (len === 0) return 0;
    const ux = dirX / len, uz = dirZ / len;
    const ahead = this.sample(x + ux * span, z + uz * span).height;
    const behind = this.sample(x - ux * span, z - uz * span).height;
    return slopeGrade(behind, ahead, span * 2);
  }

  /** Ground gradient (rise per metre in +x / +z). */
  gradient(x: number, z: number): { x: number; z: number } {
    const e = 1;
    return {
      x: (this.sample(x + e, z).height - this.sample(x - e, z).height) / (2 * e),
      z: (this.sample(x, z + e).height - this.sample(x, z - e).height) / (2 * e),
    };
  }
}
