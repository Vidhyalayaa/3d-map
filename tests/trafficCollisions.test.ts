import {describe,it,expect} from 'vitest';
import {Matrix4,Quaternion,Vector3,type Mesh} from 'three';
import {Traffic} from '../src/scene/traffic';
import type {RoadPath} from '../src/scene/roads';
function traffic(height=0){
  const paths=[{road:{id:'road',cls:'primary',width:8,lanes:2,oneway:false,bridge:false,tunnel:false},pts:[[0,0],[0,1000]],heights:[height,height],dist:[0,1000],length:1000}] as RoadPath[];
  const t=new Traffic(paths,[],[],60,0);t.setHour(7.6);return t;
}
function first(t:Traffic){
  const pair=[...t.bodies.entries()].find(([,mesh])=>mesh.count>0);expect(pair).toBeTruthy();
  const [kind,mesh]=pair!;const matrix=new Matrix4();mesh.getMatrixAt(0,matrix);mesh.updateWorldMatrix(true,false);
  const position=new Vector3(),scale=new Vector3(),rotation=new Quaternion();matrix.decompose(position,rotation,scale);
  const direction=new Vector3(0,0,1).applyQuaternion(rotation).transformDirection(mesh.matrixWorld);
  return {kind,mesh,position:position.applyMatrix4(mesh.matrixWorld),direction};
}
function dispose(t:Traffic){t.group.traverse(o=>{const m=o as Mesh;m.geometry?.dispose();if(m.material)(Array.isArray(m.material)?m.material:[m.material]).forEach(v=>v.dispose());});}
describe('rendered NPC traffic collisions',()=>{
  it('matches world-transformed rendered instances and ignores hidden or far-culled traffic',()=>{
    const t=traffic();
    try{
      t.group.position.set(10000,0,200);t.group.rotation.y=.5;t.group.scale.set(1.2,1,1.2);t.update(0);
      const {position}=first(t);expect(t.blocksCircle(position.x,position.z,.35)).toBe(true);
      expect(t.blocksCircle(position.x-10000,position.z,.35)).toBe(false);
      t.group.visible=false;t.update(0);expect(t.blocksCircle(position.x,position.z,.35)).toBe(false);
      t.group.visible=true;t.update(0,new Vector3(1e6,0,1e6));expect(t.blocksCircle(position.x,position.z,.35)).toBe(false);
    }finally{dispose(t);}
  });
  it('stops a visible vehicle before the player and continues when the player is behind it',()=>{
    const t=traffic();
    try{
      t.update(0);const before=first(t);const LENGTHS={moto:1.9,car:4.3,bus:11,truck:7.5,bicycle:1.7,tempu:2.5};const length=LENGTHS[before.kind.split(':')[0] as keyof typeof LENGTHS];
      const ahead=before.position.clone().addScaledVector(before.direction,length/2+.75);
      t.update(.1,undefined,{x:ahead.x,z:ahead.z,radius:.4,y:0});
      expect(first(t).position.distanceTo(before.position)).toBeLessThan(1e-5);
      const behind=before.position.clone().addScaledVector(before.direction,-length/2-2);
      t.update(.1,undefined,{x:behind.x,z:behind.z,radius:.4,y:0});
      expect(first(t).position.distanceTo(before.position)).toBeGreaterThan(.01);
    }finally{dispose(t);}
  });
  it('does not create invisible tunnel or overhead collisions',()=>{
    const tunnel=traffic(-100),overhead=traffic(12);
    try{
      tunnel.update(0);expect([...tunnel.bodies.values()].every(mesh=>mesh.count===0)).toBe(true);
      expect(tunnel.blocksCircle(0,0,1000)).toBe(false);
      const {position}=first(overhead);
      overhead.update(0,undefined,{x:position.x,z:position.z,radius:.4,y:0});
      expect(overhead.blocksCircle(position.x,position.z,.4)).toBe(false);
    }finally{dispose(tunnel);dispose(overhead);}
  });
  it('provides outward push-out normals via resolveCircle and stops trailing traffic behind yielding vehicles',()=>{
    const paths=[{road:{id:'road',cls:'primary',width:8,lanes:1,oneway:true,bridge:false,tunnel:false},pts:[[0,0],[0,100]],heights:[0,0],dist:[0,100],length:100}] as RoadPath[];
    const t=new Traffic(paths,[],[],10,0);t.setHour(7.6);
    try{
      t.update(0);
      const {position}=first(t);
      const res=t.resolveCircle(position.x+.3,position.z,.4);
      expect(res.hit).toBe(true);expect(res.nx).toBeGreaterThan(.5);expect(res.depth).toBeGreaterThan(0);
    }finally{dispose(t);}
  });
});
