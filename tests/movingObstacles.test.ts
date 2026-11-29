import {describe,it,expect} from 'vitest';
import {MovingObstacleIndex,shouldYieldToPlayer,type MovingCapsule} from '../src/scene/movingObstacles';
const car:MovingCapsule={x:0,z:0,dx:0,dz:-1,length:4.3,width:1.9};
describe('visible traffic collision footprints',()=>{
  it('blocks the body and capsule end caps with player-width clearance',()=>{
    const index=new MovingObstacleIndex();index.add(car);
    expect(index.blocksCircle(0,0,.35)).toBe(true);
    expect(index.blocksCircle(1.25,0,.35)).toBe(true);
    expect(index.blocksCircle(1.31,0,.35)).toBe(false);
    expect(index.blocksCircle(0,-2.48,.35)).toBe(true);
    expect(index.blocksCircle(0,-2.51,.35)).toBe(false);
  });
  it('queries neighbouring buckets for long vehicles and crossing player circles',()=>{
    const index=new MovingObstacleIndex();index.add({x:10.2,z:0,dx:1,dz:0,length:11,width:2.5});
    expect(index.blocksCircle(5,0,.4)).toBe(true);
    expect(index.blocksCircle(15.8,0,.4)).toBe(true);
    expect(index.blocksCircle(10.2,2,.9)).toBe(true);
    expect(index.blocksCircle(10.2,2.2,.9)).toBe(false);
    expect(index.blocksCircle(100,100,1)).toBe(false);
  });
  it('does not index hidden vehicles and clears old per-frame positions',()=>{
    const index=new MovingObstacleIndex();index.add({...car,visible:false});
    expect(index.size).toBe(0);expect(index.blocksCircle(0,0,.5)).toBe(false);
    index.add({...car,x:500});expect(index.size).toBe(1);expect(index.blocksCircle(0,0,.5)).toBe(false);
    index.clear();expect(index.size).toBe(0);expect(index.blocksCircle(500,0,.5)).toBe(false);
  });
  it('yields only when travelling toward the player, including the next movement step',()=>{
    expect(shouldYieldToPlayer(car,{x:0,z:-5,radius:.35},2)).toBe(true);
    expect(shouldYieldToPlayer(car,{x:0,z:2,radius:.35},2)).toBe(false);
    expect(shouldYieldToPlayer(car,{x:3,z:-3,radius:.35},2)).toBe(false);
    expect(shouldYieldToPlayer(car,{x:0,z:-8,radius:.35},2)).toBe(false);
    expect(shouldYieldToPlayer({...car,dz:1},{x:0,z:3,radius:.35},2)).toBe(true);
    expect(shouldYieldToPlayer({...car,visible:false},{x:0,z:-3,radius:.35},2)).toBe(false);
  });
});
