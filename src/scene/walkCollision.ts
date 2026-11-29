export interface WalkPoint { x:number; z:number }
export interface WalkingMove extends WalkPoint { blocked:boolean }
export type WalkingBlocked = (x:number,z:number,radius:number)=>boolean;

/** Sweep a circular player in short steps, keeping the safe part of a move and
 * sliding along walls. The query must test the full circle against solid geometry.
 * It must not include traversable gate openings or non-solid area boundaries.
 */
export function moveWalking(start:WalkPoint,delta:WalkPoint,isBlocked:WalkingBlocked,radius=.32):WalkingMove {
  if(![start.x,start.z,delta.x,delta.z].every(Number.isFinite))return {...start,blocked:true};
  const bodyRadius=Number.isFinite(radius)&&radius>0?radius:.32;
  const distance=Math.hypot(delta.x,delta.z);
  if(distance===0)return {...start,blocked:false};
  // Radius expansion makes even very thin walls wider than this sample spacing.
  const count=Math.max(1,Math.ceil(distance/Math.min(.1,bodyRadius*.4)));
  const dx=delta.x/count,dz=delta.z/count;
  let x=start.x,z=start.z,blocked=false;

  // Refine a blocked axis move to contact instead of stopping one whole step away.
  // A boolean collision query cannot determine a safe depenetration direction:
  // an embedded player can take a small clear step out, but is never teleported.
  const advanceAxis=(amount:number,alongX:boolean)=>{
    if(amount===0)return;
    const tx=x+(alongX?amount:0),tz=z+(alongX?0:amount);
    if(!isBlocked(tx,tz,bodyRadius)){x=tx;z=tz;return;}
    if(isBlocked(x,z,bodyRadius))return;
    let clear=0,hit=1;
    for(let i=0;i<14;i++){
      const mid=(clear+hit)/2;
      if(isBlocked(x+(alongX?amount*mid:0),z+(alongX?0:amount*mid),bodyRadius))hit=mid;
      else clear=mid;
    }
    if(alongX)x+=amount*clear;else z+=amount*clear;
  };

  for(let i=0;i<count;i++){
    if(!isBlocked(x+dx,z+dz,bodyRadius)){x+=dx;z+=dz;continue;}
    blocked=true;
    // Retain the unblocked component. Prioritizing the dominant component avoids
    // favouring east/west for predominantly north/south input at corners.
    if(Math.abs(dx)>=Math.abs(dz)){advanceAxis(dx,true);advanceAxis(dz,false);}
    else {advanceAxis(dz,false);advanceAxis(dx,true);}
  }
  return {x,z,blocked};
}
