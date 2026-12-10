import * as THREE from 'three';
import type { CityData } from '../data/types';
import { bboxSizeMeters, LocalProjection } from '../geo/projection';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { RoadPath } from './roads';
import { createPlayerVehicle } from './playerVehicles';
import { moveWalking } from './walkCollision';
import { movementNavigation } from './navigation';
import { FlightMotion } from './playerMotion';
import { createHelicopterCockpit, updateHelicopterCockpit } from './helicopterCockpit';
import { HelicopterPhysics } from './helicopterPhysics';
import { RidePhysics, type RideKind } from './ridePhysics';
import { createRideVehicle } from './rideVehicles';
import { CarPhysics } from './carPhysics';
import { buildRaceRoute } from './raceRoute';
import { createWalker, animateWalker } from './walker';
import { createCharacterBody, charactersReady, type CharacterBody, type ClothingPart, type ClothingTint } from './humanModel';
import { createPradipBody, pradipReady, pradipFailed } from './pradipCharacter';
import type { PlayerCharacter } from './characterModels';
import { findWalkSpawn, type WalkSpawn } from './walkSpawn';
import { clipCityToBBox } from '../data/clip';
import { smoothTurnRate, smoothWalkVelocity, stridePhaseAdvance, WALK } from './motion';
import { buildRoads } from './roads';

export type ExploreMode = 'map' | 'walk' | 'fly' | 'helicopter' | 'jet' | 'race' | 'tuktuk' | 'bike';

/** Player vehicles and a road-following race; procedural models are gameplay objects. */
export class Explore {
  mode: ExploreMode = 'map';
  status = '';
  private keys = new Set<string>();
  private saved: { position: THREE.Vector3; target: THREE.Vector3; near: number; fov: number } | null = null;
  private yaw = 0;
  private pitch = 0;
  private halfX = 200;
  private halfZ = 200;
  private objects = new THREE.Group();
  private vehicle: THREE.Group | null = null;
  private flight: FlightMotion | null = null;
  private helicopter: HelicopterPhysics | null = null;
  helicopterView: 'cockpit' | 'outside' = 'cockpit';
  private cockpit: THREE.Group | null = null;
  private cyclic = { forward: 0, lateral: 0 };
  private walkAxes = {forward:0,lateral:0};
  private airport: { position: THREE.Vector3; yaw: number; runwayLength: number; runwayWidth: number } | null = null;
  get helicopterCrash(): string | null { return this.helicopter?.crashed ? this.helicopter.crashReason : null; }
  setHelicopterAirport(position: THREE.Vector3, yaw: number, runwayLength=0, runwayWidth=30) { this.airport={position:position.clone(),yaw,runwayLength,runwayWidth}; }
  setHelicopterCyclic(forward:number,lateral:number) { this.cyclic={forward,lateral}; }
  setWalkJoystick(forward:number,lateral:number) {
    this.walkAxes={forward:Number.isFinite(forward)?THREE.MathUtils.clamp(forward,-1,1):0,lateral:Number.isFinite(lateral)?THREE.MathUtils.clamp(lateral,-1,1):0};
  }
  private route: THREE.Vector3[] = [];
  private distances: number[] = [];
  private progress = 0;
  private car: CarPhysics | null = null;
  private ride: RidePhysics | null = null;
  private rideAxes={forward:0,lateral:0};
  /** View offsets for orbiting around the ridden vehicle; they never affect steering. */
  private rideCameraYaw = 0;
  private rideCameraHeight = 0;
  setRideJoystick(forward:number,lateral:number){this.rideAxes={forward:THREE.MathUtils.clamp(Number.isFinite(forward)?forward:0,-1,1),lateral:THREE.MathUtils.clamp(Number.isFinite(lateral)?lateral:0,-1,1)};}
  private checkpointIndex = 0;
  private raceStarted = false;
  private roadSegments: { a: THREE.Vector3; b: THREE.Vector3; width: number; isBridge: boolean; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private roadCells = new Map<string, number[]>();
  private elapsed = 0;
  private finished = false;
  private crashed = false;
  private footprints: { ring: THREE.Vector2[]; height: number; minHeight: number; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private buildingFootprintCount = 0;
  private footprintCells = new Map<string, number[]>();
  private waterPolygons: { ring: THREE.Vector2[]; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private waterPolyCells = new Map<string, number[]>();
  private waterSegments: { ax: number; az: number; bx: number; bz: number; halfWidth: number; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private waterSegCells = new Map<string, number[]>();
  private abort = new AbortController();
  private canvas: HTMLCanvasElement;
  private walkPhase = 0;
  private walkVelocity = new THREE.Vector3();
  private walkSmooth = {x:0,z:0}; // smoothed human velocity (motion.ts WALK)
  private walkTurnRate = 0;
  private walker: THREE.Group | null = null;
  private walkerBody: CharacterBody | null = null;
  /** Player customisation (Settings panel): which cast
   * member the player is, and clothing tints. Applied at
   * walk start, on the model-load swap, and live through
   * the setters below. */
  playerModel: PlayerCharacter = 'pradip';
  playerTint: Required<ClothingTint> = { top: null, trousers: null };
  private walkEye: THREE.Vector3 | null = null;
  private walkGroundY = 0;
  private walkView: 'third' | 'first' = 'first';
  private walkSnap = false;
  private walkerBlend = 0;
  private dynamicCollision:((x:number,z:number,radius:number)=>boolean)|null=null;
  private dynamicResolve:((x:number,z:number,radius:number)=>{hit:boolean;nx:number;nz:number;depth:number})|null=null;
  setDynamicCollision(
    check:(x:number,z:number,radius:number)=>boolean,
    resolve?:(x:number,z:number,radius:number)=>{hit:boolean;nx:number;nz:number;depth:number},
  ){this.dynamicCollision=check;this.dynamicResolve=resolve??null;}
  private extraColliders: { ring: THREE.Vector2[]; height: number; minHeight?: number }[] = [];
  onExit?: () => void;
  private worldInside: ((x:number,z:number)=>boolean) | null = null;
  private worldReady: ((x:number,z:number)=>boolean) | null = null;
  private waitingForWorld = false;
  private latestWorld: CityData | null = null;
  private latestPaths: RoadPath[] = [];

  get position(): THREE.Vector3 | null {
    return this.mode==='map'?null:this.ride?.position??this.car?.position??this.helicopter?.position??this.flight?.position??(this.mode==='walk'?this.walkEye:null)??this.camera.position;
  }

  get navigation(): {heading:number;course:number|null}|null {
    if(this.helicopter)return movementNavigation(this.helicopter.yaw,this.helicopter.velocity.x,this.helicopter.velocity.z);
    if(this.ride)return movementNavigation(this.ride.yaw,this.ride.velocity.x,this.ride.velocity.z);
    if(this.car)return movementNavigation(this.car.yaw,this.car.velocity.x,this.car.velocity.z);
    if(this.flight){const speed=this.crashed?0:this.flight.speed*Math.cos(this.flight.pitch);return movementNavigation(this.flight.yaw,-Math.sin(this.flight.yaw)*speed,-Math.cos(this.flight.yaw)*speed);}
    if(this.mode==='walk')return movementNavigation(this.yaw,this.walkVelocity.x,this.walkVelocity.z);
    return null;
  }

  setWorldBoundary(inside:(x:number,z:number)=>boolean, ready?:(x:number,z:number)=>boolean) {
    this.worldInside=inside;this.worldReady=ready??null;
  }

  private makeCollider(ring: THREE.Vector2[], height: number, minHeight = 0) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of ring) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minZ) minZ = p.y; if (p.y > maxZ) maxZ = p.y;
    }
    return { ring, height, minHeight, minX, maxX, minZ, maxZ };
  }

