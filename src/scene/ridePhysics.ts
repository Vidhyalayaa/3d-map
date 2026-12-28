import { MathUtils, Vector3 } from 'three';
import { SURFACE_GRIP, type DriveSurface } from './vehicleDrive';
import { wetGripFactor } from './weather';
import { brakeDivePitch, freshSpring, motoLean, rearSlide, riderShift, roadBumpM, springStep, wheelieAmount, type SpringState } from './rideFeel';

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
  bike:{wheelbase:1.35,acceleration:5.2,braking:9,reverseAcceleration:1.3,reverseMax:1.5,roadMax:100/3.6,offroadMax:15,grip:15},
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
  /** ROUND 102 ride feel: pitch (wheelie/dive), slide, rider shift. */
  pitch=0; wheelie01=0; rearSlide01=0; counterSteer01=0;
  riderRoll=0; shake01=0; bumpM=0; accel=0;
  private leanSpring:SpringState=freshSpring();
  private prevSteer=0; private travelM=0;
  collided=false;
  collisions=0;
  private accumulator=0;
  private drive=0;
  private impactDamped=false;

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
  update(dt:number,raw:RideInput,surface:RideSurface='road',collision?:CollisionQuery,wet=0,grade=0):void {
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

  private step(input:RideInput,surface:DriveSurface,collision:CollisionQuery|undefined,wet:number,grade:number):void {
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
    // R127 Bullet feel: a heavier flywheel means the throttle takes a beat
    // to come in (bike damp 5 instead of the old snappy 9).
    this.drive=MathUtils.damp(this.drive,input.throttle,this.kind==='bike'?5:5.2,STEP);
    let acceleration=0;
    if(input.brake){
      // Stage 5: brake force capped by tyre grip on a slope.
      const brakeDecel=grade===0?config.braking*mul.brake
        :Math.min(config.braking*mul.brake,Math.max(.12,mul.grip*.95)*9.81);
      acceleration=-Math.sign(longitudinal)*brakeDecel;
      this.drive=0;
    }else if(input.throttle>0){
      if(longitudinal<-.05) acceleration=config.braking*mul.brake;
      else {
        // R127 Bullet torque curve: strong low-end pull that tapers off as
        // the revs (speed) climb, so it pulls off the line hard and then
        // settles instead of accelerating at one flat rate.
        const speed01=Math.min(1,Math.abs(longitudinal)/limit);
        const torque=this.kind==='bike'?(1.22-.5*speed01*speed01):1;
        acceleration=Math.max(0,this.drive)*config.acceleration*mul.accel*torque;
      }
    }else if(input.throttle<0){
      acceleration=longitudinal>.05?-config.braking*mul.brake:Math.min(0,this.drive)*config.reverseAcceleration*mul.accel;
    }else if(this.kind==='bike'){
      // Engine braking: closing the throttle on a big single slows the bike
      // (stronger at higher speed), instead of coasting like a toy.
      acceleration=-Math.sign(longitudinal)*(.55+.9*Math.min(1,Math.abs(longitudinal)/22));
    }
    const previous=longitudinal;
    this.accel=MathUtils.damp(this.accel,acceleration,8,STEP);
    // R102 rear slide: throttle+lean on low grip steps the rear out,
    // bleeding a little drive instead of gripping robotically.
    this.rearSlide01=this.kind==='bike'?rearSlide(Math.max(0,input.throttle),this.lean,mul.grip,wet):0;
    if(this.rearSlide01>0&&acceleration>0)acceleration*=1-this.rearSlide01*.3;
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
    const prevYaw=this.yaw,prevLean=this.lean;
    const yawRate=-longitudinal/config.wheelbase*Math.tan(this.steering);
    const nextYaw=Math.atan2(Math.sin(this.yaw+yawRate*STEP),Math.cos(this.yaw+yawRate*STEP));
    const lateralAcceleration=longitudinal<0?0:longitudinal*Math.abs(longitudinal)/config.wheelbase*Math.tan(this.steering);
    const maxLean=this.kind==='bike'?.5:.045;
    const targetLean=-MathUtils.clamp(Math.atan(lateralAcceleration/9.81),-maxLean,maxLean);
    // R102 lean on a spring (overshoot/settle), counter-steer flick,
    // wheelie + brake dive pitch, rider hang-off, road shake.
    this.leanSpring=springStep(this.leanSpring,targetLean,this.kind==='bike'?8.5:6,.55,STEP);
    const nextLean=MathUtils.clamp(this.leanSpring.x,-maxLean-.08,maxLean+.08);
    const steerRate=(input.steer-this.prevSteer)/STEP; this.prevSteer=input.steer;
    const ml=motoLean(longitudinal,input.steer,steerRate*.02,config.wheelbase);
    this.counterSteer01=this.kind==='bike'?ml.counterSteer:0;
    this.wheelie01=this.kind==='bike'
      ?wheelieAmount(Math.max(0,input.throttle),this.accel,longitudinal,this.lean,input.brake):0;
    const dive=brakeDivePitch(this.kind==='bike'?'moto':'tempu',this.accel);
    this.pitch=MathUtils.damp(this.pitch,this.wheelie01*.34+dive,6,STEP);
    this.riderRoll=riderShift(this.lean,longitudinal,input.brake?1:0).rollOffset;
    this.travelM+=Math.abs(longitudinal)*STEP;
    this.bumpM=roadBumpM(this.travelM,surface,longitudinal);
    // R127: the Bullet's single-cylinder thump adds a fine vibration over
    // the road bump, at a rate that rises with speed.
    const thump=this.kind==='bike'?Math.abs(longitudinal)/14*(.55+.45*Math.sin(this.travelM*6.5)):0;
    this.shake01=Math.min(1,Math.abs(this.bumpM)*11+this.rearSlide01*.4
      +(this.kind==='bike'?.12:.2)*Math.min(1,Math.abs(longitudinal)/14)
      +(this.kind==='bike'?.03*Math.min(1,thump):0));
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
          else{this.yaw=prevYaw;this.lean=prevLean;this.leanSpring=freshSpring(prevLean);}
        }else{
          this.yaw=prevYaw;this.lean=prevLean;this.leanSpring=freshSpring(prevLean);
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
