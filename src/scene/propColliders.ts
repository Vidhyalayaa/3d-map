import * as THREE from 'three';

export interface PropCollider {ring:THREE.Vector2[];height:number}

const BASE_NAMES = new Set([
  'trunks', 'tree-trunks', 'park-palms', 'lamps',
  'detail-power-poles', 'detail-direction-signs', 'detail-billboards',
  'detail-bus-stops', 'detail-bus-shelters', 'detail-market-sheds', 'detail-fuel-stations',
  'detail-landmark-flagpoles', 'detail-prayer-poles',
  'detail-park-lamps', 'detail-park-signposts', 'detail-park-bunting-poles',
]);
const BOX_NAMES = new Set([
  'pillars', 'pillarCaps', 'park-shrubs', 'park-roses', 'bench', 'benches', 'bollards', 'posts',
  'detail-parked-cars', 'detail-parked-buses', 'detail-parked-bikes', 'detail-park-bikes',
  'detail-benches', 'detail-park-benches', 'detail-vendor-carts', 'detail-cafe-seating',
  'detail-milestones', 'detail-ev-chargers', 'detail-dustbins', 'detail-park-dustbins',
  'detail-walls', 'detail-gates', 'detail-bushes', 'detail-rocks', 'detail-chautari',
  'detail-hand-pumps', 'detail-landmark-pillars', 'detail-park-bikestands',
]);
const scratchMatrix=new THREE.Matrix4();
const cornerScratch=new THREE.Vector3();

function orientedRectangle(bounds:THREE.Box3,matrix:THREE.Matrix4,height:number):PropCollider|null {
  if(!Number.isFinite(bounds.min.x+bounds.max.x+bounds.min.z+bounds.max.z+height)||height<.2)return null;
  const y=bounds.min.y;
  const ring=[[bounds.min.x,bounds.min.z],[bounds.max.x,bounds.min.z],[bounds.max.x,bounds.max.z],[bounds.min.x,bounds.max.z]].map(([lx,lz])=>{
    cornerScratch.set(lx,y,lz).applyMatrix4(matrix);
    return new THREE.Vector2(cornerScratch.x,cornerScratch.z);
  });
  if(Math.hypot(ring[1].x-ring[0].x,ring[1].y-ring[0].y)<.005||Math.hypot(ring[3].x-ring[0].x,ring[3].y-ring[0].y)<.005)return null;
  return {ring,height};
}

/** Palms have wide high fronds. Their collider footprint must follow the trunk
 * near the ground, not the canopy's full bounding box. */
function trunkBounds(geometry:THREE.BufferGeometry):THREE.Box3 {
  if(!geometry.boundingBox)geometry.computeBoundingBox();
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
    const baseOnly=BASE_NAMES.has(name),solid=BOX_NAMES.has(name)||object.userData.solidProp===true;
    if(!baseOnly&&!solid)return;
    if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
    const full=mesh.geometry.boundingBox;if(!full||full.isEmpty())return;
    const local=baseOnly?trunkBounds(mesh.geometry):full;
    const append=(matrix:THREE.Matrix4)=>{
      // Only the world-space vertical extent is needed for the ground filter
      // and obstacle height. Avoid transforming all eight Box3 corners for
      // every instance in these large city prop batches.
      const e=matrix.elements;
      const cx=(full.min.x+full.max.x)*.5,cy=(full.min.y+full.max.y)*.5,cz=(full.min.z+full.max.z)*.5;
      const hx=(full.max.x-full.min.x)*.5,hy=(full.max.y-full.min.y)*.5,hz=(full.max.z-full.min.z)*.5;
      const centerY=e[1]*cx+e[5]*cy+e[9]*cz+e[13];
      const radiusY=Math.abs(e[1])*hx+Math.abs(e[5])*hy+Math.abs(e[9])*hz;
      const minY=centerY-radiusY,maxY=centerY+radiusY;
      // Decorative elevated fixtures and underground slab pieces are not ground obstacles.
      if(minY>1.7||maxY<.2)return;
      const collider=orientedRectangle(local,matrix,maxY);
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
