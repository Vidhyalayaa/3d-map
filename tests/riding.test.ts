import {describe,it,expect,vi} from 'vitest';
import {PerspectiveCamera,Scene,Vector2,Vector3} from 'three';
import type {MapControls} from 'three/examples/jsm/controls/MapControls.js';
import type {CityData} from '../src/data/types';
import type {RoadPath} from '../src/scene/roads';
import {Explore} from '../src/scene/explore';
function setup(){
  vi.stubGlobal('window',new EventTarget());vi.stubGlobal('document',Object.assign(new EventTarget(),{querySelector:()=>null,hidden:false}));
  const scene=new Scene(),e=new Explore(new PerspectiveCamera(),{target:new Vector3(),enabled:true,update:vi.fn()} as unknown as MapControls,scene,Object.assign(new EventTarget(),{setAttribute:vi.fn(),focus:vi.fn()}) as unknown as HTMLCanvasElement);
  const data={bbox:{south:28.96,west:80.17,north:28.968,east:80.178},buildings:[],roads:[]} as unknown as CityData;
  const roads=[{road:{id:'street',cls:'residential',width:8,tunnel:false,bridge:false},pts:[[0,0],[0,-200]],heights:[0,0],dist:[0,200],length:200}] as RoadPath[];
  e.setWorldBoundary(()=>true,()=>true);
  return {e,scene,data,roads,run:(s:number)=>{for(let i=0;i<Math.round(s*60);i++)e.update(1/60);}};
}
describe('rideable road vehicles',()=>{
  for(const kind of ['tuktuk','bike'] as const){
    it(`${kind} spawns on a street, drives with circular input and exits on foot nearby`,()=>{
      const {e,scene,data,roads,run}=setup();
      try{
        e.start(kind,data,roads);expect(e.mode).toBe(kind);expect(scene.getObjectByName(`player-${kind}`)).toBeTruthy();
        const start=e.position!.clone();e.setRideJoystick(1,0);run(2);
        expect(e.position!.z).toBeLessThan(start.z-3);expect(e.position!.y).toBeCloseTo(.03);
        expect(e.navigation!.course).toBeCloseTo(0);const arrived=e.position!.clone();
        e.exit();expect(e.mode).toBe('walk');expect(scene.getObjectByName(`player-${kind}`)).toBeUndefined();
        expect(Math.hypot(e.position!.x-arrived.x,e.position!.z-arrived.z)).toBeLessThan(4);
        const foot=e.position!.clone();run(.5);expect(e.position!.distanceTo(foot)).toBeCloseTo(0);
      }finally{e.dispose();vi.unstubAllGlobals();}
    });
    it(`${kind} respects thin park barriers with its full vehicle footprint`,()=>{
      const {e,data,roads,run}=setup();
      try{
        e.setExtraColliders([{height:1.7,ring:[new Vector2(-10,-15.05),new Vector2(10,-15.05),new Vector2(10,-14.95),new Vector2(-10,-14.95)]}]);
        e.start(kind,data,roads);e.hold('KeyW',true);run(5);
        expect(e.position!.z).toBeGreaterThan(kind==='bike'?-14.1:-13.6);
        expect(e.position!.z).toBeLessThan(-11);
      }finally{e.dispose();vi.unstubAllGlobals();}
    });
  }
  it('does not invent a road spawn when no street is loaded',()=>{
    const {e,data}=setup();try{e.start('tuktuk',data,[]);expect(e.mode).toBe('map');expect(e.status).toContain('No clear road');}finally{e.dispose();vi.unstubAllGlobals();}
  });
});
