import { MathUtils, Vector3 } from 'three';

export type RideKind = 'tuktuk' | 'bike';
export interface RideInput {
  /** Forward throttle; negative input brakes first, then reverses slowly. */
  throttle:number;
  /** Positive steers right. */
  steer:number;
  brake:boolean;
}
export type RideSurface='road'|'offroad';
export interface CollisionHit {
  hit: boolean;
  /** Outward unit normal pointing from obstacle toward vehicle. */
  nx?: number;
  nz?: number;
  /** Penetration depth in metres. */
  depth?: number;
}
export type CollisionQuery = (x: number, z: number, yaw?: number, lean?: number) => boolean | CollisionHit;
const STEP=1/120;

const OVERLAP_RING:[number,number][]=[[0,0],[.22,0],[-.22,0],[0,.22],[0,-.22],[.16,.16],[.16,-.16],[-.16,.16],[-.16,-.16]];
export function doesNotDeepen(collision:(x:number,z:number)=>boolean,x:number,z:number,nx:number,nz:number):boolean {
  let cur=0,nxt=0;
  for(const [ox,oz] of OVERLAP_RING){
    if(collision(x+ox,z+oz))cur++;
    if(collision(nx+ox,nz+oz))nxt++;
  }
  return nxt<=cur;
}

const PROBE_RADII = [0.06, 0.22, 0.65, 1.5];
const PROBE_DIRS: [number, number][] = [
  [1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071],
  [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071],
];

/** Normalizes boolean or rich collision queries and estimates an outward normal when blocked. */
export function probeCollision(collision: CollisionQuery, x: number, z: number, yaw?: number, lean?: number): { hit: boolean; nx: number; nz: number; depth: number } {
  const raw = collision(x, z, yaw, lean);
  if (typeof raw === 'object') {
    if (!raw.hit) return { hit: false, nx: 0, nz: 0, depth: 0 };
    const nx = raw.nx ?? 0, nz = raw.nz ?? 0;
    const len = Math.hypot(nx, nz);
    if (len > 1e-6) return { hit: true, nx: nx / len, nz: nz / len, depth: raw.depth ?? 0 };
  } else if (!raw) {
    return { hit: false, nx: 0, nz: 0, depth: 0 };
  }
  const isBlocked = (px: number, pz: number) => {
    const res = collision(px, pz, yaw, lean);
    return typeof res === 'object' ? res.hit : res;
  };
  for (const r of PROBE_RADII) {
    let gx = 0, gz = 0, freeCount = 0;
    for (const [dx, dz] of PROBE_DIRS) {
      if (!isBlocked(x + dx * r, z + dz * r)) {
        freeCount++;
        gx += dx;
        gz += dz;
      }
    }
    if (freeCount > 0 && freeCount < 8) {
      const len = Math.hypot(gx, gz);
      if (len > 1e-6) return { hit: true, nx: gx / len, nz: gz / len, depth: 0 };
    }
  }
  return { hit: true, nx: 0, nz: 0, depth: 0 };
}
const clampInput=(value:number)=>Number.isFinite(value)?MathUtils.clamp(value,-1,1):0;
const SETTINGS={
  tuktuk:{wheelbase:2,acceleration:3.6,braking:7,reverseAcceleration:2,reverseMax:3,roadMax:55/3.6,offroadMax:8.5,grip:13},
  bike:{wheelbase:1.35,acceleration:6,braking:9,reverseAcceleration:1.3,reverseMax:1.5,roadMax:100/3.6,offroadMax:15,grip:15},
} as const;

/** Assisted road riding: bicycle steering, tire grip, brakes and modest reverse.
 * Bike lean is visual assistance, not a full balance or crash simulation.
 */
export class RidePhysics {
  readonly position=new Vector3();
  readonly velocity=new Vector3();
  yaw=0;
  steering=0;
  lean=0;
  collided=false;
  collisions=0;
  private accumulator=0;
  private drive=0;
  private impactDamped=false;

