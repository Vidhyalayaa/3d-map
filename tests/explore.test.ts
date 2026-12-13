import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector2, Vector3 } from 'three';
import { Explore } from '../src/scene/explore';
import { FlightMotion, advanceCarSpeed } from '../src/scene/playerMotion';
import { createPlayerVehicle } from '../src/scene/playerVehicles';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CityData } from '../src/data/types';
import type { RoadPath } from '../src/scene/roads';
import { LocalProjection } from '../src/geo/projection';

describe('player motion', () => {
  it('accelerates the helicopter smoothly and decays to hover after release', () => {
    const f=new FlightMotion('helicopter'); f.position.y=80;
    const idle={throttle:0,turn:0,pitch:0,lift:0,boost:false};
    for(let i=0;i<30;i++)f.update(.1,{...idle,throttle:1,lift:1});
    expect(f.speed).toBeGreaterThan(15);expect(f.position.y).toBeGreaterThan(90);
    for(let i=0;i<80;i++)f.update(.1,idle);
    expect(f.speed).toBeLessThan(.01);expect(f.verticalSpeed).toBeLessThan(.01);
  });
  it('keeps the jet moving, banks into a turn, and pitches upward', () => {
    const f=new FlightMotion('jet'); f.position.y=90;
    f.update(.1,{throttle:1,turn:1,pitch:1,lift:0,boost:false});
    expect(f.speed).toBeGreaterThan(35);expect(f.roll).toBeGreaterThan(0);
    expect(f.yaw).toBeGreaterThan(0);expect(f.pitch).toBeGreaterThan(0);
    expect(f.position.y).toBeGreaterThan(90);
  });
  it('brakes more strongly than coasting and never reverses the race', () => {
    expect(advanceCarSpeed(20,-1,1)).toBeLessThan(advanceCarSpeed(20,0,1));
    expect(advanceCarSpeed(1,-1,1)).toBe(0);expect(advanceCarSpeed(30,1,1)).toBe(32);
  });
  it('creates visible vehicle meshes and named animation parts', () => {
    const heli=createPlayerVehicle('helicopter'), jet=createPlayerVehicle('jet'), car=createPlayerVehicle('car');
    expect(heli.getObjectByName('main-rotor')).toBeTruthy();expect(heli.getObjectByName('tail-rotor')).toBeTruthy();
    expect(jet.getObjectByName('exhaust')).toBeTruthy();
    let wheels=0;car.traverse(o=>{if(o.name.startsWith('wheel-'))wheels++;});expect(wheels).toBe(4);
  });
});

