import {describe,it,expect} from 'vitest';
import {moveWalking,type WalkingBlocked} from '../src/scene/walkCollision';

// Exact circle/rectangle overlap, representing the polygon query used by Explore.
const rectangle=(left:number,right:number,top:number,bottom:number):WalkingBlocked=>(x,z,r)=>{
  const nearestX=Math.max(left,Math.min(right,x)),nearestZ=Math.max(top,Math.min(bottom,z));
  return Math.hypot(x-nearestX,z-nearestZ)<=r;
};

describe('swept circular walking collision',()=>{
  it('cannot tunnel through a thin wall during a long walking or running frame',()=>{
    const wall=rectangle(.5,.62,-5,5);
    const result=moveWalking({x:0,z:0},{x:3,z:0},wall);
    expect(result.blocked).toBe(true);expect(result.x).toBeLessThanOrEqual(.18);
    expect(result.x).toBeGreaterThan(.1799);expect(result.z).toBe(0);
  });
  it('holds the player radius away from the wall while preserving motion along it',()=>{
    const wall=rectangle(.5,.62,-5,5);
    const result=moveWalking({x:0,z:0},{x:2,z:2},wall);
    expect(result.x).toBeCloseTo(.18,4);expect(result.z).toBeCloseTo(2,8);
    expect(wall(result.x,result.z,.32)).toBe(false);
  });
  it('stops at a closed corner instead of sliding through the second wall',()=>{
    const east=rectangle(.5,.62,-5,5),south=rectangle(-5,5,.8,.92);
    const blocked:WalkingBlocked=(x,z,r)=>east(x,z,r)||south(x,z,r);
    const result=moveWalking({x:0,z:0},{x:3,z:3},blocked);
    expect(result.x).toBeCloseTo(.18,4);expect(result.z).toBeCloseTo(.48,4);
    expect(blocked(result.x,result.z,.32)).toBe(false);
  });
  it('passes a genuine gate opening, but rejects gaps narrower than the player',()=>{
    const gate=(halfGap:number):WalkingBlocked=>{
      const left=rectangle(-5,-halfGap,1,1.12),right=rectangle(halfGap,5,1,1.12);
      return (x,z,r)=>left(x,z,r)||right(x,z,r);
    };
    const open=moveWalking({x:0,z:0},{x:0,z:3},gate(.7));
    expect(open.z).toBeCloseTo(3);expect(open.blocked).toBe(false);
    const narrow=moveWalking({x:0,z:0},{x:0,z:3},gate(.2));
    expect(narrow.z).toBeLessThan(1);expect(narrow.blocked).toBe(true);
  });
  it('has consistent wall contact at different frame rates',()=>{
    const wall=rectangle(.5,.62,-5,5);
    const positions=[15,30,60,120].map(fps=>{
      let position={x:0,z:0};
      for(let i=0;i<fps;i++)position=moveWalking(position,{x:3/fps,z:1/fps},wall);
      return position;
    });
    for(const position of positions){expect(position.x).toBeCloseTo(.18,4);expect(position.z).toBeCloseTo(1,8);}
  });
  it('allows a small clear step out of an overlap, and never teleports out of a deep overlap',()=>{
    const wall=rectangle(.5,.62,-5,5);
    const near=moveWalking({x:.93,z:0},{x:.05,z:0},wall);
    expect(near.x).toBeCloseTo(.98);
    const embedded=moveWalking({x:.55,z:0},{x:.05,z:0},wall);
    expect(embedded.x).toBe(.55);expect(embedded.blocked).toBe(true);
  });
  it('ignores malformed displacement instead of contaminating the player position',()=>{
    expect(moveWalking({x:1,z:2},{x:NaN,z:1},()=>false)).toEqual({x:1,z:2,blocked:true});
    expect(moveWalking({x:1,z:2},{x:0,z:0},()=>true)).toEqual({x:1,z:2,blocked:false});
  });
});