  constructor(readonly kind:RideKind){}

  get speed():number {
    return -this.velocity.x*Math.sin(this.yaw)-this.velocity.z*Math.cos(this.yaw);
  }

  update(dt:number,raw:RideInput,surface:RideSurface='road',collision?:CollisionQuery):void {
    this.collided=false;
    if(!Number.isFinite(dt)||dt<=0)return;
    const input={throttle:clampInput(raw.throttle),steer:clampInput(raw.steer),brake:!!raw.brake};
    this.accumulator+=Math.min(dt,.25);
    while(this.accumulator+1e-10>=STEP){
      this.step(input,surface,collision);
      this.accumulator=Math.max(0,this.accumulator-STEP);
    }
  }

  private step(input:RideInput,surface:RideSurface,collision?:CollisionQuery):void {
    const config=SETTINGS[this.kind],road=surface==='road';
    const fx=-Math.sin(this.yaw),fz=-Math.cos(this.yaw),rx=Math.cos(this.yaw),rz=-Math.sin(this.yaw);
    let longitudinal=this.velocity.x*fx+this.velocity.z*fz;
    let lateral=this.velocity.x*rx+this.velocity.z*rz;
    const limit=road?config.roadMax:config.offroadMax;
    // Limit lateral acceleration at speed: tight corners require slowing down.
    const lowSpeedAngle=this.kind==='bike'?.53:.59;
    const lateralLimit=this.kind==='bike'?4.5:2.8;
    const angle=Math.min(lowSpeedAngle,Math.atan(lateralLimit*config.wheelbase/Math.max(1,longitudinal*longitudinal)));
    this.steering=MathUtils.damp(this.steering,input.steer*angle,8,STEP);
    this.drive=MathUtils.damp(this.drive,input.throttle,7,STEP);
    let acceleration=0;
    if(input.brake){
      acceleration=-Math.sign(longitudinal)*config.braking;
      this.drive=0;
    }else if(input.throttle>0){
      acceleration=longitudinal<-.05?config.braking:Math.max(0,this.drive)*config.acceleration*(road?1:.65);
    }else if(input.throttle<0){
      acceleration=longitudinal>.05?-config.braking:Math.min(0,this.drive)*config.reverseAcceleration;
    }
    const previous=longitudinal;
    longitudinal+=acceleration*STEP;
    if(previous*longitudinal<0&&previous*acceleration<0)longitudinal=0;
    const drag=(road?.15:.55)+.0025*longitudinal*longitudinal;
    longitudinal=Math.sign(longitudinal)*Math.max(0,Math.abs(longitudinal)-drag*STEP);
    longitudinal=MathUtils.clamp(longitudinal,-config.reverseMax,limit);
    lateral*=Math.exp(-(road?config.grip:config.grip*.48)*STEP);
    this.velocity.set(fx*longitudinal+rx*lateral,0,fz*longitudinal+rz*lateral);
    const prevYaw=this.yaw,prevLean=this.lean;
    const yawRate=-longitudinal/config.wheelbase*Math.tan(this.steering);
    const nextYaw=Math.atan2(Math.sin(this.yaw+yawRate*STEP),Math.cos(this.yaw+yawRate*STEP));
    const lateralAcceleration=longitudinal<0?0:longitudinal*Math.abs(longitudinal)/config.wheelbase*Math.tan(this.steering);
    const maxLean=this.kind==='bike'?.5:.045;
    const targetLean=-MathUtils.clamp(Math.atan(lateralAcceleration/9.81),-maxLean,maxLean);
    const nextLean=MathUtils.damp(this.lean,targetLean,5,STEP);
    this.yaw=nextYaw;
    this.lean=nextLean;
    if(collision){
      const beforeRot=probeCollision(collision,this.position.x,this.position.z,prevYaw,prevLean);
      const afterRot=probeCollision(collision,this.position.x,this.position.z,this.yaw,this.lean);
      if(!beforeRot.hit&&afterRot.hit){
        if(afterRot.nx!==0||afterRot.nz!==0){
          const push=Math.min(afterRot.depth>0?afterRot.depth+.01:.05,.15);
          const px=this.position.x+afterRot.nx*push,pz=this.position.z+afterRot.nz*push;
          if(!probeCollision(collision,px,pz,this.yaw,this.lean).hit){this.position.x=px;this.position.z=pz;}
          else{this.yaw=prevYaw;this.lean=prevLean;}
        }else{
          this.yaw=prevYaw;this.lean=prevLean;
        }
      }
    }

    const dx=this.velocity.x*STEP,dz=this.velocity.z*STEP;
    const count=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.1));
    let stepX=dx/count,stepZ=dz/count;
    for(let i=0;i<count;i++){
      const nx=this.position.x+stepX,nz=this.position.z+stepZ;
      if(!collision){this.position.x=nx;this.position.z=nz;continue;}
      const hit=probeCollision(collision,nx,nz,this.yaw,this.lean);
      if(!hit.hit){this.position.x=nx;this.position.z=nz;continue;}
      this.collided=true;this.collisions++;
      const cur=probeCollision(collision,this.position.x,this.position.z,this.yaw,this.lean);
      const hnx=hit.nx!==0||hit.nz!==0?hit.nx:cur.nx;
      const hnz=hit.nx!==0||hit.nz!==0?hit.nz:cur.nz;
      if(cur.hit&&(hnx!==0||hnz!==0)&&stepX*hnx+stepZ*hnz>0){
        this.position.x=nx;this.position.z=nz;continue;
      }
      if(hnx!==0||hnz!==0){
        const vDot=this.velocity.x*hnx+this.velocity.z*hnz;
        if(vDot<0){
          // A rider or vehicle contact should shed energy instead of gliding through
          // a person-sized obstacle at nearly the same speed. Preserve some tangent
          // motion so shallow contacts still slide along walls.
          this.velocity.x-=vDot*hnx;this.velocity.z-=vDot*hnz;
          if(!this.impactDamped){this.velocity.multiplyScalar(.28);this.impactDamped=true;}
        }
        const sDot=stepX*hnx+stepZ*hnz;
        const tx=sDot<0?stepX-sDot*hnx:stepX,tz=sDot<0?stepZ-sDot*hnz:stepZ;
        if(Math.hypot(tx,tz)>1e-6){
          if(!probeCollision(collision,this.position.x+tx,this.position.z+tz,this.yaw,this.lean).hit){
            this.position.x+=tx;this.position.z+=tz;
            stepX=this.velocity.x*STEP/count;stepZ=this.velocity.z*STEP/count;
            continue;
          }
          if(!probeCollision(collision,this.position.x+tx/2,this.position.z+tz/2,this.yaw,this.lean).hit){
            this.position.x+=tx/2;this.position.z+=tz/2;
            stepX=this.velocity.x*STEP/count;stepZ=this.velocity.z*STEP/count;
            continue;
          }
        }
      }
      // Fall back to world-axis sliding only when free along that axis.
      const freeX=Math.abs(stepX)>1e-10&&!probeCollision(collision,nx,this.position.z,this.yaw,this.lean).hit;
      const freeZ=Math.abs(stepZ)>1e-10&&!probeCollision(collision,this.position.x,nz,this.yaw,this.lean).hit;
      if(freeX&&(!freeZ||Math.abs(stepX)>=Math.abs(stepZ))){this.position.x=nx;this.velocity.z=0;stepZ=0;}
      else if(freeZ){this.position.z=nz;this.velocity.x=0;stepX=0;}
      else {this.velocity.set(0,0,0);break;}
    }
    if(!this.collided)this.impactDamped=false;
  }
}