describe('exploration lifecycle', () => {
  it('walks, pauses for dialogs, restores orbit, and completes a road race', () => {
    const win=new EventTarget(),doc=new EventTarget();let modal=false;
    Object.assign(doc,{querySelector:()=>modal?{}:null,hidden:false});
    vi.stubGlobal('window',win);vi.stubGlobal('document',doc);
    try {
      const camera=new PerspectiveCamera(35,1,1,20000);camera.position.set(100,200,100);
      const original=camera.position.clone();
      const controls={target:new Vector3(),enabled:true,update:vi.fn()} as unknown as MapControls;
      const scene=new Scene(), explore=new Explore(camera,controls,scene,Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement);
      const data={bbox:{south:28.96,west:80.17,north:28.968,east:80.178},roads:[],buildings:[]} as unknown as CityData;
      explore.start('walk',data);const start=camera.position.clone();explore.hold('KeyW',true);explore.update(.1);
      // Walking now accelerates smoothly: the first step covers less than the full-speed 0.2 m.
      expect(camera.position.distanceTo(start)).toBeGreaterThan(.08);expect(camera.position.distanceTo(start)).toBeLessThan(.2);expect(camera.position.y).toBeGreaterThanOrEqual(1.575);expect(camera.position.y).toBeLessThanOrEqual(1.65); // OVERHAUL PHASE 2: 1.60 m eye + bob
      modal=true;const paused=camera.position.clone();explore.update(.1);expect(camera.position.equals(paused)).toBe(true);
      modal=false;explore.stop();expect(camera.position.equals(original)).toBe(true);expect(controls.enabled).toBe(true);
      expect(camera.fov).toBe(35);expect(camera.near).toBe(1);
      const paths=[{road:{id:'road',cls:'residential',oneway:false,tunnel:false},pts:[[0,0],[0,-120]],heights:[0,0],dist:[0,120],length:120}] as RoadPath[];
      explore.start('race',data,paths);explore.hold('KeyW',true);
      for(let i=0;i<100;i++)explore.update(.1);
      expect(explore.status).toMatch(/Finished/);
      explore.stop();expect(scene.children[0].children).toHaveLength(0);
      explore.start('helicopter',data);explore.hold('KeyE',true);explore.update(.1);expect(explore.status).toContain('Helicopter');
      explore.dispose();expect(scene.children).toHaveLength(0);
    } finally {vi.unstubAllGlobals();}
  });
  it('walks beyond the starting snapshot and waits safely for unloaded sections', () => {
    vi.stubGlobal('window',new EventTarget());vi.stubGlobal('document',Object.assign(new EventTarget(),{querySelector:()=>null,hidden:false}));
    try {
      const camera=new PerspectiveCamera();
      const controls={target:new Vector3(),enabled:true,update:vi.fn()} as unknown as MapControls;
      const canvas=Object.assign(new EventTarget(),{setAttribute:vi.fn(),focus:vi.fn()}) as unknown as HTMLCanvasElement;
      const e=new Explore(camera,controls,new Scene(),canvas);
      const data={bbox:{south:28.96,west:80.17,north:28.968,east:80.178},buildings:[],roads:[]} as unknown as CityData;
      let readyLimit=-490;
      e.setWorldBoundary((x,z)=>Math.abs(x)<800&&Math.abs(z)<800,(_x,z)=>z>=readyLimit);
      e.start('walk',data);camera.position.set(0,1.7,-430);e.hold('KeyW',true);
      for(let i=0;i<400;i++)e.update(.1);
      expect(camera.position.z).toBeLessThan(-480);expect(camera.position.z).toBeGreaterThanOrEqual(-490.01);
      expect(e.status).toContain('Loading nearby');
      readyLimit=-800;
      for(let i=0;i<100;i++)e.update(.1);
      expect(camera.position.z).toBeLessThan(-500);
      e.dispose();
    } finally {vi.unstubAllGlobals();}
  });
  it('reports an unavailable road course without fabricating roads', () => {
    vi.stubGlobal('window',new EventTarget());vi.stubGlobal('document',Object.assign(new EventTarget(),{querySelector:()=>null,hidden:false}));
    try {
      const e=new Explore(new PerspectiveCamera(),{target:new Vector3(),enabled:true,update:vi.fn()} as unknown as MapControls,new Scene(),Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement);
      e.start('race',{bbox:{south:0,west:0,north:.01,east:.01},buildings:[],roads:[]} as unknown as CityData);
      e.update(.1);expect(e.status).toContain('No connected driving course');e.dispose();
    } finally {vi.unstubAllGlobals();}
  });
});

