import { MathUtils, Vector3 } from 'three';
import { SURFACE_GRIP, type DriveSurface } from './vehicleDrive';
import { wetGripFactor } from './weather';

export type RideKind = 'tuktuk' | 'bike';
export interface RideInput {
  /** Forward throttle; negative input brakes first, then reverses slowly. */
  throttle:number;
  /** Positive steers right. */
  steer:number;
  brake:boolean;
}
/** Legacy two-value surface, still accepted ('road' = asphalt).
 *  PHASE 3: full road-surface kinds scale grip/accel/brake. */
export type RideSurface='road'|'offroad'|DriveSurface;
const STEP=1/120;

/** True when moving from (x,z) to (nx,nz) does not deepen the
 * overlap with blocked geometry. Overlap is graded by sampling
 * the boolean collision query on a small ring around each
 * point: the more samples blocked, the deeper the overlap.
 * A vehicle can come to rest straddling a collider (its probe
 * span tests blocked) or grazing one with a side probe; from
 * there every ordinary candidate is blocked too, so a resolver
 * that only accepts fully-free candidates cancels separating
 * and parallel motion forever and reverse can never build
 * speed. Approaching a wall from free space always raises the
 * count, so forward blocking is unchanged. */
const OVERLAP_RING:[number,number][]=[[0,0],[.22,0],[-.22,0],[0,.22],[0,-.22],[.16,.16],[.16,-.16],[-.16,.16],[-.16,-.16]];
export function doesNotDeepen(collision:(x:number,z:number)=>boolean,x:number,z:number,nx:number,nz:number):boolean {
  let cur=0,nxt=0;
  for(const [ox,oz] of OVERLAP_RING){
    if(collision(x+ox,z+oz))cur++;
    if(collision(nx+ox,nz+oz))nxt++;
  }
  return nxt<=cur;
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

  constructor(readonly kind:RideKind){}

  get speed():number {
    return -this.velocity.x*Math.sin(this.yaw)-this.velocity.z*Math.cos(this.yaw);
  }

  /**
   * AAA STAGE 5 / A7 (round 67): `grade` = signed road grade
   * along the heading (+ uphill). Gravity pulls the ride
   * downhill; the brake holds it only within the surface
   * grip limit, past which it slides. Grade 0 = legacy.
   */
  update(dt:number,raw:RideInput,surface:RideSurface='road',collision?:(x:number,z:number)=>boolean,wet=0,grade=0):void {
    const surf:DriveSurface=surface==='road'?'asphalt':surface;
    this.collided=false;
    if(!Number.isFinite(dt)||dt<=0)return;
    const input={throttle:clampInput(raw.throttle),steer:clampInput(raw.steer),brake:!!raw.brake};
    this.accumulator+=Math.min(dt,.25);
    while(this.accumulator+1e-10>=STEP){
      this.step(input,surf,collision,wet,Number.isFinite(grade)?MathUtils.clamp(grade,-1.2,1.2):0);
      this.accumulator=Math.max(0,this.accumulator-STEP);
    }
  }

  private step(input:RideInput,surface:DriveSurface,collision:((x:number,z:number)=>boolean)|undefined,wet:number,grade:number):void {
    const config=SETTINGS[this.kind],road=surface!=='offroad',base=SURFACE_GRIP[surface],wf=wetGripFactor(wet);
    const mul=wf===1?base:{grip:base.grip*wf,accel:base.accel*(0.85+0.15*wf),brake:base.brake*wf};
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
      // Stage 5: brake force capped by tyre grip on a slope.
      const brakeDecel=grade===0?config.braking*mul.brake
        :Math.min(config.braking*mul.brake,Math.max(.12,mul.grip*.95)*9.81);
      acceleration=-Math.sign(longitudinal)*brakeDecel;
      this.drive=0;
    }else if(input.throttle>0){
      acceleration=longitudinal<-.05?config.braking*mul.brake:Math.max(0,this.drive)*config.acceleration*mul.accel;
    }else if(input.throttle<0){
      acceleration=longitudinal>.05?-config.braking*mul.brake:Math.min(0,this.drive)*config.reverseAcceleration*mul.accel;
    }
    const previous=longitudinal;
    longitudinal+=acceleration*STEP;
    if(previous*longitudinal<0&&previous*acceleration<0)longitudinal=0;
    const drag=(road?.15:.55)+.0025*longitudinal*longitudinal;
    longitudinal=Math.sign(longitudinal)*Math.max(0,Math.abs(longitudinal)-drag*STEP);
    longitudinal=MathUtils.clamp(longitudinal,-config.reverseMax,limit);
    if(grade!==0){
      const mu=Math.max(.12,mul.grip*.95);
      const held=input.brake&&Math.abs(grade)<=mu;
      if(!held)longitudinal+=(-9.81*grade/Math.sqrt(1+grade*grade))*STEP;
      else if(Math.abs(longitudinal)<.08)longitudinal=0;
      longitudinal=MathUtils.clamp(longitudinal,-config.reverseMax-6,limit+6);
    }
    lateral*=Math.exp(-config.grip*mul.grip*STEP);
    this.velocity.set(fx*longitudinal+rx*lateral,0,fz*longitudinal+rz*lateral);
    const yawRate=-longitudinal/config.wheelbase*Math.tan(this.steering);
    this.yaw=Math.atan2(Math.sin(this.yaw+yawRate*STEP),Math.cos(this.yaw+yawRate*STEP));
    const lateralAcceleration=longitudinal*longitudinal/config.wheelbase*Math.tan(this.steering);
    const maxLean=this.kind==='bike'?.5:.045;
    const targetLean=-MathUtils.clamp(Math.atan(lateralAcceleration/9.81),-maxLean,maxLean);
    this.lean=MathUtils.damp(this.lean,targetLean,5,STEP);

    const dx=this.velocity.x*STEP,dz=this.velocity.z*STEP;
    const count=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.1));
    for(let i=0;i<count;i++){
      const stepX=dx/count,stepZ=dz/count,nx=this.position.x+stepX,nz=this.position.z+stepZ;
      if(!collision||!collision(nx,nz)){this.position.x=nx;this.position.z=nz;continue;}
      this.collided=true;this.collisions++;
      // Preserve a clear component to slide along a wall; never rebound through it.
      const freeX=Math.abs(stepX)>1e-10&&!collision(nx,this.position.z);
      const freeZ=Math.abs(stepZ)>1e-10&&!collision(this.position.x,nz);
      if(freeX&&(!freeZ||Math.abs(stepX)>=Math.abs(stepZ))){this.position.x=nx;this.velocity.z=0;}
      else if(freeZ){this.position.z=nz;this.velocity.x=0;}
      // Straddled or grazing rest: allow the step when it does
      // not deepen the overlap, and keep the velocity so
      // reverse can build. Deepening steps stay cancelled.
      else if(doesNotDeepen(collision,this.position.x,this.position.z,nx,nz)){this.position.x=nx;this.position.z=nz;}
      // Boxed in (tail on a post, nose at a wall): the heading
      // change in this step may free the span even when the
      // full translation deepens — retry at half and quarter
      // translation, the refinement the walker uses.
      else if(doesNotDeepen(collision,this.position.x,this.position.z,this.position.x+stepX/2,this.position.z+stepZ/2)){this.position.x+=stepX/2;this.position.z+=stepZ/2;}
      else if(doesNotDeepen(collision,this.position.x,this.position.z,this.position.x+stepX/4,this.position.z+stepZ/4)){this.position.x+=stepX/4;this.position.z+=stepZ/4;}
      else this.velocity.set(0,0,0);
      break;
    }
  }
}
