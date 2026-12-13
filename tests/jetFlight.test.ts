import { describe, expect, it } from 'vitest';
import { FlightMotion, type FlightInput } from '../src/scene/playerMotion';

const idle: FlightInput = { throttle:0,turn:0,pitch:0,lift:0,boost:false };
function run(m:FlightMotion, seconds:number, input:FlightInput, fps=60) {
  for(let i=0;i<Math.round(seconds*fps);i++)m.update(1/fps,input);
  return m;
}

describe('arcade jet flight',()=>{
  it('has the same trajectory at 30, 60 and 120 fps',()=>{
    const flights=[30,60,120].map(fps=>run(new FlightMotion('jet'),3,{...idle,throttle:.5,turn:.4,pitch:.2},fps));
    for(const m of flights.slice(1)) {
      expect(m.position.distanceTo(flights[0].position)).toBeLessThan(1e-6);
      expect(m.speed).toBeCloseTo(flights[0].speed,8);
      expect(m.pitch).toBeCloseTo(flights[0].pitch,8);
    }
  });
  it('builds a bank before the coordinated turn and auto-banks level on release',()=>{
    const m=new FlightMotion('jet');m.update(1/120,{...idle,turn:1});
    expect(m.roll).toBeGreaterThan(0);expect(m.yaw).toBeGreaterThan(0);expect(m.yaw).toBeLessThan(.001);
    run(m,1,{...idle,turn:1});expect(m.roll).toBeGreaterThan(.7);expect(m.yaw).toBeGreaterThan(.1);
    run(m,3,idle);expect(Math.abs(m.roll)).toBeLessThan(.001);
  });
  it('holds engine setting after releasing throttle, while airbraking slows the jet',()=>{
    const m=run(new FlightMotion('jet'),1,{...idle,throttle:1});
    const throttle=m.throttle;run(m,1,idle);expect(m.throttle).toBe(throttle);
    const braked=run(new FlightMotion('jet'),2,{...idle,brake:true});
    const clean=run(new FlightMotion('jet'),2,idle);expect(braked.speed).toBeLessThan(clean.speed-10);
  });
  it('trades speed for climbing and gains speed while diving',()=>{
    const climb=new FlightMotion('jet'), dive=new FlightMotion('jet');
    climb.pitch=.3;dive.pitch=-.3;
    run(climb,2,idle);run(dive,2,idle);
    expect(climb.position.y).toBeGreaterThan(0);expect(dive.position.y).toBeLessThan(0);
    expect(climb.speed).toBeLessThan(dive.speed);
  });
  it('loses lift at low speed and recovers with engine and afterburner',()=>{
    const m=new FlightMotion('jet');m.speed=8;m.throttle=0;
    run(m,1,idle);expect(m.stalled).toBe(true);expect(m.verticalSpeed).toBeLessThan(-1);
    run(m,4,{...idle,throttle:1,boost:true,level:true});
    expect(m.stalled).toBe(false);expect(m.speed).toBeGreaterThan(30);
  });
  it('uses rudder to yaw rather than moving vertically and provides level assist',()=>{
    const m=run(new FlightMotion('jet'),1,{...idle,lift:1});
    expect(m.yaw).toBeLessThan(0);expect(m.position.y).toBeCloseTo(0);
    m.pitch=.5;m.roll=.6;run(m,3,{...idle,level:true});
    expect(Math.abs(m.pitch)).toBeLessThan(.01);expect(Math.abs(m.roll)).toBeLessThan(.01);
  });
  it('ignores invalid time and limits long stalls rather than teleporting',()=>{
    const m=new FlightMotion('jet');m.update(NaN,idle);expect(m.position.length()).toBe(0);
    m.update(20,idle);expect(m.position.length()).toBeLessThan(12);
  });
  it('couples banked pitch into tighter turns and recovers airspeed during stall descent',()=>{
    const banked=new FlightMotion('jet');banked.roll=.85;banked.speed=45;
    const pulling=new FlightMotion('jet');pulling.roll=.85;pulling.speed=45;
    run(banked,1,idle);run(pulling,1,{...idle,pitch:1});
    expect(pulling.yaw).toBeGreaterThan(banked.yaw);
    const stalled=new FlightMotion('jet');stalled.speed=5;stalled.throttle=0;stalled.verticalSpeed=-10;
    run(stalled,1,idle);
    expect(stalled.speed).toBeGreaterThan(5);
  });
});
