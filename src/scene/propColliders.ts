import * as THREE from 'three';

export interface PropCollider {ring:THREE.Vector2[];height:number}

const TREE_NAMES=new Set(['trunks','tree-trunks','park-palms',
// Detail Round 5: double-arm lamp posts take the trunk-bounds path so the
// collider follows the 0.2 m post base, not the 2.7 m arm span.
'lamps-double']);
const BOX_NAMES=new Set(['lamps','pillars','pillarCaps','park-shrubs','park-roses','bench','benches','bollards','posts']);
const scratchMatrix=new THREE.Matrix4();

function rectangle(bounds:THREE.Box3,height:number):PropCollider|null {
  if(!Number.isFinite(bounds.min.x+bounds.max.x+bounds.min.z+bounds.max.z+height)||height<.2)return null;
  const width=bounds.max.x-bounds.min.x,depth=bounds.max.z-bounds.min.z;
  if(width<.005||depth<.005)return null;
  return {ring:[new THREE.Vector2(bounds.min.x,bounds.min.z),new THREE.Vector2(bounds.max.x,bounds.min.z),new THREE.Vector2(bounds.max.x,bounds.max.z),new THREE.Vector2(bounds.min.x,bounds.max.z)],height};
}

/** Palms have wide high fronds. Their collider footprint must follow the trunk
 * near the ground, not the canopy's full bounding box. */
function trunkBounds(geometry:THREE.BufferGeometry):THREE.Box3 {
  geometry.computeBoundingBox();
  const full=geometry.boundingBox!;
  const positions=geometry.getAttribute('position');
  const low=new THREE.Box3(),point=new THREE.Vector3();
  const cutoff=full.min.y+Math.min(1.6,full.max.y-full.min.y);
  for(let i=0;i<positions.count;i++){
    point.fromBufferAttribute(positions,i);
    if(point.y<=cutoff+.001)low.expandByPoint(point);
  }
  // Vertices at the base describe the footprint even when a simple cylinder
  // has no intermediate rings below the cutoff.
  if(low.isEmpty())return full.clone();
  low.min.y=full.min.y;low.max.y=Math.min(cutoff,full.max.y);
  return low;
}

/** Derive solid footprints from the actual static-prop transforms. Call once
 * after a scene/chunk is attached, and retain results until it is evicted.
 * Spatial visibility is deliberately ignored: GPU culling cannot remove physics.
 * Park furniture is explicitly supplied as local `userData.solidProps` rings;
 * the giant merged park mesh is never converted into a filled bounding box.
 */
export function collectPropColliders(root:THREE.Object3D):PropCollider[] {
  root.updateWorldMatrix(true,true);
  const result:PropCollider[]=[];
  root.traverse(object=>{
    const metadata=object.userData.solidProps as PropCollider[]|undefined;
    if(Array.isArray(metadata))for(const collider of metadata){
      if(!Array.isArray(collider.ring)||collider.ring.length<3||!Number.isFinite(collider.height)||collider.height<.2)continue;
      let top=-Infinity;
      const ring=collider.ring.map(p=>{
        const bottom=new THREE.Vector3(p.x,0,p.y).applyMatrix4(object.matrixWorld);
        top=Math.max(top,new THREE.Vector3(p.x,collider.height,p.y).applyMatrix4(object.matrixWorld).y);
        return new THREE.Vector2(bottom.x,bottom.z);
      });
      result.push({ring,height:top});
    }
    const mesh=object as THREE.Mesh;
    if(!mesh.isMesh||!mesh.geometry)return;
    const name=String(object.userData.spatialSource??object.name);
    const tree=TREE_NAMES.has(name),solid=BOX_NAMES.has(name)||object.userData.solidProp===true;
    if(!tree&&!solid)return;
    mesh.geometry.computeBoundingBox();
    const full=mesh.geometry.boundingBox;if(!full||full.isEmpty())return;
    const local=tree?trunkBounds(mesh.geometry):full;
    const append=(matrix:THREE.Matrix4)=>{
      const fullWorld=full.clone().applyMatrix4(matrix);
      // Decorative elevated fixtures and underground slab pieces are not ground obstacles.
      if(fullWorld.min.y>1.7||fullWorld.max.y<.2)return;
      const collider=rectangle(local.clone().applyMatrix4(matrix),fullWorld.max.y);
      if(collider)result.push(collider);
    };
    const instanced=mesh as THREE.InstancedMesh;
    if(instanced.isInstancedMesh){
      const instanceMatrix=new THREE.Matrix4();
      for(let i=0;i<instanced.count;i++){
        instanced.getMatrixAt(i,instanceMatrix);
        scratchMatrix.multiplyMatrices(object.matrixWorld,instanceMatrix);
        append(scratchMatrix);
      }
    }else append(object.matrixWorld);
  });
  return result;
}
