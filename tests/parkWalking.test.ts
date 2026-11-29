import {describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {PerspectiveCamera,Scene,Vector2,Vector3} from 'three';
import type {MapControls} from 'three/examples/jsm/controls/MapControls.js';
import type {CityData} from '../src/data/types';
import {LocalProjection} from '../src/geo/projection';
import {Explore} from '../src/scene/explore';
import {centralParkColliders,centralParkGateBands,gateFrames} from '../src/scene/park';
import {ParkCollisionRegistry} from '../src/scene/parkCollisionRegistry';

const data=JSON.parse(readFileSync(new URL('../public/snapshots/bhimdatta.json',import.meta.url),'utf8')) as CityData;
const proj=new LocalProjection(data.bbox);
const base=centralParkColliders(data,proj),gates=centralParkGateBands(data,proj);
function player(){
  vi.stubGlobal('window',new EventTarget());vi.stubGlobal('document',Object.assign(new EventTarget(),{querySelector:()=>null,hidden:false}));
  const explore=new Explore(new PerspectiveCamera(),{target:new Vector3(),enabled:true,update:vi.fn()} as unknown as MapControls,new Scene(),Object.assign(new EventTarget(),{setAttribute:vi.fn(),focus:vi.fn()}) as unknown as HTMLCanvasElement);
  explore.setWorldBoundary(()=>true,()=>true);
  return explore;
}
function cross(explore:Explore,point:Vector2,normal:Vector2){
  const start=new Vector3(point.x+normal.x*4,1.7,point.y+normal.y*4);
  const heading=Math.atan2(normal.x,normal.y);
  explore.start('walk',data,[],{position:start,yaw:heading});
  explore.hold('KeyW',true);explore.hold('ShiftLeft',true);
  for(let i=0;i<120;i++)explore.update(1/60);
  return {start,end:explore.position!.clone()};
}
describe('real Central Park walking simulation',()=>{
  it('keeps the boundary solid after unrelated streamed sections load and source refreshes',()=>{
    const explore=player();
    try{
      const registry=new ParkCollisionRegistry<string>();registry.register('park',base,gates);registry.register('unrelated',[],[]);
      explore.setExtraColliders(registry.colliders());explore.refreshWorld(data,[]);
      const ring=data.areas.find(a=>a.kind==='park')!.polygon[0].map(p=>new Vector2(...proj.project(p)));
      const middle=ring[0].clone().lerp(ring[1],.5),along=ring[1].clone().sub(ring[0]).normalize(),normal=new Vector2(-along.y,along.x);
      const {start,end}=cross(explore,middle,normal);
      const remaining=new Vector2(end.x-middle.x,end.z-middle.y).dot(normal);
      expect(remaining).toBeGreaterThan(.4);expect(start.distanceTo(end)).toBeLessThan(4);
      explore.refreshWorld(data,[]);for(let i=0;i<120;i++)explore.update(1/60);
      expect(new Vector2(explore.position!.x-middle.x,explore.position!.z-middle.y).dot(normal)).toBeGreaterThan(.4);
    }finally{explore.dispose();vi.unstubAllGlobals();}
  });
  it('blocks the real west gate when closed and permits crossing when opened',()=>{
    const explore=player();
    try{
      const registry=new ParkCollisionRegistry<string>();registry.register('park',base,gates);
      const frame=gateFrames(data,proj)[1],point=new Vector2(...frame.p),normal=new Vector2(-frame.u[1],frame.u[0]);
      explore.setExtraColliders(registry.colliders());const closed=cross(explore,point,normal);
      expect(new Vector2(closed.end.x-point.x,closed.end.z-point.y).dot(normal)).toBeGreaterThan(.3);
      registry.gateState('park','01');explore.setExtraColliders(registry.colliders());const open=cross(explore,point,normal);
      expect(new Vector2(open.end.x-point.x,open.end.z-point.y).dot(normal)).toBeLessThan(-3);
    }finally{explore.dispose();vi.unstubAllGlobals();}
  });
  it('updates gates and eviction only for their own rendered park',()=>{
    const registry=new ParkCollisionRegistry<string>();registry.register('a',base,gates);registry.register('b',base,gates);
    registry.gateState('a','11');expect(registry.colliders()).toHaveLength(base.length*2+gates.length);
    registry.remove('b');expect(registry.colliders()).toHaveLength(base.length);
    registry.clear();expect(registry.colliders()).toHaveLength(0);
  });
});
