import {describe,it,expect} from 'vitest';
import {bearingFromVector,bearingFromYaw,cardinalDirection,movementNavigation} from '../src/scene/navigation';
describe('north-up player navigation',()=>{
  it('maps world movement to north east south west and diagonals',()=>{
    expect(bearingFromVector(0,-2)).toBe(0);expect(bearingFromVector(2,0)).toBe(90);
    expect(bearingFromVector(0,2)).toBe(180);expect(bearingFromVector(-2,0)).toBe(270);
    expect(bearingFromVector(2,-2)).toBe(45);expect(bearingFromVector(-2,2)).toBe(225);
  });
  it('shows actual travel direction while drifting or reversing, separate from nose heading',()=>{
    expect(movementNavigation(0,2,0)).toEqual({heading:0,course:90});
    expect(movementNavigation(0,0,2)).toEqual({heading:0,course:180});
    expect(bearingFromYaw(Math.PI/2)).toBe(270);
  });
  it('does not invent movement when stopped and wraps compass labels',()=>{
    expect(bearingFromVector(0,0)).toBeNull();expect(bearingFromVector(.01,.01)).toBeNull();expect(bearingFromVector(NaN,2)).toBeNull();
    expect(cardinalDirection(360)).toBe('N');expect(cardinalDirection(-90)).toBe('W');expect(cardinalDirection(134)).toBe('SE');
  });
});
