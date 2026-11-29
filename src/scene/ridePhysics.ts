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
const STEP=1/120;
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

  update(dt:number,raw:RideInput,surface:RideSurface='road',collision?:(x:number,z:number)=>boolean):void {
    this.collided=false;
    if(!Number.isFinite(dt)||dt<=0)return;
    const input={throttle:clampInput(raw.throttle),steer:clampInput(raw.steer),brake:!!raw.brake};
    this.accumulator+=Math.min(dt,.25);
    while(this.accumulator+1e-10>=STEP){
      this.step(input,surface,collision);
      this.accumulator=Math.max(0,this.accumulator-STEP);
    }
  }

  private step(input:RideInput,surface:RideSurface,collision?: (x:number,z:number)=>boolean):void {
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
      else this.velocity.set(0,0,0);
      break;
    }
  }
}
