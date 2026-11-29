export interface MovingCapsule {
  x:number; z:number;
  /** World-space direction of travel. */
  dx:number; dz:number;
  length:number; width:number;
  visible?:boolean;
}
export interface TrafficPlayer { x:number; z:number; radius:number; y?:number }
const CELL=10;
function valid(c:MovingCapsule){return [c.x,c.z,c.dx,c.dz,c.length,c.width].every(Number.isFinite)&&c.length>0&&c.width>0&&c.visible!==false;}
function capsule(c:MovingCapsule){
  const magnitude=Math.hypot(c.dx,c.dz)||1,dx=c.dx/magnitude,dz=c.dz/magnitude;
  const radius=c.width/2,half=Math.max(0,c.length/2-radius);
  return {ax:c.x-dx*half,az:c.z-dz*half,bx:c.x+dx*half,bz:c.z+dz*half,radius};
}
type Capsule=ReturnType<typeof capsule>;

/** Cached visible traffic footprints, binned at 10m so player collision checks
 * query only neighbouring vehicles rather than scanning the whole simulation.
 */
export class MovingObstacleIndex {
  private cells=new Map<string,Capsule[]>();
  private count=0;
  get size(){return this.count;}
  clear(){this.cells.clear();this.count=0;}
  add(c:MovingCapsule){
    if(!valid(c))return;
    const shape=capsule(c);this.count++;
    const minX=Math.floor((Math.min(shape.ax,shape.bx)-shape.radius)/CELL),maxX=Math.floor((Math.max(shape.ax,shape.bx)+shape.radius)/CELL);
    const minZ=Math.floor((Math.min(shape.az,shape.bz)-shape.radius)/CELL),maxZ=Math.floor((Math.max(shape.az,shape.bz)+shape.radius)/CELL);
    for(let x=minX;x<=maxX;x++)for(let z=minZ;z<=maxZ;z++){
      const key=`${x}:${z}`,bucket=this.cells.get(key)??[];bucket.push(shape);this.cells.set(key,bucket);
    }
  }
  blocksCircle(x:number,z:number,radius:number):boolean {
    if(![x,z,radius].every(Number.isFinite)||radius<0)return false;
    const checked=new Set<Capsule>();
    for(let cx=Math.floor((x-radius)/CELL);cx<=Math.floor((x+radius)/CELL);cx++)
      for(let cz=Math.floor((z-radius)/CELL);cz<=Math.floor((z+radius)/CELL);cz++)
        for(const c of this.cells.get(`${cx}:${cz}`)??[]){
          if(checked.has(c))continue;checked.add(c);
          const dx=c.bx-c.ax,dz=c.bz-c.az;
          const t=Math.max(0,Math.min(1,((x-c.ax)*dx+(z-c.az)*dz)/(dx*dx+dz*dz||1)));
          if((x-c.ax-dx*t)**2+(z-c.az-dz*t)**2<=(radius+c.radius)**2)return true;
        }
    return false;
  }
}

/** Stop before the front of a visible NPC reaches an approaching player.
 * Vehicles behind or in another lane continue instead of blocking arbitrarily.
 */
export function shouldYieldToPlayer(c:MovingCapsule,player:TrafficPlayer,advance:number):boolean {
  if(!valid(c)||![player.x,player.z,player.radius,advance].every(Number.isFinite)||player.radius<0)return false;
  const magnitude=Math.hypot(c.dx,c.dz);if(magnitude<1e-6)return false;
  const dx=c.dx/magnitude,dz=c.dz/magnitude,px=player.x-c.x,pz=player.z-c.z;
  const ahead=px*dx+pz*dz,lateral=Math.abs(px*dz-pz*dx);
  return ahead>=0&&ahead<=c.length/2+player.radius+1+Math.max(0,advance)&&lateral<=c.width/2+player.radius+.25;
}
