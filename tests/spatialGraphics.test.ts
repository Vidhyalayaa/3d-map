import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { prepareSpatialGraphics } from '../src/scene/spatialGraphics';

function merged() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0, 500,0,0,501,0,0,500,1,0],3));
  g.setAttribute('aBid',new THREE.Uint16BufferAttribute([3,3,3,7,7,7],1));
  g.setAttribute('color',new THREE.Uint8BufferAttribute([255,0,0,255,0,0,255,0,0,0,255,0,0,255,0,0,255,0],3,true));
  g.addGroup(0,3,0);g.addGroup(3,3,1);
  const m=new THREE.Mesh(g,[new THREE.MeshBasicMaterial(),new THREE.MeshBasicMaterial()]);m.name='buildings';return m;
}

describe('spatial graphics',()=>{
  it('extends flight sight distance without widening decorative detail range',async()=>{
    const root=new THREE.Group();root.add(merged());const manager=await prepareSpatialGraphics(root);
    const camera=new THREE.PerspectiveCamera();camera.position.set(0,10,0);
    expect(manager.update(camera,true).visible).toBe(1);
    expect(manager.update(camera,true,800).visible).toBe(2);
    const detailRoot=new THREE.Group(),detail=merged();detail.name='balcony';detailRoot.add(detail);
    const details=await prepareSpatialGraphics(detailRoot);
    expect(details.update(camera,true,800).visible).toBe(1);
  });
  it('partitions merged triangles while retaining raw ID/color attributes and material groups',async()=>{
    const root=new THREE.Group(), mesh=merged();root.add(mesh);
    const manager=await prepareSpatialGraphics(root);
    expect(manager.meshes).toHaveLength(2);
    expect(manager.meshes.map(m=>Array.from(m.geometry.getAttribute('aBid').array))).toEqual([[3,3,3],[7,7,7]]);
    expect(manager.meshes.map(m=>m.geometry.groups[0].materialIndex)).toEqual([0,1]);
    expect(manager.meshes[0].geometry.getAttribute('color').normalized).toBe(true);
    expect(manager.meshes[0].geometry.getAttribute('color').array[0]).toBe(255);
    expect(manager.meshes.every(m=>m.material===mesh.material)).toBe(true);
  });
  it('keeps baked transforms and tests visibility against world bounds',async()=>{
    const root=new THREE.Group(),mesh=merged();mesh.matrixAutoUpdate=false;mesh.matrix.makeTranslation(200,0,100);root.add(mesh);
    const manager=await prepareSpatialGraphics(root),camera=new THREE.PerspectiveCamera();
    camera.position.set(200,10,100);
    expect(manager.update(camera,true)).toEqual({visible:1,total:2});
    expect(manager.meshes[0].matrix.elements[12]).toBe(200);
    camera.position.set(700,10,100);expect(manager.update(camera,true).visible).toBe(1);
    expect(manager.update(camera,false).visible).toBe(2);
  });
  it('partitions instances with colors and per-instance shader IDs intact',async()=>{
    const root=new THREE.Group(),g=new THREE.BoxGeometry(1,1,1);
    g.setAttribute('aBid',new THREE.InstancedBufferAttribute(new Float32Array([11,12]),1));
    const mesh=new THREE.InstancedMesh(g,new THREE.MeshBasicMaterial(),2);mesh.name='buildings-prototype';
    mesh.setMatrixAt(0,new THREE.Matrix4().makeTranslation(10,0,0));mesh.setMatrixAt(1,new THREE.Matrix4().makeTranslation(510,0,0));
    mesh.setColorAt(0,new THREE.Color('red'));mesh.setColorAt(1,new THREE.Color('blue'));root.add(mesh);
    const manager=await prepareSpatialGraphics(root),matrix=new THREE.Matrix4(),color=new THREE.Color();
    expect(manager.meshes).toHaveLength(2);
    expect(manager.meshes.map(m=>(m as THREE.InstancedMesh).count)).toEqual([1,1]);
    (manager.meshes[1] as THREE.InstancedMesh).getMatrixAt(0,matrix);expect(matrix.elements[12]).toBe(510);
    (manager.meshes[1] as THREE.InstancedMesh).getColorAt(0,color);expect(color.b).toBe(1);
    expect(manager.meshes[1].geometry.getAttribute('aBid').array[0]).toBe(12);
    expect(manager.meshes[0].geometry).not.toBe(manager.meshes[1].geometry);
  });
  it('evicts invisible GPU geometry after a grace period and can show it again',async()=>{
    const root=new THREE.Group();root.add(merged());const manager=await prepareSpatialGraphics(root),camera=new THREE.PerspectiveCamera();
    const dispose=vi.spyOn(manager.meshes[0].geometry,'dispose');let now=0;const clock=vi.spyOn(performance,'now').mockImplementation(()=>now);
    try {
      camera.position.set(0,0,0);manager.update(camera,true);
      camera.position.set(1000,0,0);now=100;manager.update(camera,true);expect(dispose).not.toHaveBeenCalled();
      now=6000;manager.update(camera,true);expect(dispose).toHaveBeenCalledOnce();
      camera.position.set(0,0,0);expect(manager.update(camera,true).visible).toBe(1);expect(manager.meshes[0].geometry.getAttribute('position').count).toBe(3);
    }finally{clock.mockRestore();}
  });
  it('limits decorative details more tightly and respects explicit visibility changes',async()=>{
    const root=new THREE.Group();const m=merged();m.name='balcony';root.add(m);const manager=await prepareSpatialGraphics(root),camera=new THREE.PerspectiveCamera();
    camera.position.set(150,0,0);expect(manager.update(camera,true).visible).toBe(0);
    manager.update(camera,false);manager.meshes[0].visible=false;expect(manager.update(camera,false).visible).toBe(1);
    manager.dispose();expect(manager.update(camera,false)).toEqual({visible:0,total:0});
  });
});

it('keeps dynamic lamp mesh identity and visibility outside spatial management',async()=>{
  const root=new THREE.Group(),lamp=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),2);
  lamp.name='lampBulbs';lamp.setMatrixAt(0,new THREE.Matrix4());lamp.setMatrixAt(1,new THREE.Matrix4().makeTranslation(1000,0,0));root.add(lamp);
  const manager=await prepareSpatialGraphics(root);expect(root.getObjectByName('lampBulbs')).toBe(lamp);expect(lamp.visible).toBe(true);
  lamp.visible=false;manager.update(new THREE.PerspectiveCamera(),false);expect(lamp.visible).toBe(false);
  expect(manager.meshes).toContain(lamp);
});
