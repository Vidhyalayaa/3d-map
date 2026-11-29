import {describe,it,expect,vi} from 'vitest';
import {CylinderGeometry,Group,InstancedMesh,Matrix4,MeshBasicMaterial,PerspectiveCamera,Scene,Vector3} from 'three';
import type {MapControls} from 'three/examples/jsm/controls/MapControls.js';
import type {CityData} from '../src/data/types';
import type {RoadPath} from '../src/scene/roads';
import {Explore} from '../src/scene/explore';
import {collectPropColliders} from '../src/scene/propColliders';
import {MovingObstacleIndex} from '../src/scene/movingObstacles';
function setup(){
  vi.stubGlobal('window',new EventTarget());vi.stubGlobal('document',Object.assign(new EventTarget(),{querySelector:()=>null,hidden:false}));
  const e=new Explore(new PerspectiveCamera(),{target:new Vector3(),enabled:true,update:vi.fn()} as unknown as MapControls,new Scene(),Object.assign(new EventTarget(),{setAttribute:vi.fn(),focus:vi.fn()}) as unknown as HTMLCanvasElement);
  const data={bbox:{south:28.96,west:80.17,north:28.968,east:80.178},buildings:[],roads:[]} as unknown as CityData;
  const roads=[{road:{id:'street',cls:'residential',width:8,tunnel:false,bridge:false},pts:[[0,0],[0,-100]],heights:[0,0],dist:[0,100],length:100}] as RoadPath[];
  e.setWorldBoundary(()=>true,()=>true);
  return {e,data,roads,run:()=>{for(let i=0;i<300;i++)e.update(1/60);}};
}
describe('rider collision with actual objects',()=>{
  for(const kind of ['bike','tuktuk'] as const){
    it(`${kind} stops before a rendered tree trunk`,()=>{
      const {e,data,roads,run}=setup();const root=new Group(),tree=new InstancedMesh(new CylinderGeometry(.25,.25,3).translate(0,1.5,0),new MeshBasicMaterial(),1);
      tree.name='trunks';tree.setMatrixAt(0,new Matrix4().makeTranslation(0,0,-12));root.add(tree);
      try{e.setExtraColliders(collectPropColliders(root));e.start(kind,data,roads);e.setRideJoystick(1,0);run();expect(e.position!.z).toBeGreaterThan(-11);expect(e.position!.z).toBeLessThan(-6);}
      finally{e.dispose();tree.geometry.dispose();(tree.material as MeshBasicMaterial).dispose();vi.unstubAllGlobals();}
    });
    it(`${kind} cannot pass through a nearby traffic vehicle`,()=>{
      const {e,data,roads,run}=setup(),traffic=new MovingObstacleIndex();
      traffic.add({x:0,z:-14,dx:0,dz:-1,length:4,width:1.8});
      try{e.setDynamicCollision((x,z,r)=>traffic.blocksCircle(x,z,r));e.start(kind,data,roads);e.setRideJoystick(1,0);run();expect(e.position!.z).toBeGreaterThan(-12);expect(e.position!.z).toBeLessThan(-6);}
      finally{e.dispose();vi.unstubAllGlobals();}
    });
  }
});
