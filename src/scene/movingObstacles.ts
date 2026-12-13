export interface MovingCapsule {
  x:number; z:number;
  /** World-space direction of travel. */
  dx:number; dz:number;
  length:number; width:number;
  visible?:boolean;
}
export interface TrafficPlayer { x:number; z:number; radius:number; y?:number; /** OVERHAUL PHASE 5: player ground speed (m/s) for pedestrian reactions. */ speed?:number }
const CELL=10;
function valid(c:MovingCapsule){
  return Number.isFinite(c.x)&&Number.isFinite(c.z)&&Number.isFinite(c.dx)&&Number.isFinite(c.dz)
    &&Number.isFinite(c.length)&&Number.isFinite(c.width)&&c.length>0&&c.width>0&&c.visible!==false;
}
interface Capsule{ax:number;az:number;bx:number;bz:number;radius:number;stamp:number}
function fillCapsule(out:Capsule,x:number,z:number,dx:number,dz:number,length:number,width:number){
  const magnitude=Math.hypot(dx,dz)||1,ux=dx/magnitude,uz=dz/magnitude;
  const radius=width/2,half=Math.max(0,length/2-radius);
  out.ax=x-ux*half;out.az=z-uz*half;out.bx=x+ux*half;out.bz=z+uz*half;out.radius=radius;
}

/** Cached visible traffic footprints, binned at 10m so player collision checks
 * query only neighbouring vehicles rather than scanning the whole simulation.
 * Capsule objects and cell buckets are pooled across frames: Traffic rebuilds
 * the index every frame, so clear() returns everything to the pool instead of
 * dropping it for the GC. */
export class MovingObstacleIndex {
  private cells=new Map<string,Capsule[]>();
  private pool:Capsule[]=[];
  private used:Capsule[]=[];
  private count=0;
  private queryStamp=0;
  get size(){return this.count;}
  clear(){
    for(const bucket of this.cells.values())bucket.length=0;
    for(const c of this.used)this.pool.push(c);
    this.used.length=0;
    this.count=0;
  }
  add(c:MovingCapsule){
    if(!valid(c))return;
    this.addCapsule(c.x,c.z,c.dx,c.dz,c.length,c.width);
  }
  /** Allocation-free add for the per-frame traffic loop. */
  addCapsule(x:number,z:number,dx:number,dz:number,length:number,width:number){
    if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(dx)||!Number.isFinite(dz)||!Number.isFinite(length)||!Number.isFinite(width)||length<=0||width<=0)return;
    const shape=this.pool.pop()??{ax:0,az:0,bx:0,bz:0,radius:0,stamp:0};
    fillCapsule(shape,x,z,dx,dz,length,width);
    this.used.push(shape);
    this.count++;
    const minX=Math.floor((Math.min(shape.ax,shape.bx)-shape.radius)/CELL),maxX=Math.floor((Math.max(shape.ax,shape.bx)+shape.radius)/CELL);
    const minZ=Math.floor((Math.min(shape.az,shape.bz)-shape.radius)/CELL),maxZ=Math.floor((Math.max(shape.az,shape.bz)+shape.radius)/CELL);
    for(let cx=minX;cx<=maxX;cx++)for(let cz=minZ;cz<=maxZ;cz++){
      const key=`${cx}:${cz}`;
      let bucket=this.cells.get(key);
      if(!bucket)this.cells.set(key,bucket=[]);
      bucket.push(shape);
    }
  }
  blocksCircle(x:number,z:number,radius:number):boolean {
    if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(radius)||radius<0)return false;
    const stamp=++this.queryStamp;
    for(let cx=Math.floor((x-radius)/CELL);cx<=Math.floor((x+radius)/CELL);cx++)
      for(let cz=Math.floor((z-radius)/CELL);cz<=Math.floor((z+radius)/CELL);cz++){
        const bucket=this.cells.get(`${cx}:${cz}`);
        if(!bucket)continue;
        for(const c of bucket){
          if(c.stamp===stamp)continue;c.stamp=stamp;
          const dx=c.bx-c.ax,dz=c.bz-c.az;
          const t=Math.max(0,Math.min(1,((x-c.ax)*dx+(z-c.az)*dz)/(dx*dx+dz*dz||1)));
          if((x-c.ax-dx*t)**2+(z-c.az-dz*t)**2<=(radius+c.radius)**2)return true;
        }
      }
    return false;
  }

  /** Resolves the deepest overlapping capsule, returning outward normal (nx, nz) and depth. */
  resolveCircle(x:number,z:number,radius:number):{hit:boolean;nx:number;nz:number;depth:number} {
    if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(radius)||radius<0)return {hit:false,nx:0,nz:0,depth:0};
    const stamp=++this.queryStamp;
    let bestDepth=0,bestNx=0,bestNz=0;
    for(let cx=Math.floor((x-radius)/CELL);cx<=Math.floor((x+radius)/CELL);cx++)
      for(let cz=Math.floor((z-radius)/CELL);cz<=Math.floor((z+radius)/CELL);cz++){
        const bucket=this.cells.get(`${cx}:${cz}`);
        if(!bucket)continue;
        for(const c of bucket){
          if(c.stamp===stamp)continue;c.stamp=stamp;
          const dx=c.bx-c.ax,dz=c.bz-c.az;
          const lenSq=dx*dx+dz*dz;
          const t=Math.max(0,Math.min(1,((x-c.ax)*dx+(z-c.az)*dz)/(lenSq||1)));
          const px=x-c.ax-dx*t,pz=z-c.az-dz*t;
          const dist=Math.hypot(px,pz),limit=radius+c.radius;
          if(dist<=limit){
            const depth=limit-dist;
            if(depth>=bestDepth){
              bestDepth=depth;
              if(dist>1e-6){bestNx=px/dist;bestNz=pz/dist;}
              else if(lenSq>1e-8){const len=Math.sqrt(lenSq);bestNx=-dz/len;bestNz=dx/len;}
              else{bestNx=0;bestNz=1;}
            }
          }
        }
      }
    return bestDepth>0||bestNx!==0||bestNz!==0?{hit:true,nx:bestNx,nz:bestNz,depth:bestDepth}:{hit:false,nx:0,nz:0,depth:0};
  }
}

/** Stop before the front of a visible NPC reaches an approaching player.
 * Vehicles behind or in another lane continue instead of blocking arbitrarily. */
export function shouldYieldToPlayer(c:MovingCapsule,player:TrafficPlayer,advance:number):boolean {
  if(!valid(c))return false;
  return shouldYieldToPlayerAt(c.x,c.z,c.dx,c.dz,c.length,c.width,player,advance);
}

/** Allocation-free form of shouldYieldToPlayer for the per-frame traffic loop. */
export function shouldYieldToPlayerAt(x:number,z:number,dx:number,dz:number,length:number,width:number,player:TrafficPlayer,advance:number):boolean {
  if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(dx)||!Number.isFinite(dz)||!Number.isFinite(length)||!Number.isFinite(width)||length<=0||width<=0)return false;
  if(!Number.isFinite(player.x)||!Number.isFinite(player.z)||!Number.isFinite(player.radius)||!Number.isFinite(advance)||player.radius<0)return false;
  const magnitude=Math.hypot(dx,dz);if(magnitude<1e-6)return false;
  const ux=dx/magnitude,uz=dz/magnitude,px=player.x-x,pz=player.z-z;
  const ahead=px*ux+pz*uz,lateral=Math.abs(px*uz-pz*ux);
  return ahead>=0&&ahead<=length/2+player.radius+1+Math.max(0,advance)&&lateral<=width/2+player.radius+.25;
}