  refreshWorld(data:CityData,paths:RoadPath[]) {
    this.latestWorld=data;this.latestPaths=paths;
    const proj=new LocalProjection(data.bbox);
    this.footprints=(data.buildings??[]).filter(b=>!b.isPart&&b.minHeight<2).map(b=>this.makeCollider(b.polygon[0].map(p=>new THREE.Vector2(...proj.project(p))),b.height,b.minHeight??0));
    this.buildingFootprintCount=this.footprints.length;
    for(const extra of this.extraColliders)this.footprints.push(this.makeCollider(extra.ring,extra.height,extra.minHeight??0));
    this.indexFootprints();

    this.waterPolygons=[];this.waterPolyCells.clear();
    for(const area of data.areas??[]){
      if(area.kind!=='water'||!area.polygon?.[0]?.length)continue;
      const ring=area.polygon[0].map(p=>new THREE.Vector2(...proj.project(p)));
      let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
      for(const p of ring){if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x;if(p.y<minZ)minZ=p.y;if(p.y>maxZ)maxZ=p.y;}
      const idx=this.waterPolygons.length;
      this.waterPolygons.push({ring,minX,maxX,minZ,maxZ});
      for(let x=Math.floor(minX/40);x<=Math.floor(maxX/40);x++)
        for(let z=Math.floor(minZ/40);z<=Math.floor(maxZ/40);z++){
          const key=`${x}:${z}`,cell=this.waterPolyCells.get(key)??[];cell.push(idx);this.waterPolyCells.set(key,cell);
        }
    }

    this.waterSegments=[];this.waterSegCells.clear();
    for(const w of data.waterways??[]){
      if(!w.line||w.line.length<2)continue;
      const halfWidth=Math.max(0.5,(w.width||4)/2);
      const pts=w.line.map(p=>proj.project(p));
      for(let i=1;i<pts.length;i++){
        const [ax,az]=pts[i-1],[bx,bz]=pts[i];
        const minX=Math.min(ax,bx)-halfWidth,maxX=Math.max(ax,bx)+halfWidth;
        const minZ=Math.min(az,bz)-halfWidth,maxZ=Math.max(az,bz)+halfWidth;
        const idx=this.waterSegments.length;
        this.waterSegments.push({ax,az,bx,bz,halfWidth,minX,maxX,minZ,maxZ});
        for(let x=Math.floor(minX/40);x<=Math.floor(maxX/40);x++)
          for(let z=Math.floor(minZ/40);z<=Math.floor(maxZ/40);z++){
            const key=`${x}:${z}`,cell=this.waterSegCells.get(key)??[];cell.push(idx);this.waterSegCells.set(key,cell);
          }
      }
    }

    this.roadSegments=[];this.roadCells.clear();
    for(const p of paths){
      if(p.road.cls==='path'||p.road.tunnel)continue;
      const isBridge=!!p.road.bridge||p.heights.some(h=>h>0.8);
      const width=p.road.width||6;
      for(let i=1;i<p.pts.length;i++){
        const a=new THREE.Vector3(p.pts[i-1][0],p.heights[i-1]??0,p.pts[i-1][1]);
        const b=new THREE.Vector3(p.pts[i][0],p.heights[i]??0,p.pts[i][1]);
        const pad=width/2+2;
        const minX=Math.min(a.x,b.x)-pad,maxX=Math.max(a.x,b.x)+pad;
        const minZ=Math.min(a.z,b.z)-pad,maxZ=Math.max(a.z,b.z)+pad;
        const idx=this.roadSegments.length;
        this.roadSegments.push({a,b,width,isBridge,minX,maxX,minZ,maxZ});
        for(let x=Math.floor(minX/40);x<=Math.floor(maxX/40);x++)
          for(let z=Math.floor(minZ/40);z<=Math.floor(maxZ/40);z++){
            const key=`${x}:${z}`,cell=this.roadCells.get(key)??[];cell.push(idx);this.roadCells.set(key,cell);
          }
      }
    }
  }

  private indexFootprints() {
    this.footprintCells.clear();
    this.footprints.forEach(({minX,maxX,minZ,maxZ},i)=>{
      for(let x=Math.floor(minX/40);x<=Math.floor(maxX/40);x++)
        for(let z=Math.floor(minZ/40);z<=Math.floor(maxZ/40);z++){
          const key=`${x}:${z}`,cell=this.footprintCells.get(key)??[];cell.push(i);this.footprintCells.set(key,cell);
        }
    });
  }

  /** Barriers that are not buildings (park walls, fences). They persist across world refreshes and merge into the collision index every time. */
  setExtraColliders(list: { ring: THREE.Vector2[]; height: number; minHeight?: number }[]) {
    this.footprints.length = this.buildingFootprintCount;
    this.extraColliders = list;
    for (const extra of list) this.footprints.push(this.makeCollider(extra.ring, extra.height, extra.minHeight ?? 0));
    this.indexFootprints();
  }

