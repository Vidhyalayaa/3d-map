import { Vector3 } from 'three';
import type { RoadPath } from './roads';

export interface WalkSpawn { position: Vector3; yaw: number }

/** Pick a clear, central point on a rendered ground-level street, never an unclipped raw road. */
export function findWalkSpawn(paths: RoadPath[], halfX: number, halfZ: number, blocked: (x:number,z:number)=>boolean, preferred={x:0,z:0}, within?: (x:number,z:number)=>boolean, canFace?: (x:number,z:number,yaw:number)=>boolean): WalkSpawn | null {
  const margin = Math.min(12, halfX * .1, halfZ * .1);
  let best: WalkSpawn | null = null, score = Infinity;
  const inside = (x:number,z:number) => within?within(x,z):Math.abs(x)<halfX-margin && Math.abs(z)<halfZ-margin;
  for (const path of paths) {
    if (path.road.tunnel || path.road.bridge) continue;
    for (let i=1;i<path.pts.length;i++) {
      const a=path.pts[i-1], b=path.pts[i];
      const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
      if (length<2) continue;
      // Projection of the model centre onto the segment, plus evenly spaced alternatives.
      const t=Math.max(.05,Math.min(.95,((preferred.x-a[0])*dx+(preferred.z-a[1])*dz)/(length*length)));
      for (const f of [t,.25,.5,.75]) {
        const x=a[0]+dx*f,z=a[1]+dz*f;
        if (!inside(x,z) || blocked(x,z)) continue;
        let sign=1;
        // Face into the model, keeping a short look-ahead clear of the edge.
        if (!inside(x+dx/length*10,z+dz/length*10)) sign=-1;
        const y=(path.heights[i-1]??0)*(1-f)+(path.heights[i]??0)*f;
        if (Math.abs(y)>.8) continue;
        const yaw=Math.atan2(-dx*sign,-dz*sign);
        if(canFace&&!canFace(x,z,yaw))continue;
        const candidate=(x-preferred.x)**2+(z-preferred.z)**2;
        if(candidate<score){score=candidate;best={position:new Vector3(x,y+1.7,z),yaw};}
      }
    }
  }
  return best;
}
