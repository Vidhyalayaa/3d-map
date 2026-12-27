export interface LabelPolicy {
  readonly poiRadius: number;
  readonly roadRadius: number;
  readonly maxLabels: number;
}

export type PlaceLabelKind = 'poi' | 'road' | 'destination';
const WALK: LabelPolicy = Object.freeze({ poiRadius: 90, roadRadius: 120, maxLabels: 6 });
const RIDE: LabelPolicy = Object.freeze({ poiRadius: 150, roadRadius: 180, maxLabels: 8 });
const FLIGHT: LabelPolicy = Object.freeze({ poiRadius: 300, roadRadius: 350, maxLabels: 10 });
const OVERVIEW: LabelPolicy = Object.freeze({ poiRadius: 900, roadRadius: 500, maxLabels: 24 });

/** Local labels use horizontal distance from the player. Altitude never expands
 * the range; overview alone uses the broader context appropriate to a map.
 */
export function labelPolicy(mode: string): LabelPolicy {
  if (mode === 'walk') return WALK;
  if (mode === 'tuktuk' || mode === 'bike' || mode === 'race' || mode === 'drive') return RIDE;
  if (mode === 'helicopter' || mode === 'fly' || mode === 'jet') return FLIGHT;
  return OVERVIEW;
}

/** Explicitly pinned destinations remain visible beyond the local-label range.
 * Screen bounds, overlap and the policy's label budget are applied by the caller.
 */
export function labelAllowed(kind: PlaceLabelKind, horizontalDistance: number, mode: string): boolean {
  if (!Number.isFinite(horizontalDistance) || horizontalDistance < 0) return false;
  if (kind === 'destination') return true;
  const policy = labelPolicy(mode);
  return horizontalDistance <= (kind === 'road' ? policy.roadRadius : policy.poiRadius);
}
