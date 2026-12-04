// Map Completion Round (2026-12-02): the hand-built park.ts "Central Park"
// was retired by user decision — its manual snapshot features (pool, star
// plaza, monument/memorial/gate blocks, traced paths, "Central Park" POI)
// were invented (MAH-006 verification: no Central Park exists; the real
// triangular Campus Rd park is built from data by mahendraParks.ts).
// These tests pin the replacement behaviour:
//   - park.ts renders nothing and registers no colliders for the snapshot;
//   - MAH-006 derives the triangular park from the mapped polygon and
//     builds it (detail-triangular-park) in snapshot mode too;
//   - the park boundary is walkable (streamed-mode parity: the MAH-006
//     fence is visual only, entrances UNVERIFIED so no gates are modelled);
//   - the collision registry mechanics still work (synthetic colliders).
import {describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {PerspectiveCamera,Scene,Vector2,Vector3} from 'three';
import type {MapControls} from 'three/examples/jsm/controls/MapControls.js';
import type {CityData} from '../src/data/types';
import {LocalProjection} from '../src/geo/projection';
import {Explore} from '../src/scene/explore';
import {buildCentralPark,centralParkColliders,centralParkGateBands,centralParkRing,type ParkCollider} from '../src/scene/park';
import {ParkCollisionRegistry} from '../src/scene/parkCollisionRegistry';
import {mahendraParkAnchors,mahendraParksZone} from '../src/scene/mahendraParks';
import {buildCity} from '../src/scene/buildCity';

const data=JSON.parse(readFileSync(new URL('../public/snapshots/bhimdatta.json',import.meta.url),'utf8')) as CityData;
const proj=new LocalProjection(data.bbox);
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
describe('triangular park walking (Map Completion Round)',()=>{
  it('park.ts is retired for the snapshot: no group, no ring, no colliders, no gate bands',()=>{
    expect(buildCentralPark(data,proj)).toBeNull();
    expect(centralParkRing(data,proj)).toBeNull();
    expect(centralParkColliders(data,proj)).toEqual([]);
    expect(centralParkGateBands(data,proj)).toEqual([]);
  });
  it('MAH-006 derives and builds the real triangular park from data in the snapshot',()=>{
    const anchors=mahendraParkAnchors(data,proj);
    expect(anchors.manualPark).toBe(false);
    expect(anchors.triangularRing).not.toBeNull();
    const zone=mahendraParksZone(data,proj,anchors);
    expect(zone!.triangularLayout).toBe(true);
    const {group}=buildCity(data);
    const tri=group.getObjectByName('detail-triangular-park');
    expect(tri).toBeTruthy();
    const pos=(tri as unknown as {geometry:{getAttribute:(n:string)=>{count:number}}}).geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(0);
    // None of the retired park.ts inventions render.
    expect(group.getObjectByName('central-park')).toBeUndefined();
    expect(group.getObjectByName('park-pool-water')).toBeUndefined();
    expect(group.getObjectByName('park-static')).toBeUndefined();
  });
  it('the park boundary is walkable (MAH-006 fence is visual only, streamed parity)',()=>{
    const explore=player();
    try{
      const ring=data.areas.find(a=>a.kind==='park')!.polygon[0].map(p=>new Vector2(...proj.project(p)));
      const middle=ring[0].clone().lerp(ring[1],.5),along=ring[1].clone().sub(ring[0]).normalize(),normal=new Vector2(-along.y,along.x);
      // Walk from outside toward the boundary midpoint: with no park
      // colliders the player crosses the line into the park.
      const {end}=cross(explore,middle,normal);
      const remaining=new Vector2(end.x-middle.x,end.z-middle.y).dot(normal);
      expect(remaining).toBeLessThan(0);
    }finally{explore.dispose();vi.unstubAllGlobals();}
  });
  it('updates gates and eviction only for their own rendered park (registry mechanics)',()=>{
    const sq=(x:number,z:number):ParkCollider=>({ring:[new Vector2(x,z),new Vector2(x+1,z),new Vector2(x+1,z+1),new Vector2(x,z+1)],height:1.7});
    const base=[sq(0,0),sq(5,0)],gates=[sq(2,0)];
    const registry=new ParkCollisionRegistry<string>();registry.register('a',base,gates);registry.register('b',base,gates);
    registry.gateState('a','11');expect(registry.colliders()).toHaveLength(base.length*2+gates.length);
    registry.remove('b');expect(registry.colliders()).toHaveLength(base.length);
    registry.clear();expect(registry.colliders()).toHaveLength(0);
  });
});
