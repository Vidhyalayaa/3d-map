import {describe,it,expect} from 'vitest';
import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {collectPropColliders} from '../src/scene/propColliders';

const material=()=>new THREE.MeshBasicMaterial();
const extents=(ring:THREE.Vector2[])=>({minX:Math.min(...ring.map(p=>p.x)),maxX:Math.max(...ring.map(p=>p.x)),minZ:Math.min(...ring.map(p=>p.y)),maxZ:Math.max(...ring.map(p=>p.y))});

describe('static prop collision footprints',()=>{
  it('uses individual tree instance transforms and retains collision while rendering is culled',()=>{
    const root=new THREE.Group();root.position.set(100,0,20);root.scale.set(2,1,1);
    const trunks=new THREE.InstancedMesh(new THREE.BoxGeometry(.4,3,.4).translate(0,1.5,0),material(),2);trunks.name='trunks';trunks.visible=false;
    trunks.setMatrixAt(0,new THREE.Matrix4().makeTranslation(5,0,4));
    trunks.setMatrixAt(1,new THREE.Matrix4().makeTranslation(-3,0,-2));root.add(trunks);
    const collisions=collectPropColliders(root);
    expect(collisions).toHaveLength(2);expect(collisions[0].height).toBe(3);
    const b=extents(collisions[0].ring);expect(b.minX).toBeCloseTo(109.6);expect(b.maxX).toBeCloseTo(110.4);expect(b.minZ).toBeCloseTo(23.8);expect(b.maxZ).toBeCloseTo(24.2);
    expect(extents(collisions[1].ring).maxX).toBeLessThan(95);
  });
  it('blocks the palm trunk without filling its overhead crown footprint',()=>{
    const root=new THREE.Group();
    const geo=mergeGeometries([new THREE.CylinderGeometry(.2,.25,6,8).translate(0,3,0),new THREE.BoxGeometry(8,2,8).translate(0,7,0)]);
    const palm=new THREE.InstancedMesh(geo,material(),1);palm.name='park-palms';palm.setMatrixAt(0,new THREE.Matrix4().makeTranslation(10,0,12));root.add(palm);
    const [collider]=collectPropColliders(root),b=extents(collider.ring);
    expect(b.maxX-b.minX).toBeLessThan(.6);expect(b.maxZ-b.minZ).toBeLessThan(.6);expect(collider.height).toBe(8);
  });
  it('ignores crowns, flat ground, merged park geometry and light glow volumes',()=>{
    const root=new THREE.Group();for(const name of ['crowns','ground','park-static','lampBulbs','lampPools','greens']){const mesh=new THREE.Mesh(new THREE.BoxGeometry(20,3,20),material());mesh.name=name;root.add(mesh);}
    expect(collectPropColliders(root)).toHaveLength(0);
  });
  it('transforms explicit local furniture footprints and lamp posts with their owner',()=>{
    const root=new THREE.Group();root.position.set(20,0,30);root.rotation.y=Math.PI/2;
    root.userData.solidProps=[{ring:[new THREE.Vector2(-1,-.3),new THREE.Vector2(1,-.3),new THREE.Vector2(1,.3),new THREE.Vector2(-1,.3)],height:1}];
    const lamp=new THREE.Mesh(new THREE.CylinderGeometry(.08,.1,6,8).translate(0,3,0),material());lamp.name='lamps';lamp.position.x=4;root.add(lamp);
    const collisions=collectPropColliders(root);expect(collisions).toHaveLength(2);
    const b=extents(collisions[0].ring);expect(b.minX).toBeCloseTo(19.7);expect(b.maxX).toBeCloseTo(20.3);expect(b.minZ).toBeCloseTo(29);expect(b.maxZ).toBeCloseTo(31);
    expect(collisions[1].height).toBe(6);expect(extents(collisions[1].ring).minZ).toBeCloseTo(25.9);
  });
  it('extracts tight oriented footprints for rotated walls/cars and base-only footprints for power poles',()=>{
    const root=new THREE.Group();
    const wall=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1).translate(0,.5,0),material(),1);wall.name='detail-walls';
    const q=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/4);
    wall.setMatrixAt(0,new THREE.Matrix4().compose(new THREE.Vector3(0,0,0),q,new THREE.Vector3(10,1.2,.2)));
    root.add(wall);
    const poleGeo=mergeGeometries([new THREE.CylinderGeometry(.1,.12,6,6).translate(0,3,0),new THREE.BoxGeometry(1.6,.1,.1).translate(0,6.1,0)])!;
    const pole=new THREE.InstancedMesh(poleGeo,material(),1);pole.name='detail-power-poles';
    pole.setMatrixAt(0,new THREE.Matrix4().makeTranslation(5,0,5));
    root.add(pole);
    const collisions=collectPropColliders(root);
    expect(collisions).toHaveLength(2);
    const [wallCol,poleCol]=collisions;
    const edgeA=wallCol.ring[0].distanceTo(wallCol.ring[1]);
    const edgeB=wallCol.ring[1].distanceTo(wallCol.ring[2]);
    expect(Math.max(edgeA,edgeB)).toBeCloseTo(10,3);
    expect(Math.min(edgeA,edgeB)).toBeCloseTo(.2,3);
    const pb=extents(poleCol.ring);
    expect(pb.maxX-pb.minX).toBeLessThan(.3);
    expect(poleCol.height).toBeCloseTo(6.15);
  });
});