  constructor(private camera: THREE.PerspectiveCamera, private controls: MapControls, private scene: THREE.Scene, canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '3D city. In walk mode hold the right mouse button and drag to look around, use WASD to walk, Escape to exit.');
    const options = { signal: this.abort.signal };
    const editable = () => document.activeElement?.matches('input, textarea, select, [contenteditable="true"]') || !!document.querySelector('dialog[open]');
    document.addEventListener('pointerlockchange', () => {
      // The browser consumes the first Escape pressed in
      // pointer lock and only releases the lock: the page
      // never receives that keydown. Treat losing the lock
      // in walk mode as the exit the user asked for, so a
      // single Escape always leaves the mode and the cursor
      // comes back with the overview, never mid-mode.
      if (this.mode === 'walk' && document.pointerLockElement !== canvas) { this.exit(); this.onExit?.(); }
    }, options);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        // A native dialog handles its own Escape (close or
        // cancel). Otherwise Escape always leaves the mode,
        // even when focus sits in a search box or panel:
        // focus must never trap the player in a mode.
        if (document.querySelector('dialog[open]')) return;
        if (this.mode !== 'map') { this.exit(); this.onExit?.(); }
        return;
      }
      if (this.mode === 'map' || editable()) return;
      if(e.code==='KeyC'&&this.helicopter){e.preventDefault();if(!e.repeat)this.toggleHelicopterView();return;}
      if(e.code==='KeyC'&&this.mode==='walk'){e.preventDefault();if(!e.repeat){this.walkView=this.walkView==='third'?'first':'third';this.walkSnap=true;}return;}
      if (['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','KeyR','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space'].includes(e.code)) { e.preventDefault(); this.keys.add(e.code); }
    }, options);
    window.addEventListener('keyup', e => this.keys.delete(e.code), options);
    window.addEventListener('blur', () => {this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkSmooth={x:0,z:0};this.walkTurnRate=0;}, options);
    document.addEventListener('visibilitychange', () => {this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkSmooth={x:0,z:0};this.walkTurnRate=0;}, options);
    let drag: { x: number; y: number } | null = null;
    let orbitDrag: { id: number; x: number; y: number } | null = null;
    window.addEventListener('contextmenu', e => {
      if (this.mode === 'walk' || this.mode === 'race' || this.mode === 'bike' || this.mode === 'tuktuk') e.preventDefault();
    }, { ...options, capture: true });
    // Listen at window capture so drag input still reaches the camera when a
    // transparent HUD/control layer sits above the WebGL canvas. Right-drag
    // works directly; Ctrl + left-drag is the single-button alternative.
    window.addEventListener('pointerdown', e => {
      const onHud = !!(e.target as Element | null)?.closest?.('button, a, input, select, textarea, label, dialog');
      if (this.mode === 'walk' && e.button === 2) {
        drag = { x: e.clientX, y: e.clientY };
        e.preventDefault();
      }
      else if ((this.mode === 'race' || this.mode === 'bike' || this.mode === 'tuktuk') && !onHud && (e.button === 2 || e.button === 0)) {
        // Plain left-drag orbits the ride camera too: drag right to look
        // around the taxi, back over the shoulder, or from the front.
        orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.preventDefault();
      }
    }, { ...options, capture: true });
    window.addEventListener('pointermove', e => {
      if (orbitDrag?.id === e.pointerId) {
        this.rideCameraYaw = THREE.MathUtils.euclideanModulo(this.rideCameraYaw + (e.clientX - orbitDrag.x) * .008 + Math.PI, Math.PI * 2) - Math.PI;
        this.rideCameraHeight = THREE.MathUtils.clamp(this.rideCameraHeight - (e.clientY - orbitDrag.y) * .035, -2, 8);
        orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.preventDefault();
        return;
      }
      if (!(e.buttons & 2)) { drag = null; return; }
      if (!drag || this.mode !== 'walk') return;
      this.yaw -= (e.clientX - drag.x) * .004;
      this.pitch = THREE.MathUtils.clamp(this.pitch - (e.clientY - drag.y) * .004, -1.2, 1.2);
      drag = { x: e.clientX, y: e.clientY };
    }, { ...options, capture: true });
    window.addEventListener('pointerup', () => { drag = null; orbitDrag = null; }, { ...options, capture: true });
    window.addEventListener('pointercancel', () => { drag = null; orbitDrag = null; }, { ...options, capture: true });
    this.scene.add(this.objects);
  }

  hold(code: string, pressed: boolean) { if (pressed) this.keys.add(code); else this.keys.delete(code); }

  start(mode: Exclude<ExploreMode, 'map'>, data: CityData, paths: RoadPath[] = [], walkAt?: WalkSpawn, preferredWalkLocation?: { x: number; z: number }) {
    const entry = this.position?.clone() ?? this.controls.target.clone();
    this.stop();
    this.saved = { position: this.camera.position.clone(), target: this.controls.target.clone(), near: this.camera.near, fov: this.camera.fov };
    this.mode = mode === 'fly' ? 'helicopter' : mode;
    this.controls.enabled = false;
    const size = bboxSizeMeters(data.bbox);
    this.halfX = size.width / 2; this.halfZ = size.depth / 2;
    const proj = new LocalProjection(data.bbox);
    this.refreshWorld(data,paths);
    this.yaw = 0; this.pitch = 0; this.elapsed = 0; this.finished = false; this.crashed = false;
    this.rideCameraYaw = 0; this.rideCameraHeight = 0;
    this.progress = 0; this.checkpointIndex=0; this.raceStarted=false;this.waitingForWorld=false;

    this.camera.near = .15; this.camera.fov = 65; this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 1.7, 0);
    if (this.mode === 'walk') {
      // Prefer the same clipped paths as the renderer. Never spawn on raw regional roads.
      let groundPaths = paths;
      if (!groundPaths.length && data.roads.length) {
        const built = buildRoads(clipCityToBBox(data).roads, [], proj);
        groundPaths = built.paths;
        built.group.traverse(o => { const m=o as THREE.Mesh; m.geometry?.dispose(); if(m.material) (Array.isArray(m.material)?m.material:[m.material]).forEach(v=>v.dispose()); });
      }
      const preferred = preferredWalkLocation ?? (this.worldInside ? { x: entry.x, z: entry.z } : { x: 0, z: 0 });
      const within = this.worldInside
        ? (x: number, z: number) => this.worldInside!(x, z) && (!this.worldReady || this.worldReady(x, z))
        : undefined;
      const findSpawn = (near: { x: number; z: number }) => findWalkSpawn(
        groundPaths,
        this.halfX,
        this.halfZ,
        (x, z) => this.blocked(x, z, 1.7, .32),
        near,
        within,
      );
      const spawn = walkAt ?? findSpawn(preferred);
      if (spawn) { this.camera.position.copy(spawn.position); this.yaw=spawn.yaw; }
      else if (preferredWalkLocation || this.blocked(0,0)) {
        // No safe street: fail visibly rather than leaving the player inside a building.
        this.stop(); this.status='No clear walking street here. Select another area.'; return;
      }
      this.pitch=-.06; this.walkPhase=0;
      this.walkGroundY=Math.max(0,this.camera.position.y-1.7);
      this.walkEye=this.camera.position.clone();
      // Use the rigged character (or the static Pradip scan) when
      // available; the procedural walker is replaced if the
      // background model load finishes during a walk.
      const body = this.buildPlayerBody();
      if (body) { this.walkerBody = body; this.walker = body.root; }
      else this.walker=createWalker();
      this.objects.add(this.walker);
      this.walkView='first'; this.walkSnap=true; this.walkerBlend=0;
    }
    if (this.mode === 'race') {
      let startIndex:number|undefined;
      if(this.worldInside){
        let best=Infinity;
        paths.forEach((p,i)=>{if(p.road.cls==='path'||p.road.tunnel)return;for(const point of p.pts){const d=(point[0]-entry.x)**2+(point[1]-entry.z)**2;if(d<best){best=d;startIndex=i;}}});
      }
      this.route = buildRaceRoute(paths,startIndex);
      this.distances = [0];
      for (let i=1; i<this.route.length; i++) this.distances.push(this.distances[i-1]+this.route[i].distanceTo(this.route[i-1]));
      if (this.route.length < 2) { this.stop(); this.status = 'No connected driving course here. Choose an area with roads.'; return; }
      this.vehicle = createPlayerVehicle('car');
      this.objects.add(this.vehicle);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(this.route.map(p => p.clone().add(new THREE.Vector3(0,.08,0)))), new THREE.LineBasicMaterial({ color: '#b1a4ff', transparent:true, opacity:.65 }));
      this.objects.add(line);
      for (let d=80; d < this.routeLength + 79; d+=80) {
        const point=this.routePoint(Math.min(d,this.routeLength));
        const gate=new THREE.Mesh(new THREE.TorusGeometry(4.5,.12,6,32),new THREE.MeshBasicMaterial({color:'#9cf6be',transparent:true,opacity:.8}));
        gate.position.copy(point.position).add(new THREE.Vector3(0,3,0));
        gate.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),point.tangent);
        gate.userData.checkpoint=Math.min(d,this.routeLength);
        this.objects.add(gate);
      }
      this.car=new CarPhysics();
      // Keep the car clear of the clipped map edge so the boundary collider cannot trap it.
      let first=this.routePoint(Math.min(8,this.routeLength*.1));
      for(let d=8;d<Math.min(65,this.routeLength);d+=2){
        const candidate=this.routePoint(d);
        if(Math.abs(candidate.position.x)<this.halfX-4 && Math.abs(candidate.position.z)<this.halfZ-4 && !this.blocked(candidate.position.x,candidate.position.z)) { first=candidate;break; }
      }
      this.car.position.copy(first.position);
      this.car.yaw=Math.atan2(-first.tangent.x,-first.tangent.z);
      this.updateCar(0,0,0,false,true);
    } else if(this.mode==='tuktuk'||this.mode==='bike'){
      const kind=this.mode;
      const roads=paths.filter(p=>p.road.cls!=='path'&&!p.road.bridge&&!p.road.tunnel);
      const spawn=findWalkSpawn(roads,this.halfX,this.halfZ,(x,z)=>this.blocked(x,z,1.7,kind==='tuktuk'?.9:.46),{x:entry.x,z:entry.z},(x,z)=>(!this.worldInside||this.worldInside(x,z))&&(!this.worldReady||this.worldReady(x,z)),(x,z,yaw)=>{
        const front=kind==='tuktuk'?.7:.68,radius=kind==='tuktuk'?.88:.43;
        return [0,front,-front].every(offset=>{
          const px=x-Math.sin(yaw)*offset,pz=z-Math.cos(yaw)*offset;
          return (!this.worldInside||this.worldInside(px,pz))&&(!this.worldReady||this.worldReady(px,pz))&&!this.blocked(px,pz,1.7,radius);
        });
      });
      if(!spawn){this.stop();this.status='No clear road nearby. Travel to a mapped street to ride.';return;}
      this.ride=new RidePhysics(kind);this.ride.position.copy(spawn.position).add(new THREE.Vector3(0,-1.67,0));this.ride.yaw=spawn.yaw;
      this.vehicle=createRideVehicle(kind);this.objects.add(this.vehicle);this.updateRide(0,true);
    } else if (this.mode === 'helicopter') {
      this.vehicle=createPlayerVehicle('helicopter'); this.objects.add(this.vehicle);
      this.helicopterView='cockpit';this.cockpit=createHelicopterCockpit();this.objects.add(this.cockpit);
      const clearance=-new THREE.Box3().setFromObject(this.vehicle).min.y+.05;
      this.helicopter=new HelicopterPhysics(clearance);
      const startPoint=this.airport?.position??entry;
      // If helicopter mode starts inside a building footprint, place the
      // aircraft on the roof instead of spawning inside and colliding at once.
      const startRoof=this.helicopterSurfaceHeight(startPoint.x,startPoint.z,1000,clearance);
      this.helicopter.position.copy(startPoint).setY(startRoof+clearance);
      this.helicopter.yaw=this.airport?.yaw??0;
      if(this.airport?.runwayLength){
        const runway=new THREE.Group();runway.position.copy(this.airport.position).setY(.025);runway.rotation.y=this.airport.yaw;
        const strip=new THREE.Mesh(new THREE.BoxGeometry(this.airport.runwayWidth,.03,this.airport.runwayLength),new THREE.MeshStandardMaterial({color:'#9a8b6c',roughness:1}));runway.add(strip);
        for(let z=-this.airport.runwayLength/2+20;z<this.airport.runwayLength/2;z+=35){
          const mark=new THREE.Mesh(new THREE.BoxGeometry(.7,.02,12),new THREE.MeshBasicMaterial({color:'#e6ddc4'}));mark.position.set(0,.035,z);runway.add(mark);
        }
        this.objects.add(runway);
      }
      // Gameplay pad marks a verified airport spawn; it is not surveyed infrastructure.
      const pad=new THREE.Mesh(new THREE.CylinderGeometry(7,7,.08,48),new THREE.MeshStandardMaterial({color:'#52676a',roughness:1}));
      pad.position.copy(this.helicopter.position).setY(.05);this.objects.add(pad);
      const ring=new THREE.Mesh(new THREE.TorusGeometry(5.5,.13,6,48),new THREE.MeshBasicMaterial({color:'#f4e6a5'}));
      ring.rotation.x=-Math.PI/2;ring.position.copy(pad.position).setY(.11);this.objects.add(ring);
      this.updateHelicopter(0,true);
    } else if (this.mode !== 'walk') {
      const kind=this.mode==='jet'?'jet':'helicopter';
      this.flight=new FlightMotion(kind);
      this.flight.position.set(this.worldInside?entry.x:0, Math.max(70,...data.buildings.map(b=>b.height+30)),this.worldInside?entry.z:0);
      this.vehicle=createPlayerVehicle(kind); this.objects.add(this.vehicle);
      this.updateAircraft(0,0,0,0,0,false,true);
    } else this.update(0);
  }

  private get routeLength() { return this.distances[this.distances.length-1] ?? 0; }
  private routePoint(d: number) {
    let i=1; while(i<this.distances.length-1 && this.distances[i]<d) i++;
    const a=this.route[i-1], b=this.route[i];
    const t=THREE.MathUtils.clamp((d-this.distances[i-1])/(this.distances[i]-this.distances[i-1]||1),0,1);
    return {position:a.clone().lerp(b,t),tangent:b.clone().sub(a).normalize()};
  }

  private polygonResolve(ring: THREE.Vector2[], x: number, z: number, radius: number): { hit: boolean; nx: number; nz: number; depth: number } {
    let inside = false;
    let bestDistSq = Infinity, bestCx = x, bestCz = z;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > z) !== (b.y > z) && x < (b.x - a.x) * (z - a.y) / (b.y - a.y) + a.x) inside = !inside;
      const dx = b.x - a.x, dz = b.y - a.y;
      const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const cx = a.x + dx * t, cz = a.y + dz * t;
      const dSq = (x - cx) ** 2 + (z - cz) ** 2;
      if (dSq < bestDistSq) { bestDistSq = dSq; bestCx = cx; bestCz = cz; }
    }
    if (!inside && bestDistSq > radius * radius) return { hit: false, nx: 0, nz: 0, depth: 0 };
    const dist = Math.sqrt(bestDistSq);
    if (inside) {
      const nx = dist > 1e-6 ? (bestCx - x) / dist : 0;
      const nz = dist > 1e-6 ? (bestCz - z) / dist : 1;
      return { hit: true, nx, nz, depth: dist + radius };
    }
    const nx = dist > 1e-6 ? (x - bestCx) / dist : 0;
    const nz = dist > 1e-6 ? (z - bestCz) / dist : 1;
    return { hit: true, nx, nz, depth: radius - dist };
  }

  private probeCircle(x: number, z: number, y = 1.7, radius = 0, minY = 0, checkWater = true): { hit: boolean; nx: number; nz: number; depth: number } {
    let bestHit = false, bestDepth = -1, bestNx = 0, bestNz = 0;
    const consider = (res: { hit: boolean; nx: number; nz: number; depth: number }) => {
      if (!res.hit) return;
      bestHit = true;
      if (res.depth > bestDepth) { bestDepth = res.depth; bestNx = res.nx; bestNz = res.nz; }
    };
    if (radius > 0) {
      if (this.dynamicResolve) consider(this.dynamicResolve(x, z, radius));
      else if (this.dynamicCollision?.(x, z, radius)) consider({ hit: true, nx: 0, nz: 0, depth: 0.05 });
    }
    const indices = new Set<number>();
    for (let cx = Math.floor((x - radius) / 40); cx <= Math.floor((x + radius) / 40); cx++)
      for (let cz = Math.floor((z - radius) / 40); cz <= Math.floor((z + radius) / 40); cz++)
        for (const index of this.footprintCells.get(`${cx}:${cz}`) ?? []) indices.add(index);
    for (const index of indices) {
      const c = this.footprints[index];
      if (radius > 0 ? (c.height < Math.max(0.2, minY + 0.35) || c.minHeight > y) : (y > c.height + 1 || y < c.minHeight)) continue;
      if (x + radius < c.minX || x - radius > c.maxX || z + radius < c.minZ || z - radius > c.maxZ) continue;
      consider(this.polygonResolve(c.ring, x, z, radius));
    }
    if (checkWater && radius > 0 && minY < 1.0 && (this.waterPolygons.length || this.waterSegments.length)) {
      const road = this.roadSurfaceAt(x, z, minY);
      const onBridge = road.isBridge && road.distance < road.width / 2 + 0.5;
      if (!onBridge) {
        const wPoly = new Set<number>();
        for (let cx = Math.floor((x - radius) / 40); cx <= Math.floor((x + radius) / 40); cx++)
          for (let cz = Math.floor((z - radius) / 40); cz <= Math.floor((z + radius) / 40); cz++)
            for (const index of this.waterPolyCells.get(`${cx}:${cz}`) ?? []) wPoly.add(index);
        for (const index of wPoly) {
          const wp = this.waterPolygons[index];
          if (x + radius < wp.minX || x - radius > wp.maxX || z + radius < wp.minZ || z - radius > wp.maxZ) continue;
          consider(this.polygonResolve(wp.ring, x, z, radius));
        }
        const wSeg = new Set<number>();
        for (let cx = Math.floor((x - radius) / 40); cx <= Math.floor((x + radius) / 40); cx++)
          for (let cz = Math.floor((z - radius) / 40); cz <= Math.floor((z + radius) / 40); cz++)
            for (const index of this.waterSegCells.get(`${cx}:${cz}`) ?? []) wSeg.add(index);
        for (const index of wSeg) {
          const ws = this.waterSegments[index];
          if (x + radius < ws.minX || x - radius > ws.maxX || z + radius < ws.minZ || z - radius > ws.maxZ) continue;
          const dx = ws.bx - ws.ax, dz = ws.bz - ws.az;
          const t = THREE.MathUtils.clamp(((x - ws.ax) * dx + (z - ws.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          const px = x - ws.ax - dx * t, pz = z - ws.az - dz * t;
          const dist = Math.hypot(px, pz), limit = ws.halfWidth + radius;
          if (dist <= limit) {
            const nx = dist > 1e-6 ? px / dist : 0, nz = dist > 1e-6 ? pz / dist : 1;
            consider({ hit: true, nx, nz, depth: limit - dist });
          }
        }
      }
    }
    return bestHit ? { hit: true, nx: bestNx, nz: bestNz, depth: Math.max(0, bestDepth) } : { hit: false, nx: 0, nz: 0, depth: 0 };
  }

  private blocked(x:number,z:number,y=1.7,radius=0,minY=0):boolean {
    return this.probeCircle(x, z, y, radius, minY).hit;
  }

  private chase(position: THREE.Vector3, yaw: number, distance: number, height: number, dt: number, snap=false, orbitYaw=0, orbitHeight=0) {
    const viewYaw=yaw+orbitYaw;
    const forward=new THREE.Vector3(-Math.sin(viewYaw),0,-Math.cos(viewYaw));
    const desired=position.clone().addScaledVector(forward,-distance).add(new THREE.Vector3(0,height+orbitHeight,0));
    const anchor=position.clone().add(new THREE.Vector3(0,2,0));
    const samples=Math.max(24,Math.ceil(anchor.distanceTo(desired)/.4));
    let clear=anchor.clone();
    for(let i=1;i<=samples;i++){
      const p=anchor.clone().lerp(desired,i/samples);
      if(this.blocked(p.x,p.z,p.y,.35,Math.max(0,p.y-.35))) {
        clear.lerp(anchor, 0.05);
        break;
      }
      clear.copy(p);
    }
    this.camera.position.lerp(clear,snap?1:1-Math.exp(-5*dt));
    if(this.blocked(this.camera.position.x,this.camera.position.z,this.camera.position.y,.35,Math.max(0,this.camera.position.y-.35)))this.camera.position.copy(clear);
    const lookAhead = Math.abs(orbitYaw) < .05 ? distance * .55 : 0;
    this.controls.target.copy(position).addScaledVector(forward,lookAhead).add(new THREE.Vector3(0,1,0));
    this.camera.lookAt(this.controls.target);
  }

  private helicopterSurfaceHeight(x: number, z: number, currentY: number, clearance: number): number {
    let surface = 0;
    const skidY = currentY - clearance;
    const road = this.roadSurfaceAt(x, z, skidY);
    if (road.isBridge && road.onRoad && skidY >= road.height - 0.6) surface = Math.max(surface, road.height);
    const indices = new Set<number>();
    for (const index of this.footprintCells.get(`${Math.floor(x / 40)}:${Math.floor(z / 40)}`) ?? []) indices.add(index);
    for (const index of indices) {
      const c = this.footprints[index];
      if (c.height < 0.5 || skidY < c.height - 0.6) continue;
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      if (this.polygonResolve(c.ring, x, z, 0).hit) surface = Math.max(surface, c.height);
    }
    return surface;
  }

  private updateHelicopter(dt:number,snap=false) {
    const h=this.helicopter!,vehicle=this.vehicle!;
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    const previous=h.position.clone();
    let boundary=false;
    const groundY=this.helicopterSurfaceHeight(h.position.x,h.position.z,h.position.y,h.baseGroundHeight)+h.baseGroundHeight;
    h.update(dt,{forward:THREE.MathUtils.clamp(this.cyclic.forward+k('KeyW')-k('KeyS'),-1,1),lateral:THREE.MathUtils.clamp(this.cyclic.lateral+k('KeyD')-k('KeyA'),-1,1),yaw:k('KeyQ','ArrowLeft')-k('KeyE','ArrowRight'),lift:k('ArrowUp','Space')-k('ArrowDown'),boost:!!k('ShiftLeft','ShiftRight')},groundY);
    if(!h.crashed) {
      if(this.worldReady&&!this.worldReady(h.position.x,h.position.z)){h.position.copy(previous);h.velocity.set(0,0,0);h.speed=0;h.verticalSpeed=0;this.waitingForWorld=true;}
      const samples=Math.max(1,Math.ceil(previous.distanceTo(h.position)/1.5));
      const tailX=Math.sin(h.yaw)*5.2,tailZ=Math.cos(h.yaw)*5.2;
      for(let i=1;i<=samples;i++){
        const p=previous.clone().lerp(h.position,i/samples);
        // Rotor, cabin, and tail-boom clearance along the swept movement.
        const minY=Math.max(0,p.y-h.baseGroundHeight+.3);
        if([[0,0],[2,0],[-2,0],[0,2],[0,-2],[tailX,tailZ]].some(([x,z])=>this.blocked(p.x+x,p.z+z,p.y,0,minY))){h.position.copy(previous);h.crash('Building impact');break;}
      }
      if(this.worldInside&&!this.worldInside(h.position.x,h.position.z)){h.position.copy(previous);h.velocity.set(0,0,0);h.speed=0;h.verticalSpeed=0;boundary=true;}
      if(h.position.y>900){h.position.y=900;h.velocity.y=Math.min(0,h.velocity.y);}
    }
    vehicle.position.copy(h.position);vehicle.rotation.set(h.pitch,h.yaw,h.roll,'YXZ');
    const rotor=vehicle.getObjectByName('main-rotor'),tail=vehicle.getObjectByName('tail-rotor');
    if(rotor)rotor.rotation.y+=dt*45*h.rotorSpeed;if(tail)tail.rotation.x+=dt*65*h.rotorSpeed;
    vehicle.traverse(o=>{if(o.name==='rotor-blur'){o.visible=h.rotorSpeed>.5;const mat=(o as THREE.Mesh).material as THREE.MeshBasicMaterial;mat.opacity=Math.max(0,h.rotorSpeed-.5)*.22;}});
    const inside=this.helicopterView==='cockpit';
    vehicle.visible=!inside;
    if(this.cockpit)this.cockpit.visible=inside;
    const fov=inside?75:65;
    if(this.camera.fov!==fov){this.camera.fov=fov;this.camera.updateProjectionMatrix();}
    if(inside){
      this.camera.position.copy(h.position).add(new THREE.Vector3(.3,.42,-1.05).applyQuaternion(vehicle.quaternion));
      this.camera.quaternion.copy(vehicle.quaternion);this.camera.rotateX(-.045);
      this.controls.target.copy(this.camera.position).add(new THREE.Vector3(0,0,-20).applyQuaternion(this.camera.quaternion));
      this.camera.updateMatrixWorld();
      if(this.cockpit){
        this.cockpit.position.copy(this.camera.position);this.cockpit.quaternion.copy(this.camera.quaternion);
        updateHelicopterCockpit(this.cockpit,{speed:h.speed,altitude:Math.max(0,h.position.y-h.groundHeight),verticalSpeed:h.verticalSpeed,rotorSpeed:h.rotorSpeed,pitch:h.pitch,roll:h.roll,yaw:h.yaw,forward:this.cyclic.forward+k('KeyW')-k('KeyS'),lateral:this.cyclic.lateral+k('KeyD')-k('KeyA'),lift:k('ArrowUp','Space')-k('ArrowDown')});
      }
    }else this.chase(h.position,h.yaw,19,14,dt,snap);
    this.status=h.crashed?`Helicopter crashed · ${h.crashReason}`:`Helicopter · ${h.grounded?'Ready for takeoff':`${Math.round(h.position.y)} m`} · ${Math.round(h.speed*3.6)} km/h · ${h.verticalSpeed>=0?'+':''}${h.verticalSpeed.toFixed(1)} m/s${this.waitingForWorld?' · Loading nearby world…':''}${boundary?' · District boundary: turn back':''}`;
  }

  toggleHelicopterView() {
    if(!this.helicopter)return;
    this.helicopterView=this.helicopterView==='cockpit'?'outside':'cockpit';
    this.updateHelicopter(0,true);
  }

  private updateAircraft(dt:number, throttle:number, turn:number, pitch:number, lift:number, boost:boolean, snap=false) {
    const flight=this.flight!, vehicle=this.vehicle!;
    if(!this.crashed) {
      const previous=flight.position.clone();
      flight.update(dt,{throttle,turn,pitch,lift,boost,brake:this.keys.has('Space'),level:this.keys.has('KeyR')});
      if(this.worldReady && !this.worldReady(flight.position.x,flight.position.z)){flight.position.copy(previous);this.waitingForWorld=true;}
      const samples=Math.max(1,Math.ceil(previous.distanceTo(flight.position)/1.5));
      for(let i=1;i<=samples;i++) {
        const p=previous.clone().lerp(flight.position,i/samples);
        if(p.y<3 || this.blocked(p.x,p.z,p.y-2)) {flight.position.copy(previous);this.crashed=true;flight.speed=0;break;}
      }
      if((this.worldInside ? !this.worldInside(flight.position.x,flight.position.z) : Math.abs(flight.position.x)>this.halfX*3 || Math.abs(flight.position.z)>this.halfZ*3) || flight.position.y>900) { flight.position.copy(previous); this.crashed=true; }
    }
    vehicle.position.copy(flight.position);
    vehicle.rotation.set(flight.pitch,flight.yaw,flight.roll,'YXZ');
    const rotor=vehicle.getObjectByName('main-rotor'), tail=vehicle.getObjectByName('tail-rotor');
    if(rotor) rotor.rotation.y+=dt*45;
    if(tail) tail.rotation.x+=dt*65;
    if(flight.kind==='jet') vehicle.traverse(o=>{
      if(o.name!=='exhaust')return;
      o.scale.setScalar(boost?1.6:.65+flight.throttle*.55);
      const material=(o as THREE.Mesh).material as THREE.MeshBasicMaterial;
      material.color?.set(boost?'#9acbff':'#ffb36a');
    });
    if(flight.kind==='jet') {
      const direction=new THREE.Vector3(-Math.sin(flight.yaw)*Math.cos(flight.pitch),Math.sin(flight.pitch),-Math.cos(flight.yaw)*Math.cos(flight.pitch));
      const desired=flight.position.clone().addScaledVector(direction,-24).add(new THREE.Vector3(0,6,0));
      const camSamples=Math.max(16,Math.ceil(flight.position.distanceTo(desired)/.75));
      let clear=flight.position.clone().add(new THREE.Vector3(0,2,0));
      for(let i=1;i<=camSamples;i++){
        const p=flight.position.clone().lerp(desired,i/camSamples);
        if(p.y<1||this.blocked(p.x,p.z,p.y,.5,Math.max(0,p.y-.5)))break;
        clear.copy(p);
      }
      this.camera.position.lerp(clear,snap?1:1-Math.exp(-4*dt));
      this.controls.target.copy(flight.position).addScaledVector(direction,25);
      this.camera.lookAt(this.controls.target);
      const fov=THREE.MathUtils.damp(this.camera.fov,62+Math.min(14,flight.speed*.13)+(boost?3:0),3,dt);
      if(Math.abs(fov-this.camera.fov)>.01){this.camera.fov=fov;this.camera.updateProjectionMatrix();}
    } else this.chase(flight.position,flight.yaw,17,6,dt,snap);
    const edge=this.worldInside ? !this.worldInside(flight.position.x-Math.sin(flight.yaw)*300,flight.position.z-Math.cos(flight.yaw)*300) : Math.abs(flight.position.x)>this.halfX*2.3||Math.abs(flight.position.z)>this.halfZ*2.3;
    this.status=this.crashed?'Flight stopped · collision or map boundary · Restart to try again':flight.kind==='jet'?`Jet · ${Math.round(flight.speed*3.6)} km/h · ${Math.round(flight.position.y)} m · Throttle ${Math.round(flight.throttle*100)}% · ${flight.verticalSpeed>=0?'+':''}${flight.verticalSpeed.toFixed(1)} m/s${flight.stalled?' · STALL: lower nose, increase throttle':''}${edge?' · Map edge: turn back':''}`:`Helicopter · ${Math.round(flight.speed*3.6)} km/h · ${Math.round(flight.position.y)} m altitude`;
  }

  private roadSurfaceAt(x: number, z: number, currentGroundY = 0) {
    let bestCompatDist = Infinity, bestCompatH = 0, bestCompatW = 6, bestCompatBridge = false, bestCompatNx = 0, bestCompatNz = 0;
    let bestGroundDist = Infinity, bestGroundH = 0, bestGroundW = 6, bestGroundBridge = false, bestGroundNx = 0, bestGroundNz = 0;
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    const seen = new Set<number>();
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        for (const idx of this.roadCells.get(`${ix}:${iz}`) ?? []) {
          if (seen.has(idx)) continue;
          seen.add(idx);
          const s = this.roadSegments[idx];
          if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
          const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
          const t = THREE.MathUtils.clamp(((x - s.a.x) * dx + (z - s.a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          const px = s.a.x + dx * t, pz = s.a.z + dz * t;
          const d = Math.hypot(x - px, z - pz);
          const h = THREE.MathUtils.lerp(s.a.y, s.b.y, t);
          const nx = d > 1e-6 ? (px - x) / d : 0, nz = d > 1e-6 ? (pz - z) / d : 0;
          if (Math.abs(h - currentGroundY) <= 2.8 && d < bestCompatDist) {
            bestCompatDist = d; bestCompatH = h; bestCompatW = s.width; bestCompatBridge = s.isBridge; bestCompatNx = nx; bestCompatNz = nz;
          }
          if (h < 1.5 && d < bestGroundDist) {
            bestGroundDist = d; bestGroundH = h; bestGroundW = s.width; bestGroundBridge = s.isBridge; bestGroundNx = nx; bestGroundNz = nz;
          }
        }
      }
    }
    const useCompat = bestCompatDist < bestCompatW / 2 + 1.5 || bestGroundDist >= bestGroundW / 2 + 1.5;
    const distance = useCompat ? bestCompatDist : bestGroundDist;
    const height = useCompat ? bestCompatH : bestGroundH;
    const width = useCompat ? bestCompatW : bestGroundW;
    const isBridge = useCompat ? bestCompatBridge : bestGroundBridge;
    const nx = useCompat ? bestCompatNx : bestGroundNx;
    const nz = useCompat ? bestCompatNz : bestGroundNz;
    return {
      onRoad: distance < width / 2,
      height: distance < width / 2 + 1 ? height : 0,
      distance,
      width,
      isBridge,
      nx,
      nz,
    };
  }

  private roadSurface(position: THREE.Vector3, currentGroundY = position.y) {
    return this.roadSurfaceAt(position.x, position.z, currentGroundY);
  }

  private boundaryHit(x: number, z: number, margin: number): { hit: boolean; nx: number; nz: number; depth: number } | null {
    if (this.worldInside) {
      if (!this.worldInside(x, z)) {
        const len = Math.hypot(x, z) || 1;
        return { hit: true, nx: -x / len, nz: -z / len, depth: 0.2 };
      }
    } else if (Math.abs(x) > this.halfX - margin || Math.abs(z) > this.halfZ - margin) {
      const nx = x > this.halfX - margin ? -1 : x < -(this.halfX - margin) ? 1 : 0;
      const nz = z > this.halfZ - margin ? -1 : z < -(this.halfZ - margin) ? 1 : 0;
      const len = Math.hypot(nx, nz) || 1;
      const depth = Math.max(Math.abs(x) - (this.halfX - margin), Math.abs(z) - (this.halfZ - margin));
      return { hit: true, nx: nx / len, nz: nz / len, depth };
    }
    if (this.worldReady && !this.worldReady(x, z)) {
      this.waitingForWorld = true;
      return { hit: true, nx: 0, nz: 0, depth: 0 };
    }
    return null;
  }

  private resolveBridgeEdge(x: number, z: number, currentGroundY: number, halfWidthMargin: number): { hit: boolean; nx: number; nz: number; depth: number } | null {
    if (currentGroundY <= 1.2) return null;
    const surface = this.roadSurfaceAt(x, z, currentGroundY);
    if (surface.distance > surface.width / 2 - halfWidthMargin) {
      return { hit: true, nx: surface.nx, nz: surface.nz, depth: Math.max(0.05, surface.distance - (surface.width / 2 - halfWidthMargin)) };
    }
    return null;
  }

  private updateCar(dt:number, throttle:number, steering:number, handbrake=false, snap=false) {
    if(!this.vehicle || !this.car || this.route.length<2) return;
    const car=this.car, previous=car.position.clone();
    const prevGroundY=Math.max(0,car.position.y-.25);
    const surface=this.roadSurface(car.position,prevGroundY);
    if(!this.finished) {
      if(throttle>0 || car.velocity.lengthSq()>.1)this.raceStarted=true;
      if(this.raceStarted)this.elapsed+=dt;
      car.update(dt,{throttle,steer:steering,handbrake},surface.onRoad?'road':'offroad',(x,z,yaw=car.yaw)=>{
        const fx=-Math.sin(yaw),fz=-Math.cos(yaw);
        let best:{hit:boolean;nx:number;nz:number;depth:number}={hit:false,nx:0,nz:0,depth:0};
        for(const offset of [0,1.25,-1.25]){
          const px=x+fx*offset,pz=z+fz*offset;
          const b=this.boundaryHit(px,pz,2);
          if(b)return b;
          const bridge=this.resolveBridgeEdge(px,pz,prevGroundY,.85);
          if(bridge&&bridge.depth>=best.depth)best=bridge;
          const res=this.probeCircle(px,pz,prevGroundY+1.8,.9,prevGroundY);
          if(res.hit&&res.depth>=best.depth)best=res;
        }
        return best;
      });
      const nextSurface=this.roadSurface(car.position,prevGroundY);
      car.position.y=THREE.MathUtils.damp(car.position.y,nextSurface.height+.25,12,dt);
      const nextCheckpoint=Math.min((this.checkpointIndex+1)*80,this.routeLength);
      const target=this.routePoint(nextCheckpoint).position;
      const span=car.position.clone().sub(previous);
      const along=THREE.MathUtils.clamp(target.clone().sub(previous).dot(span)/(span.lengthSq()||1),0,1);
      if(target.distanceTo(previous.clone().addScaledVector(span,along))<5.5) {
        this.checkpointIndex++;this.progress=nextCheckpoint;
        if(nextCheckpoint>=this.routeLength){this.finished=true;car.velocity.set(0,0,0);}
      }
    }
    this.vehicle.position.copy(car.position);
    this.vehicle.rotation.y=car.yaw;
    this.vehicle.rotation.z=car.steering*Math.min(.1,Math.abs(car.speed)*.004);
    this.vehicle.traverse(o=>{if(o.name.startsWith('wheel-')) {o.rotation.x-=car.speed*dt/.4;if(o.name.includes('front'))o.rotation.y=-car.steering;}});
    this.objects.children.forEach(o=>{if(o.userData.checkpoint!=null)o.visible=o.userData.checkpoint>this.progress;});
    this.chase(car.position,car.yaw,8+Math.min(4,Math.abs(car.speed)*.1),3.5,dt,snap,this.rideCameraYaw,this.rideCameraHeight);
    const target=this.routePoint(Math.min((this.checkpointIndex+1)*80,this.routeLength)).position;
    const targetYaw=Math.atan2(-(target.x-car.position.x),-(target.z-car.position.z));
    const angle=THREE.MathUtils.euclideanModulo(targetYaw-car.yaw+Math.PI,Math.PI*2)-Math.PI;
    const direction=Math.abs(angle)<.35?'↑':angle>0?'←':'→';
    this.status=this.finished?`Finished · ${this.elapsed.toFixed(1)} s · Restart for another run`:`Road race · ${Math.round(Math.abs(car.speed)*3.6)} km/h · ${this.checkpointIndex}/${Math.ceil(this.routeLength/80)} gates · ${direction} ${Math.round(target.distanceTo(car.position))} m · ${this.elapsed.toFixed(1)} s${surface.onRoad?'':' · Off-road'}`;
  }

  private updateRide(dt:number,snap=false){
    const ride=this.ride!,vehicle=this.vehicle!;
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    const prevGroundY=Math.max(0,ride.position.y-.03);
    const surface=this.roadSurface(ride.position,prevGroundY),kind=this.mode as RideKind;
    ride.update(dt,{throttle:THREE.MathUtils.clamp(this.rideAxes.forward+k('KeyW','ArrowUp')-k('KeyS','ArrowDown'),-1,1),steer:THREE.MathUtils.clamp(this.rideAxes.lateral+k('KeyD','ArrowRight')-k('KeyA','ArrowLeft'),-1,1),brake:!!k('Space')},surface.onRoad?'road':'offroad',(x,z,yaw=ride.yaw,lean=ride.lean)=>{
      const front=kind==='tuktuk'?.7:.68,radius=kind==='tuktuk'?.88:.43;
      let best:{hit:boolean;nx:number;nz:number;depth:number}={hit:false,nx:0,nz:0,depth:0};
      for(const offset of [0,front,-front]){
        const px=x-Math.sin(yaw)*offset,pz=z-Math.cos(yaw)*offset;
        const b=this.boundaryHit(px,pz,1);
        if(b)return b;
        const bridge=this.resolveBridgeEdge(px,pz,prevGroundY,radius);
        if(bridge&&bridge.depth>=best.depth)best=bridge;
        const res=this.probeCircle(px,pz,prevGroundY+1.7,radius,prevGroundY);
        if(res.hit&&res.depth>=best.depth)best=res;
      }
      if(kind==='bike'){
        const shift=-Math.sin(lean)*1.3;
        const res=this.probeCircle(x+Math.cos(yaw)*shift,z-Math.sin(yaw)*shift,prevGroundY+1.7,.3,prevGroundY);
        if(res.hit&&res.depth>=best.depth)best=res;
      }
      return best;
    });
    ride.position.y=THREE.MathUtils.damp(ride.position.y,this.roadSurface(ride.position,prevGroundY).height+.03,12,dt);
    vehicle.position.copy(ride.position);vehicle.rotation.set(0,ride.yaw,ride.lean,'YXZ');
    const steering=vehicle.getObjectByName('steering');if(steering)steering.rotation.y=-ride.steering;
    vehicle.traverse(o=>{if(o.type==='Group'&&o.name.startsWith('wheel-'))o.rotation.x-=ride.speed*dt/(Number(vehicle.userData.wheelRadius)||(kind==='bike'?.32:.29));});
    this.chase(ride.position,ride.yaw,kind==='bike'?5.5:7,kind==='bike'?2.7:3.7,dt,snap,this.rideCameraYaw,this.rideCameraHeight);
    this.status=`${kind==='bike'?'Motorbike':'Tuk-tuk'} · ${Math.round(Math.abs(ride.speed)*3.6)} km/h${ride.speed<-.1?' · Reverse':''}${surface.onRoad?'':' · Off-road'}${ride.collided?' · Barrier: brake or reverse':''}${this.waitingForWorld?' · Loading nearby streets…':''} · Drag to look`;
  }

  update(dt: number) {
    if(this.mode==='map')return;
    this.waitingForWorld=false;
    if(document.querySelector('dialog[open]')||document.hidden){this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkSmooth={x:0,z:0};this.walkTurnRate=0;return;}
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    if(this.ride){this.updateRide(dt);return;}
    if(this.mode==='race'){this.updateCar(dt,k('KeyW','ArrowUp')-k('KeyS','ArrowDown'),k('KeyD','ArrowRight')-k('KeyA','ArrowLeft'),!!k('Space'));if(this.waitingForWorld)this.status+=' · Loading nearby streets…';return;}
    if(this.helicopter){this.updateHelicopter(dt);return;}
    if(this.flight){this.updateAircraft(dt,k('KeyW')-k('KeyS'),k('KeyA','ArrowLeft')-k('KeyD','ArrowRight'),k('ArrowUp')-k('ArrowDown'),k('KeyE')-k('KeyQ'),!!k('ShiftLeft','ShiftRight'));if(this.waitingForWorld)this.status+=' · Loading nearby world…';return;}
    this.walkTurnRate=smoothTurnRate(this.walkTurnRate,k('ArrowLeft')-k('ArrowRight'),dt);
    this.yaw+=this.walkTurnRate*dt;
    this.pitch=THREE.MathUtils.clamp(this.pitch+(k('ArrowUp')-k('ArrowDown'))*dt*WALK.pitchRate,-1.2,1.2);
    const forward=new THREE.Vector3(-Math.sin(this.yaw),0,-Math.cos(this.yaw));
    const right=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    const move=forward.multiplyScalar(THREE.MathUtils.clamp(this.walkAxes.forward+k('KeyW')-k('KeyS'),-1,1)).addScaledVector(right,THREE.MathUtils.clamp(this.walkAxes.lateral+k('KeyD')-k('KeyA'),-1,1));
    if(move.lengthSq()>1)move.normalize();
    const running=!!k('ShiftLeft','ShiftRight');
    // First person drives the camera itself (the original contract); in
    // third person the chase camera is detached, so the eye is tracked.
    const base=this.walkView==='third'&&this.walkEye?this.walkEye:this.camera.position;
    const previous=base.clone();
    const walkGroundY=this.walkGroundY;
    if(this.dynamicResolve){
      const overlap=this.dynamicResolve(previous.x,previous.z,.32);
      if(overlap.hit&&(overlap.nx!==0||overlap.nz!==0)){
        const push=Math.min(overlap.depth+.02,.45);
        const px=previous.x+overlap.nx*push,pz=previous.z+overlap.nz*push;
        const clearStatic=!this.probeCircle(px,pz,walkGroundY+1.7,.32,walkGroundY).hit;
        if(clearStatic&&(!this.worldInside||this.worldInside(px,pz))){previous.x=px;previous.z=pz;}
      }
    }
    const seconds=THREE.MathUtils.clamp(dt,0,.25);
    // Human pace with gentle start/stop: velocity approaches the held
    // direction instead of switching instantly (user: too much movement).
    const targetSpeed=running?WALK.runSpeed:WALK.speed;
    this.walkSmooth=smoothWalkVelocity(this.walkSmooth,{x:move.x*targetSpeed,z:move.z*targetSpeed},seconds);
    const result=moveWalking({x:previous.x,z:previous.z},{x:this.walkSmooth.x*seconds,z:this.walkSmooth.z*seconds},(x,z,radius)=>{
      if(this.worldInside?!this.worldInside(x,z):Math.abs(x)>this.halfX||Math.abs(z)>this.halfZ)return true;
      if(this.worldReady&&!this.worldReady(x,z)){this.waitingForWorld=true;return true;}
      if(this.resolveBridgeEdge(x,z,walkGroundY,radius))return true;
      return this.blocked(x,z,walkGroundY+1.7,radius,walkGroundY);
    },.32);
    const nextGround=this.roadSurfaceAt(result.x,result.z,walkGroundY);
    const targetGroundY=nextGround.distance<nextGround.width/2+1?nextGround.height:0;
    this.walkGroundY=walkGroundY>0.001||targetGroundY>0.001?THREE.MathUtils.damp(walkGroundY,targetGroundY,14,dt):0;
    if(this.walkGroundY<1e-4&&targetGroundY===0)this.walkGroundY=0;
    const next=new THREE.Vector3(result.x,1.7+this.walkGroundY,result.z);
    this.walkVelocity.copy(next).sub(previous).divideScalar(dt>0?dt:1);this.walkVelocity.y=0;
    (this.walkEye??(this.walkEye=new THREE.Vector3())).copy(next);
    const eye=this.walkEye;
    const groundSpeed=Math.hypot(this.walkVelocity.x,this.walkVelocity.z);
    const moving=groundSpeed>.05 && next.distanceToSquared(previous)>.00001;
    if(moving) this.walkPhase+=stridePhaseAdvance(groundSpeed,dt);
    this.walkerBlend=THREE.MathUtils.damp(this.walkerBlend,moving?1:0,10,dt);
    if(this.walker){
      this.walker.position.set(eye.x,Math.max(0,eye.y-1.7),eye.z);
      this.walker.rotation.y=this.yaw;
      if (this.walkerBody) this.walkerBody.update(dt, Math.hypot(this.walkVelocity.x, this.walkVelocity.z));
      else animateWalker(this.walker,this.walkPhase,this.walkerBlend,running?1:0);
      this.walker.visible=this.walkView==='third';
    }
    const snap=this.walkSnap;this.walkSnap=false;
    if(this.walkView==='third'&&this.walker){
      // Third-person follow, the same chase the helicopter's outside view uses.
      this.chase(eye.clone().add(new THREE.Vector3(0,-0.5,0)),this.yaw,4.2,2.0,dt,snap);
    } else {
      this.camera.position.copy(eye);
      // Subtle head movement gives walking a sense of motion without rotating the horizon.
      this.camera.position.y+=Math.sin(this.walkPhase)*WALK.bobAmplitude*this.walkerBlend;
      this.controls.target.copy(eye).add(new THREE.Vector3(-Math.sin(this.yaw)*Math.cos(this.pitch),Math.sin(this.pitch),-Math.cos(this.yaw)*Math.cos(this.pitch)));
      this.camera.lookAt(this.controls.target);
    }
    this.status=this.waitingForWorld?'Loading nearby streets…':`Walking · WASD move · Shift run · C ${this.walkView==='third'?'first':'third'} person · Esc exit`;
  }

  /** Player Exit disembarks locally; stop() remains the internal teardown API. */
  exit() {
    if((!this.helicopter&&!this.ride)||!this.latestWorld){this.stop();return;}
    const transport=this.helicopter??this.ride!;
    const origin=transport.position.clone(),yaw=transport.yaw;
    let ground:THREE.Vector3|null=null;
    for(const radius of this.ride?[1.2,2,3,6,10,16,24,40]:[0,3,6,10,16,24,40]){
      for(let i=0;i<(radius===0?1:16);i++){
        const angle=-yaw+i*Math.PI/8,x=origin.x+Math.cos(angle)*radius,z=origin.z+Math.sin(angle)*radius;
        if(this.worldInside&&!this.worldInside(x,z)||this.worldReady&&!this.worldReady(x,z))continue;
        if(this.blocked(x,z,1.7,.34))continue;
        ground=new THREE.Vector3(x,1.7,z);break;
      }
      if(ground)break;
    }
    if(!ground){this.status='No clear ground nearby · move away from buildings before exiting';return;}
    this.start('walk',this.latestWorld,this.latestPaths,{position:ground,yaw});
  }

  /** Build the body for the current player model; null while its
   * GLB is still downloading (the procedural walker covers the gap). */
  private buildPlayerBody(): CharacterBody | null {
    if (this.playerModel === 'pradip') {
      if (pradipReady()) return createPradipBody(1.75);
      // A missing/broken Pradip GLB must not leave the player
      // body-less: fall back to the rigged default cast.
      return pradipFailed() && charactersReady() ? createCharacterBody('casual', 1.75, this.playerTint) : null;
    }
    return charactersReady() ? createCharacterBody(this.playerModel, 1.75, this.playerTint) : null;
  }

  refreshWalkerModel() {
    if (this.mode !== 'walk' || this.walkerBody || !this.walker) return;
    const ready = this.playerModel === 'pradip' ? pradipReady() || (pradipFailed() && charactersReady()) : charactersReady();
    if (!ready) return;
    this.replaceWalkerBody();
  }

  /** Swap the visible walker for a fresh body built from
   * the current player customisation, keeping position,
   * facing and visibility. No-op outside walk mode. */
  private replaceWalkerBody() {
    if (this.mode !== 'walk' || !this.walker) return;
    const body = this.buildPlayerBody();
    if (!body) return;
    const previous = this.walker;
    const position = previous.position.clone();
    const rotation = previous.rotation.clone();
    const visible = previous.visible;
    if (this.walkerBody) { this.walkerBody.dispose(); this.walkerBody = null; }
    else previous.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material.dispose());
    });
    this.objects.remove(previous);
    this.walkerBody = body;
    this.walker = body.root;
    this.walker.position.copy(position);
    this.walker.rotation.copy(rotation);
    this.walker.visible = visible;
    this.objects.add(this.walker);
  }

  /** Settings panel: switch the player's character live. */
  setPlayerCharacter(model: PlayerCharacter) {
    this.playerModel = model;
    if (this.walkerBody) this.replaceWalkerBody();
  }

  /** Settings panel: dye one clothing part live, or clear
   * it back to the outfit's original colour with null. */
  setPlayerTint(part: ClothingPart, colour: string | null) {
    this.playerTint[part] = colour;
    this.walkerBody?.setTint(part, colour);
  }

  stop() {
    if(document.pointerLockElement === this.canvas) document.exitPointerLock?.();
    this.keys.clear();this.cyclic={forward:0,lateral:0};this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkSmooth={x:0,z:0};this.walkTurnRate=0;this.mode='map';
    this.walkerBody?.dispose();
    this.walkerBody=null;
    const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
    this.objects.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)geometries.add(m.geometry);if(m.material){if(Array.isArray(m.material))m.material.forEach(x=>materials.add(x));else materials.add(m.material);}});
    this.cockpit?.userData.dispose?.();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());this.objects.clear();
    this.vehicle=null;this.cockpit=null;this.helicopter=null;this.flight=null;this.car=null;this.ride=null;this.walker=null;this.walkEye=null;this.walkGroundY=0;this.route=[];this.distances=[];this.roadSegments=[];this.roadCells.clear();this.footprintCells.clear();this.waterPolygons=[];this.waterPolyCells.clear();this.waterSegments=[];this.waterSegCells.clear();this.buildingFootprintCount=0;
    this.rideCameraYaw=0;this.rideCameraHeight=0;
    if(this.saved){this.camera.position.copy(this.saved.position);this.controls.target.copy(this.saved.target);this.camera.near=this.saved.near;this.camera.fov=this.saved.fov;this.camera.updateProjectionMatrix();this.saved=null;}
    this.controls.enabled=true;this.controls.update();
  }
  dispose(){this.stop();this.abort.abort();this.scene.remove(this.objects);}
}
