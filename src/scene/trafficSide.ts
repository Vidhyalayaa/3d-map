import type { RegionProfile } from '../regions';

/** Convert a right-driving lane position to pointAt's path-relative offset. */
export function vehiclePathOffset(lateral: number, direction: 1 | -1, side: RegionProfile['drivingSide']): number {
  return lateral * direction * (side === 'left' ? -1 : 1);
}