describe('player exploration integration', () => {
  function setup() {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { querySelector: () => null, hidden: false }));
    const camera = new PerspectiveCamera();
    const controls = { target: new Vector3(-100, 0, -100), enabled: true, update: vi.fn() } as unknown as MapControls;
    const scene = new Scene();
    const canvas = Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement;
    const explore = new Explore(camera, controls, scene, canvas);
    const data = { bbox: { south: 28.96, west: 80.17, north: 28.968, east: 80.178 }, roads: [], buildings: [] } as unknown as CityData;
    const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) explore.update(1 / 60); };
    return { explore, scene, data, run };
  }

  it('walks with proportional circular input, normalizes diagonals and stops on release or blur',()=>{
    const {explore,data,run}=setup();
    try{
      explore.start('walk',data);const start=explore.position!.clone();
      // Velocity ramps up smoothly, so one second covers ~90% of the full-speed distance.
      explore.setWalkJoystick(.5,0);run(1);
      expect(explore.position!.z-start.z).toBeCloseTo(-.9,1);
      const diagonal=explore.position!.clone();explore.setWalkJoystick(1,1);run(1);
      // Normalized diagonal at full pace, minus the ramp (velocity carries over from the previous leg).
      expect(explore.position!.distanceTo(diagonal)).toBeGreaterThan(1.7);expect(explore.position!.distanceTo(diagonal)).toBeLessThan(2);
      expect(explore.navigation!.course).toBeCloseTo(45);
      // Release glides a short way, then settles fully.
      explore.setWalkJoystick(0,0);const released=explore.position!.clone();run(.5);
      expect(explore.position!.distanceTo(released)).toBeGreaterThan(0);expect(explore.position!.distanceTo(released)).toBeLessThan(.35);
      const settled=explore.position!.clone();run(.5);
      expect(explore.position!.distanceTo(settled)).toBeCloseTo(0);expect(explore.navigation!.course).toBeNull();
      explore.setWalkJoystick(1,0);window.dispatchEvent(new Event('blur'));run(.5);
      expect(explore.position!.distanceTo(settled)).toBeCloseTo(0);
      explore.setWalkJoystick(1,0);explore.start('walk',data);const restarted=explore.position!.clone();run(.5);
      expect(explore.position!.distanceTo(restarted)).toBeCloseTo(0);
    }finally{explore.dispose();vi.unstubAllGlobals();}
  });

  it('starts in the cockpit and switches to outside without restarting the flight',()=>{
    const {explore,scene,data,run}=setup();
    try{
      explore.setHelicopterAirport(new Vector3(45,0,32),.4);explore.start('helicopter',data);
      const vehicle=scene.getObjectByName('player-helicopter')!;
      expect(explore.helicopterView).toBe('cockpit');expect(vehicle.visible).toBe(false);
      explore.hold('ArrowUp',true);run(3);explore.hold('ArrowUp',false);
      const before=explore.position!.clone();
      // Phase 7 pin re-baseline: camera cycle is now
      // cockpit -> passenger -> outside -> cockpit.
      explore.toggleHelicopterView();expect(explore.helicopterView).toBe('passenger');expect(vehicle.visible).toBe(false);
      explore.toggleHelicopterView();expect(explore.helicopterView).toBe('outside');expect(vehicle.visible).toBe(true);
      expect(explore.position!.equals(before)).toBe(true);expect(explore.mode).toBe('helicopter');
      explore.toggleHelicopterView();expect(explore.helicopterView).toBe('cockpit');expect(vehicle.visible).toBe(false);
      expect(explore.position!.equals(before)).toBe(true);
      explore.exit();expect(explore.mode).toBe('walk');expect(scene.getObjectByName('player-helicopter')).toBeUndefined();
    }finally{explore.dispose();vi.unstubAllGlobals();}
  });

  it('exits an airborne helicopter onto the ground at its travelled location', () => {
    const { explore, data, run }=setup();
    try {
      explore.setHelicopterAirport(new Vector3(150,0,150),0);
      explore.start('helicopter',data);explore.hold('ArrowUp',true);run(4);
      explore.setHelicopterCyclic(1,.5);run(3);
      const arrived=explore.position!.clone();expect(arrived.y).toBeGreaterThan(10);
      explore.exit();expect(explore.mode).toBe('walk');
      expect(explore.position!.x).toBeCloseTo(arrived.x);expect(explore.position!.z).toBeCloseTo(arrived.z);
      expect(explore.position!.y).toBeCloseTo(1.6); // Phase 2 eye height
      const foot=explore.position!.clone();run(.5);expect(explore.position!.distanceTo(foot)).toBeCloseTo(0);
    } finally {explore.dispose();vi.unstubAllGlobals();}
  });

  it('finds nearby clear ground when a building is directly below the helicopter', () => {
    const { explore, data, run }=setup();
    try {
      explore.setHelicopterAirport(new Vector3(30,0,30),0);explore.start('helicopter',data);
      explore.hold('ArrowUp',true);run(4);explore.hold('ArrowUp',false);
      const projection=new LocalProjection(data.bbox);
      data.buildings.push({id:'below',minHeight:0,height:5,polygon:[[[28,28],[32,28],[32,32],[28,32]].map(([x,z])=>projection.unproject(x,z))]} as CityData['buildings'][number]);
      explore.refreshWorld(data,[]);explore.exit();
      expect(explore.mode).toBe('walk');expect(explore.position!.y).toBe(1.6); // Phase 2 eye height
      const distance=Math.hypot(explore.position!.x-30,explore.position!.z-30);
      expect(distance).toBeGreaterThan(2);expect(distance).toBeLessThanOrEqual(6);
    } finally {explore.dispose();vi.unstubAllGlobals();}
  });

  it('spawns grounded at the configured airport, climbs with ArrowUp and accepts circular cyclic axes', () => {
    const { explore, data, run } = setup();
    try {
      const airport = new Vector3(45, 0, 32);
      explore.setHelicopterAirport(airport, 0);
      explore.start('helicopter', data);
      const start = explore.position!.clone();
      expect(start.x).toBe(45); expect(start.z).toBe(32);
      expect(start.y).toBeGreaterThan(1); expect(start.y).toBeLessThan(2);
      expect(explore.status).toContain('Ready for takeoff');
      run(2);
      expect(explore.position!.distanceTo(start)).toBeCloseTo(0);
      explore.hold('ArrowUp', true); run(3); explore.hold('ArrowUp', false);
      expect(explore.position!.y).toBeGreaterThan(start.y + 5);
      const lifted = explore.position!.clone();
      explore.setHelicopterCyclic(1, .5); run(3);
      expect(explore.position!.z).toBeLessThan(lifted.z - 3);
      expect(explore.position!.x).toBeGreaterThan(lifted.x + 1);
      expect(explore.helicopterCrash).toBeNull();
      explore.setHelicopterCyclic(0, 0); run(4);
      const altitude = explore.position!.y;
      explore.hold('ArrowDown', true); run(1); explore.hold('ArrowDown', false);
      expect(explore.position!.y).toBeLessThan(altitude - 1);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('reports a swept building collision and restarting returns to the airport with cleared input and crash', () => {
    const { explore, data, run } = setup();
    try {
      const projection = new LocalProjection(data.bbox);
      data.buildings.push({ id: 'hangar', minHeight: 0, height: 200,
        polygon: [[[-10, -12], [10, -12], [10, -2], [-10, -2]].map(([x, z]) => projection.unproject(x, z))] } as CityData['buildings'][number]);
      explore.setHelicopterAirport(new Vector3(0, 0, 30), 0);
      explore.start('helicopter', data);
      const start = explore.position!.clone();
      explore.hold('ArrowUp', true); run(3); explore.hold('ArrowUp', false);
      explore.setHelicopterCyclic(1, 0); run(8);
      // Round 67 re-baseline: the rotor disc now strikes first
      // (blade-radius probes), so the crash reason names it.
      expect(explore.helicopterCrash).toBe('Rotor strike');
      expect(explore.status).toContain('Helicopter crashed');
      // The body stops outside the collision footprint instead of passing through it.
      expect(explore.position!.z).toBeGreaterThan(-2);
      const impact = explore.position!.clone();
      explore.hold('ArrowUp', true); run(1);
      expect(explore.position!.distanceTo(impact)).toBe(0);
      explore.start('helicopter', data);
      expect(explore.helicopterCrash).toBeNull();
      expect(explore.position!.distanceTo(start)).toBeCloseTo(0);
      run(3);
      expect(explore.position!.distanceTo(start)).toBeCloseTo(0);
      expect(explore.status).toContain('Ready for takeoff');
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('holds at an unloaded area and continues flying when that area becomes available', () => {
    const { explore, data, run } = setup();
    try {
      let ready = false;
      explore.setWorldBoundary(() => true, (_x, z) => z >= -4 || ready);
      explore.setHelicopterAirport(new Vector3(0, 0, 10), 0);
      explore.start('helicopter', data);
      explore.hold('ArrowUp', true); run(3); explore.hold('ArrowUp', false);
      explore.setHelicopterCyclic(1, 0); run(6);
      expect(explore.position!.z).toBeGreaterThanOrEqual(-4);
      expect(explore.status).toContain('Loading nearby world');
      expect(explore.helicopterCrash).toBeNull();
      ready = true; run(3);
      expect(explore.position!.z).toBeLessThan(-8);
      expect(explore.helicopterCrash).toBeNull();
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('lands softly on a flat building rooftop without crashing', () => {
    const { explore, data, run } = setup();
    try {
      const projection = new LocalProjection(data.bbox);
      data.buildings.push({ id: 'pad', minHeight: 0, height: 10,
        polygon: [[[-10, -10], [10, -10], [10, 10], [-10, 10]].map(([x, z]) => projection.unproject(x, z))] } as CityData['buildings'][number]);
      explore.setHelicopterAirport(new Vector3(0, 0, 0), 0);
      explore.start('helicopter', data);
      // Begin above the roof: a helicopter inside the building footprint must
      // collide with the building rather than fly through it from below.
      explore.position!.y = 12;
      run(2);
      expect(explore.helicopterCrash).toBeNull();
      expect(explore.position!.y).toBeGreaterThan(11);
      expect(explore.position!.y).toBeLessThan(12.5);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('wades/swims rivers (round 76), crosses dry on a bridge, and ignores ground lamps below flyovers', () => {
    const { explore, data, run } = setup();
    try {
      const projection = new LocalProjection(data.bbox);
      const waterArea = { id: 'river', kind: 'water', polygon: [[[-20, -25], [20, -25], [20, -15], [-20, -15]].map(([x, z]) => projection.unproject(x, z))] } as CityData['areas'][number];
      const world = { ...data, areas: [waterArea], waterways: [] } as CityData;
      explore.start('walk', world, [], { position: new Vector3(0, 1.7, -12), yaw: 0 });
      explore.hold('KeyW', true); run(4);
      // Merge integration: round-76 swim supersedes main's river wall —
      // the player enters the water instead of stopping at the bank.
      expect(explore.position!.z).toBeLessThan(-15.1);
      expect(explore.waterMode).not.toBe('dry');

      const bridge = [{ road: { id: 'br', cls: 'primary', width: 8, lanes: 2, oneway: false, bridge: true, tunnel: false }, pts: [[0, -5], [0, -35]], heights: [9, 9], dist: [0, 30], length: 30 }] as RoadPath[];
      explore.setExtraColliders([{ height: 6, ring: [new Vector2(-1, -21), new Vector2(1, -21), new Vector2(1, -19), new Vector2(-1, -19)] }]);
      explore.start('walk', world, bridge, { position: new Vector3(0, 10.7, -12), yaw: 0 });
      explore.hold('KeyW', true); run(7);
      expect(explore.position!.z).toBeLessThan(-24);
      expect(explore.position!.y).toBeGreaterThan(9.5);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });
});
