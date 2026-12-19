import { describe, expect, it } from 'vitest';
import { residentTileLimit } from '../src/world/WorldStreamer';

describe('performance plan P2', () => {
  it('mobile profile keeps the 3x3 neighbourhood (9) on phones and low-memory devices, 12 elsewhere', () => {
    expect(residentTileLimit({ deviceMemoryGb: 8, coarsePointer: false, shortSidePx: 900 })).toBe(12);
    expect(residentTileLimit({})).toBe(12);
    expect(residentTileLimit({ deviceMemoryGb: 4 })).toBe(9);
    expect(residentTileLimit({ deviceMemoryGb: 8, coarsePointer: true, shortSidePx: 390 })).toBe(9);
    // A touch laptop/tablet with a large screen keeps the desktop budget.
    expect(residentTileLimit({ deviceMemoryGb: 8, coarsePointer: true, shortSidePx: 1024 })).toBe(12);
  });
});
