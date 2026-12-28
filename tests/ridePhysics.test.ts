import {describe,it,expect} from 'vitest';
import {RidePhysics,type RideInput,type RideKind,type RideSurface} from '../src/scene/ridePhysics';
const idle:RideInput={throttle:0,steer:0,brake:false};
function run(ride:RidePhysics,seconds:number,input=idle,fps=60,surface:RideSurface='road'){
  for(let i=0;i<Math.round(seconds*fps);i++)ride.update(1/fps,input,surface);
}
describe.each<RideKind>(['tuktuk','bike'])('%s road riding',kind=>{
  it('accelerates progressively and coasts instead of stopping on release',()=>{
    const ride=new RidePhysics(kind);run(ride,1,{...idle,throttle:1});const initial=ride.speed;
    run(ride,2,{...idle,throttle:1});expect(ride.speed).toBeGreaterThan(initial+2);
    const speed=ride.speed;run(ride,.5);expect(ride.speed).toBeGreaterThan(speed*.85);expect(ride.speed).toBeLessThan(speed);
  });
  it('brakes forward motion before reverse and keeps reverse slow',()=>{
    const ride=new RidePhysics(kind);run(ride,3,{...idle,throttle:1});const before=ride.speed;
    run(ride,.25,{...idle,throttle:-1});expect(ride.speed).toBeGreaterThan(0);expect(ride.speed).toBeLessThan(before);
    run(ride,10,{...idle,throttle:-1});expect(ride.speed).toBeLessThan(0);
    expect(ride.speed).toBeGreaterThanOrEqual(kind==='bike'?-1.5:-3);
    run(ride,2,{...idle,brake:true});expect(Math.abs(ride.speed)).toBeLessThan(.001);
  });
  it('has bounded road and offroad speed and does not turn at rest',()=>{
    const road=new RidePhysics(kind),offroad=new RidePhysics(kind);
    run(road,2,{...idle,steer:1});expect(road.yaw).toBe(0);
    run(road,25,{...idle,throttle:1});run(offroad,25,{...idle,throttle:1},60,'offroad');
    expect(road.speed*3.6).toBeLessThanOrEqual((kind==='bike'?100:55)+1e-6);
    expect(road.speed).toBeGreaterThan(offroad.speed+3);
  });
  it('steers right with a controlled lean, then levels on release',()=>{
    const ride=new RidePhysics(kind);run(ride,3,{...idle,throttle:1});run(ride,.4,{...idle,throttle:1,steer:.5});
    expect(ride.yaw).toBeLessThan(0);expect(ride.position.x).toBeGreaterThan(0);expect(ride.lean).toBeLessThan(0);
    expect(Math.abs(ride.lean)).toBeLessThanOrEqual(kind==='bike'?.5:.045);
    run(ride,3);expect(Math.abs(ride.lean)).toBeLessThan(.001);
  });
  it('is consistent across rendering frame rates',()=>{
    const rides=[30,60,120].map(fps=>{const ride=new RidePhysics(kind);run(ride,4,{...idle,throttle:1,steer:.2},fps);return ride;});
    for(const ride of rides.slice(1)){expect(ride.position.distanceTo(rides[0].position)).toBeLessThan(1e-7);expect(ride.yaw).toBeCloseTo(rides[0].yaw,8);}
  });
  it('stops at a narrow obstacle without tunnelling and drops long catch-up',()=>{
    const ride=new RidePhysics(kind);ride.velocity.z=-28;
    ride.update(.1,idle,'road',(_x,z)=>z<-.7&&z>-.85);
    expect(ride.collided).toBe(true);expect(ride.collisions).toBeGreaterThan(0);expect(ride.position.z).toBeGreaterThan(-.7);
    expect(ride.velocity.length()).toBe(0);
    const free=new RidePhysics(kind);free.velocity.z=-28;free.update(20,idle);
    expect(free.position.length()).toBeLessThan(7.1);
  });
  it('cannot pass through thick walls when embedded, slides on diagonal walls, and does not lean backwards in reverse',()=>{
    const ride=new RidePhysics(kind);ride.position.set(0,0,-1.4);
    for(let i=0;i<120;i++)ride.update(1/60,{...idle,throttle:1},'road',(_x,z)=>z < -1);
    expect(ride.position.z).toBeGreaterThan(-1.5);
    const diagonal=new RidePhysics(kind);diagonal.velocity.set(10,0,-10);
    diagonal.update(.25,idle,'road',(x,z)=>x+z<-1);
    expect(diagonal.position.x).toBeGreaterThan(.5);expect(diagonal.position.x+diagonal.position.z).toBeGreaterThan(-1.05);
    const rev=new RidePhysics(kind);run(rev,2,{...idle,throttle:-1,steer:1},60);
    expect(Math.abs(rev.lean)).toBeLessThan(1e-3);
  });
});

describe('motorbike Bullet feel',()=>{
  it('pulls harder at low speed than near top speed',()=>{
    const low=new RidePhysics('bike');run(low,1.5,{...idle,throttle:1});
    const high=new RidePhysics('bike');high.velocity.z=-25;run(high,1.5,{...idle,throttle:1});
    expect(low.accel).toBeGreaterThan(high.accel+1);
  });
  it('engine-brakes when the throttle closes instead of coasting like a toy',()=>{
    const bike=new RidePhysics('bike');bike.velocity.z=-15;
    const tuktuk=new RidePhysics('tuktuk');tuktuk.velocity.z=-15;
    run(bike,1);run(tuktuk,1);
    expect(bike.speed).toBeLessThan(tuktuk.speed-.5);
    expect(bike.speed).toBeGreaterThan(5);
  });
});
