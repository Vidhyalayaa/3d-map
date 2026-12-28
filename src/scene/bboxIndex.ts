/**
 * Uniform-grid index over building footprint bounding boxes.
 *
 * Plot detection tests every house against every other building to decide
 * whether its footprint is detached. That is O(houses × buildings) and was a
 * noticeable slice of the main-thread city build. Indexing the boxes in
 * coarse cells makes each query local while returning the exact same result.
 */
export interface BBox2 {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export class BuildingBoxIndex {
  private readonly cell = 24;
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly boxes: readonly BBox2[]) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!(b.maxX >= b.minX) || !(b.maxZ >= b.minZ)) continue;
      for (let gx = Math.floor(b.minX / this.cell); gx <= Math.floor(b.maxX / this.cell); gx++) {
        for (let gz = Math.floor(b.minZ / this.cell); gz <= Math.floor(b.maxZ / this.cell); gz++) {
          const k = `${gx},${gz}`;
          const list = this.buckets.get(k);
          if (list) list.push(i);
          else this.buckets.set(k, [i]);
        }
      }
    }
  }

  /** True when any box other than `self` intersects the given rectangle. */
  overlaps(minX: number, maxX: number, minZ: number, maxZ: number, self: number): boolean {
    const c = this.cell;
    const seen = new Set<number>();
    for (let gx = Math.floor(minX / c); gx <= Math.floor(maxX / c); gx++) {
      for (let gz = Math.floor(minZ / c); gz <= Math.floor(maxZ / c); gz++) {
        const list = this.buckets.get(`${gx},${gz}`);
        if (!list) continue;
        for (const i of list) {
          if (i === self || seen.has(i)) continue;
          seen.add(i);
          const o = this.boxes[i];
          if (minX < o.maxX && maxX > o.minX && minZ < o.maxZ && maxZ > o.minZ) return true;
        }
      }
    }
    return false;
  }
}
