import * as THREE from 'three';

/**
 * RUNWAY MARKINGS: layout for the airport strip in the runway's local frame
 * (X across, Z along; take-off from the +Z threshold runs toward −Z, on
 * heading `headingDeg`). Everything is an axis-aligned ground quad, so all
 * paint merges into one mesh and all tyre rubber into a second one. The old
 * strip drew ~25 dash meshes with a material each.
 *
 * Proportions follow the usual ICAO pattern, scaled to the strip:
 * threshold "piano keys", 2-digit designators, edge lines, a dashed
 * centreline, aiming-point blocks, and rubber deposits in both touchdown
 * zones.
 */
export interface RunwayQuad {
  /** Centre in runway-local metres. */
  x: number; z: number;
  /** Size across (X) and along (Z), metres. */
  w: number; l: number;
}

export interface RunwayMarkingLayout {
  paint: RunwayQuad[];
  rubber: RunwayQuad[];
  /** Designators painted at the +Z end (take-off on headingDeg) and the −Z end. */
  designators: [string, string];
}

/** Runway designator: magnetic-style heading / 10, 1..36, two digits. */
export function runwayDesignator(headingDeg: number): string {
  const h = Number.isFinite(headingDeg) ? ((headingDeg % 360) + 360) % 360 : 0;
  const n = Math.round(h / 10) % 36 || 36;
  return String(n).padStart(2, '0');
}

// Seven-segment glyphs: segments a b c d e f g.
const SEGMENTS: Record<string, string> = {
  0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg',
  5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
};

/**
 * Quads for `text` read by a pilot rolling in direction `dir` (−1: toward −Z,
 * +1: toward +Z), with the glyph bottom edge at `baseZ`. Glyph cell is
 * `w` wide and `h` tall, with stroke `s`.
 */
function glyphQuads(text: string, baseZ: number, dir: -1 | 1, w = 3.6, h = 9, s = 0.9, gap = 1.8): RunwayQuad[] {
  const out: RunwayQuad[] = [];
  const total = text.length * w + (text.length - 1) * gap;
  // Reader facing −Z has +X on the right; facing +Z, right is −X.
  const right = dir === -1 ? 1 : -1;
  // Text "up" runs along the roll direction.
  const up = dir;
  const quad = (u0: number, v0: number, u1: number, v1: number, left: number) => {
    const xa = (left + u0) * right, xb = (left + u1) * right;
    const za = baseZ + v0 * up, zb = baseZ + v1 * up;
    out.push({ x: (xa + xb) / 2, z: (za + zb) / 2, w: Math.abs(xb - xa), l: Math.abs(zb - za) });
  };
  [...text].forEach((ch, i) => {
    const segs = SEGMENTS[ch] ?? '';
    const left = -total / 2 + i * (w + gap);
    const mid = h / 2;
    if (segs.includes('a')) quad(0, h - s, w, h, left);
    if (segs.includes('g')) quad(0, mid - s / 2, w, mid + s / 2, left);
    if (segs.includes('d')) quad(0, 0, w, s, left);
    if (segs.includes('f')) quad(0, mid, s, h, left);
    if (segs.includes('b')) quad(w - s, mid, w, h, left);
    if (segs.includes('e')) quad(0, 0, s, mid, left);
    if (segs.includes('c')) quad(w - s, 0, w, mid, left);
  });
  return out;
}

/** Deterministic PRNG so the rubber pattern is identical on every load. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function runwayMarkingLayout(length: number, width: number, headingDeg: number): RunwayMarkingLayout {
  const L = Number.isFinite(length) ? Math.max(0, length) : 0;
  const W = Number.isFinite(width) ? Math.max(6, width) : 30;
  const designators: [string, string] = [runwayDesignator(headingDeg), runwayDesignator(headingDeg + 180)];
  const paint: RunwayQuad[] = [];
  const rubber: RunwayQuad[] = [];
  if (L < 60) return { paint, rubber, designators };
  const half = L / 2;
  const full = L >= 400; // short strips: edge + centre lines only

  // Edge lines.
  for (const sx of [-1, 1]) paint.push({ x: sx * (W / 2 - 1.2), z: 0, w: 0.9, l: L - 4 });

  let centreFrom = half - 20;
  if (full) {
    // Threshold piano keys: 1.8 m stripes, 30 m long, 6 m in from each end.
    const keys = Math.max(1, Math.min(4, Math.floor((W / 2 - 2.4) / 3.6)));
    for (const end of [-1, 1]) {
      const zc = end * (half - 6 - 15);
      for (let i = 0; i < keys; i++) for (const sx of [-1, 1]) paint.push({ x: sx * (2.4 + i * 3.6), z: zc, w: 1.8, l: 30 });
    }
    // Designators just past the keys: rolling from +Z the pilot reads
    // designators[0]; from −Z, designators[1].
    paint.push(...glyphQuads(designators[0], half - 42, -1));
    paint.push(...glyphQuads(designators[1], -(half - 42), 1));
    // Aiming points (short-runway placement, 150 m from each threshold).
    for (const end of [-1, 1]) for (const sx of [-1, 1]) {
      paint.push({ x: sx * Math.min(6, W / 2 - 4), z: end * (half - 150), w: 4, l: 30 });
    }
    centreFrom = half - 62;
    // Rubber deposits in both touchdown zones (80–330 m in), along the
    // main-gear tracks a few metres either side of the centreline.
    const rnd = mulberry32(Math.round(L * 7 + W * 131));
    for (const end of [-1, 1]) {
      for (let i = 0; i < 26; i++) {
        const along = 80 + rnd() * 250;
        const track = (rnd() < 0.5 ? -1 : 1) * (1.4 + rnd() * 2.2);
        rubber.push({ x: track, z: end * (half - along), w: 0.35 + rnd() * 0.45, l: 12 + rnd() * 48 });
      }
    }
  }
  // Dashed centreline: 30 m dash, 20 m gap.
  for (let z = centreFrom; z - 30 > -centreFrom; z -= 50) paint.push({ x: 0, z: z - 15, w: 0.9, l: 30 });
  return { paint, rubber, designators };
}

/** One indexed, upward-facing BufferGeometry holding every quad at height y. */
export function quadsGeometry(quads: RunwayQuad[], y: number): THREE.BufferGeometry {
  const pos = new Float32Array(quads.length * 12);
  const nrm = new Float32Array(quads.length * 12);
  const idx = new Uint32Array(quads.length * 6);
  quads.forEach((q, i) => {
    const x0 = q.x - q.w / 2, x1 = q.x + q.w / 2, z0 = q.z - q.l / 2, z1 = q.z + q.l / 2;
    pos.set([x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0], i * 12);
    for (let k = 0; k < 4; k++) nrm[i * 12 + k * 3 + 1] = 1;
    const b = i * 4;
    // Counter-clockwise seen from above (+Y), so the faces point up.
    idx.set([b, b + 1, b + 2, b, b + 2, b + 3], i * 6);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}
