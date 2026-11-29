import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { findWalkSpawn } from '../src/scene/walkSpawn';
import { buildRoads } from '../src/scene/roads';
import type { RoadPath } from '../src/scene/roads';
import { clipCityToBBox } from '../src/data/clip';
import { bboxSizeMeters, LocalProjection } from '../src/geo/projection';
import type { CityData } from '../src/data/types';
import { FlightMotion } from '../src/scene/playerMotion';

const path = (pts: [number,number][], extra={}) => ({road:{bridge:false,tunnel:false,...extra},pts,heights:pts.map(()=>0)}) as RoadPath;

describe('walking spawn',()=>{
  it('rejects outside roads and elevated/tunnel spawns, preferring a central street',()=>{
    const spawn=findWalkSpawn([path([[400,0],[500,0]]),path([[0,-10],[0,10]],{bridge:true}),path([[-30,8],[30,8]])],100,100,()=>false);
    expect(spawn).not.toBeNull();expect(spawn!.position.x).toBeCloseTo(0);expect(spawn!.position.z).toBe(8);expect(spawn!.position.y).toBe(1.7);
    expect(Math.abs(spawn!.yaw)).toBeCloseTo(Math.PI/2);
  });
  it('chooses streets near a travelled destination beyond the initial area',()=>{
    const roads=[path([[-20,0],[20,0]]),path([[9800,100],[10200,100]])];
    const spawn=findWalkSpawn(roads,400,400,()=>false,{x:10000,z:100},()=>true);
    expect(spawn!.position.x).toBeCloseTo(10000);expect(spawn!.position.z).toBe(100);
  });
  it('does not spawn in a building',()=>{
    expect(findWalkSpawn([path([[-20,0],[20,0]])],100,100,()=>true)).toBeNull();
  });
  it('spawns within the rendered Bhimdatta snapshot instead of the first raw road outside it',()=>{
    const data=JSON.parse(readFileSync(new URL('../public/snapshots/bhimdatta.json',import.meta.url),'utf8')) as CityData;
    const proj=new LocalProjection(data.bbox),size=bboxSizeMeters(data.bbox);
    const built=buildRoads(clipCityToBBox(data).roads,[],proj);
    const spawn=findWalkSpawn(built.paths,size.width/2,size.depth/2,()=>false);
    expect(spawn).not.toBeNull();
    expect(Math.abs(spawn!.position.x)).toBeLessThan(size.width/2-10);
    expect(Math.abs(spawn!.position.z)).toBeLessThan(size.depth/2-10);
    expect(spawn!.position.y).toBeGreaterThan(1.5);
    expect(spawn!.position.y).toBeLessThan(2.5);
    expect(Math.hypot(spawn!.position.x,spawn!.position.z)).toBeLessThan(150);
  });
});

describe('jet frame-rate independence',()=>{
  it('responds equally to half a second of throttle and pitch at 30, 60 and 120 fps',()=>{
    const result=[30,60,120].map(fps=>{
      const m=new FlightMotion('jet');
      for(let i=0;i<fps/2;i++)m.update(1/fps,{throttle:1,pitch:1,turn:0,lift:0,boost:false});
      return m;
    });
    for(const m of result){
      expect(m.speed).toBeCloseTo(result[0].speed,5);
      expect(m.pitch).toBeCloseTo(result[0].pitch,5);
      expect(m.position.distanceTo(result[0].position)).toBeLessThan(.001);
    }
    expect(result[0].pitch).toBeGreaterThan(0);
  });
});
