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
import { createCharacterBody, charactersReady, type CharacterBody, type CharacterModel, type ClothingPart, type ClothingTint } from './humanModel';
import { findWalkSpawn, type WalkSpawn } from './walkSpawn';
import { clampFov, clampPitch, clampZoom, closeScale, dampAngle, lookDelta, pinchFactor, wheelFactor, LOOK_DAMPING, WALK_FOV, ZOOM_DAMPING, ZOOM_MIN } from './lookMath';
import { clipCityToBBox } from '../data/clip';
import { ARCHETYPE_BY_ID, eyeHeightFor, EYE_HEIGHT, jumpStep, JUMP_VELOCITY, PLAYER_HEIGHT, type NepaliArchetypeId } from './nepaliCast';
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
  /** Smoothed look: input moves these targets, update() damps yaw/pitch toward them. */
  private lookYaw = 0;
  private lookPitch = 0;
  /** Chase-camera dolly (wheel/pinch): target from input, scale damped toward it. */
  private zoomScale = 1;
  private zoomTarget = 1;
  /** First-person lens zoom target (narrower = closer inspection). */
  private fovTarget = WALK_FOV;
  /** Smoothed walking velocity (m/s, XZ): ramps toward the input so starts/stops glide. */
  private walkMove = new THREE.Vector3();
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
  setRideJoystick(forward:number,lateral:number){this.rideAxes={forward:THREE.MathUtils.clamp(Number.isFinite(forward)?forward:0,-1,1),lateral:THREE.MathUtils.clamp(Number.isFinite(lateral)?lateral:0,-1,1)};}
  private checkpointIndex = 0;
  private raceStarted = false;
  private roadSegments: { a: THREE.Vector3; b: THREE.Vector3; width: number }[] = [];
  private elapsed = 0;
  private finished = false;
  private crashed = false;
  private footprints: { ring: THREE.Vector2[]; height: number }[] = [];
  private footprintCells = new Map<string, number[]>();
  private abort = new AbortController();
  private canvas: HTMLCanvasElement;
  private walkPhase = 0;
  private walkVelocity = new THREE.Vector3();
  private walker: THREE.Group | null = null;
  private walkerBody: CharacterBody | null = null;
  /** Player customisation (Settings panel): which cast
   * member the player is, and clothing tints. Applied at
   * walk start, on the model-load swap, and live through
   * the setters below. */
  playerModel: CharacterModel = 'casual';
  playerTint: Required<ClothingTint> = { top: null, trousers: null };
  private walkEye: THREE.Vector3 | null = null;
  private walkView: 'third' | 'first' = 'first';
  private walkSnap = false;
  private walkerBlend = 0;
  private dynamicCollision:((x:number,z:number,radius:number)=>boolean)|null=null;
  setDynamicCollision(check:(x:number,z:number,radius:number)=>boolean){this.dynamicCollision=check;}
  private extraColliders: { ring: THREE.Vector2[]; height: number }[] = [];
  onExit?: () => void;
  /** OVERHAUL PHASE 2: E-key greeting — CityScene answers with the
   * nearest NPC's line (or null when nobody is in talking range). */
  onInteract?: () => string | null;
  private talkPromptText = '';
  private talkMessage = '';
  private talkMessageT = 0;
  private jumpY = 0;
  private jumpVy = 0;
  private crouched = false;
  private walkTime = 0;
  /** Contextual prompt shown only while an NPC is in talking range. */
  setTalkPrompt(text: string) { this.talkPromptText = text; }
  get isCrouched() { return this.crouched; }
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

  refreshWorld(data:CityData,paths:RoadPath[]) {
    this.latestWorld=data;this.latestPaths=paths;
    const proj=new LocalProjection(data.bbox);
    this.footprints=data.buildings.filter(b=>!b.isPart&&b.minHeight<2).map(b=>({ring:b.polygon[0].map(p=>new THREE.Vector2(...proj.project(p))),height:b.height}));
    this.footprints.push(...this.extraColliders);
    this.indexFootprints();
    this.roadSegments=paths.filter(p=>p.road.cls!=='path'&&!p.road.tunnel).flatMap(p=>p.pts.slice(1).map((b,i)=>({a:new THREE.Vector3(p.pts[i][0],p.heights[i],p.pts[i][1]),b:new THREE.Vector3(b[0],p.heights[i+1],b[1]),width:p.road.width||6})));
  }

  private indexFootprints() {
    this.footprintCells.clear();
    this.footprints.forEach(({ring},i)=>{
      const xs=ring.map(p=>p.x),zs=ring.map(p=>p.y);
      for(let x=Math.floor(Math.min(...xs)/40);x<=Math.floor(Math.max(...xs)/40);x++)
        for(let z=Math.floor(Math.min(...zs)/40);z<=Math.floor(Math.max(...zs)/40);z++){
          const key=`${x}:${z}`,cell=this.footprintCells.get(key)??[];cell.push(i);this.footprintCells.set(key,cell);
        }
    });
  }

  /** Barriers that are not buildings (park walls, fences). They persist across world refreshes and merge into the collision index every time. */
  setExtraColliders(list: { ring: THREE.Vector2[]; height: number }[]) {
    const old = new Set(this.extraColliders);
    this.footprints = this.footprints.filter((f) => !old.has(f));
    this.extraColliders = list;
    this.footprints.push(...list);
    this.indexFootprints();
  }

  constructor(private camera: THREE.PerspectiveCamera, private controls: MapControls, private scene: THREE.Scene, canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '3D city. In walk mode click to look around, use WASD to walk, scroll to zoom, Escape to exit.');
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
      if(e.code==='KeyE'&&this.mode==='walk'){e.preventDefault();if(!e.repeat){const line=this.onInteract?.();if(line){this.talkMessage=line;this.talkMessageT=4.5;}}return;}
      if(e.code==='KeyX'&&this.mode==='walk'){e.preventDefault();if(!e.repeat)this.crouched=!this.crouched;return;}
      if (['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','KeyR','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space'].includes(e.code)) { e.preventDefault(); this.keys.add(e.code); }
    }, options);
    window.addEventListener('keyup', e => this.keys.delete(e.code), options);
    window.addEventListener('blur', () => {this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkMove.set(0,0,0);}, options);
    document.addEventListener('visibilitychange', () => {this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkMove.set(0,0,0);}, options);
    // Look input feeds yaw/pitch targets through lookDelta (one
    // sensitivity, per-event spike clamp); update() damps the
    // applied angles toward them, so no single event — pointer
    // lock engage jumps included — can slam the view around.
    const pointers = new Map<number, { x: number; y: number }>();
    let downAt: { x: number; y: number } | null = null;
    let downTravel = 0;
    let pinch = 0;
    canvas.addEventListener('pointerdown', e => {
      if (this.mode !== 'walk') return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 1) { downAt = { x: e.clientX, y: e.clientY }; downTravel = 0; }
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    }, options);
    canvas.addEventListener('pointermove', e => {
      if (this.mode === 'walk' && document.pointerLockElement === canvas) {
        const d = lookDelta(e.movementX, e.movementY, this.lookScale());
        this.lookYaw += d.dyaw;
        this.lookPitch = clampPitch(this.lookPitch + d.dpitch);
        return;
      }
      const prev = pointers.get(e.pointerId);
      if (!prev || this.mode !== 'walk') return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        // Two fingers: pinch dollies the camera; look is suspended
        // so the second finger cannot corrupt the drag anchor.
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) this.dollyBy(pinchFactor(pinch, dist));
        pinch = dist;
        return;
      }
      if (!(e.buttons & 1)) return;
      const d = lookDelta(e.clientX - prev.x, e.clientY - prev.y, this.lookScale());
      this.lookYaw += d.dyaw;
      this.lookPitch = clampPitch(this.lookPitch + d.dpitch);
      if (downAt) downTravel = Math.max(downTravel, Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y));
    }, options);
    const releasePointer = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!pointers.size) downAt = null;
    };
    canvas.addEventListener('pointerup', releasePointer, options);
    canvas.addEventListener('pointercancel', releasePointer, options);
    canvas.addEventListener('lostpointercapture', releasePointer, options);
    canvas.addEventListener('wheel', e => {
      if (this.mode === 'map') return; // MapControls owns the wheel in map mode.
      e.preventDefault();
      this.dollyBy(wheelFactor(e.deltaY, e.deltaMode));
    }, { ...options, passive: false });
    canvas.addEventListener('click', e => {
      const travelled = downTravel; downTravel = 0;
      if (this.mode !== 'walk' || document.pointerLockElement === canvas) return;
      canvas.focus();
      // A click that ends a look-drag must not capture the mouse:
      // only a clean click asks for pointer lock.
      if (travelled > 6 || (e as PointerEvent).pointerType === 'touch') return;
      try { const request = canvas.requestPointerLock?.(); request?.catch(() => {}); } catch { /* Drag-look remains available. */ }
    }, options);
    this.scene.add(this.objects);
  }

  hold(code: string, pressed: boolean) { if (pressed) this.keys.add(code); else this.keys.delete(code); }

  /** How close the walk view is (1 = default framing): finer look and
   * a slower pace when zoomed in on details. */
  private lookScale(): number {
    if (this.mode !== 'walk') return 1;
    return closeScale(this.walkView === 'first' ? this.camera.fov / WALK_FOV : this.zoomScale);
  }

  /** Wheel/pinch dolly: factor >1 moves the camera farther, <1 closer.
   * In walk first person it is a lens zoom (narrower field of view for
   * close inspection); dollying out past the widest lens steps into
   * third person at the closest framing, and dollying in past that
   * steps back to first person. */
  private dollyBy(factor: number) {
    if (!Number.isFinite(factor) || factor === 1) return;
    if (this.mode === 'walk') {
      if (this.walkView === 'first') {
        if (factor < 1 || this.fovTarget < WALK_FOV) { this.fovTarget = clampFov(this.fovTarget * factor); return; }
        this.walkView = 'third'; this.walkSnap = true; this.zoomTarget = ZOOM_MIN;
        return;
      }
      const next = this.zoomTarget * factor;
      if (next < ZOOM_MIN) { this.walkView = 'first'; this.walkSnap = true; this.zoomTarget = ZOOM_MIN; return; }
      this.zoomTarget = clampZoom(next);
    } else if (this.mode !== 'map') {
      this.zoomTarget = clampZoom(this.zoomTarget * factor);
    }
  }

  start(mode: Exclude<ExploreMode, 'map'>, data: CityData, paths: RoadPath[] = [], walkAt?: WalkSpawn) {
    const entry = this.position?.clone() ?? this.controls.target.clone();
    this.stop();
    this.saved = { position: this.camera.position.clone(), target: this.controls.target.clone(), near: this.camera.near, fov: this.camera.fov };
    this.mode = mode === 'fly' ? 'helicopter' : mode;
    this.controls.enabled = false;
    const size = bboxSizeMeters(data.bbox);
    this.halfX = size.width / 2; this.halfZ = size.depth / 2;
    const proj = new LocalProjection(data.bbox);
    this.refreshWorld(data,paths);
    this.yaw = 0; this.pitch = 0; this.lookYaw = 0; this.lookPitch = 0; this.zoomScale = 1; this.zoomTarget = 1; this.fovTarget = WALK_FOV; this.walkMove.set(0, 0, 0); this.elapsed = 0; this.finished = false; this.crashed = false;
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
      const spawn = walkAt ?? findWalkSpawn(groundPaths,this.halfX,this.halfZ,(x,z)=>this.blocked(x,z,1.7,.32),this.worldInside?{x:entry.x,z:entry.z}:{x:0,z:0},this.worldInside?(x,z)=>this.worldInside!(x,z)&&(!this.worldReady||this.worldReady(x,z)):undefined);
      if (spawn) { this.camera.position.copy(spawn.position); this.camera.position.y=EYE_HEIGHT; this.yaw=spawn.yaw; }
      else if (this.blocked(0,0)) {
        // No safe street: fail visibly rather than leaving the player inside a building.
        this.stop(); this.status='No clear walking street here. Select another area.'; return;
      }
      this.pitch=-.06; this.lookYaw=this.yaw; this.lookPitch=this.pitch; this.walkPhase=0;
      this.walkEye=this.camera.position.clone();
      // Use the rigged character when available; the procedural walker
      // is replaced if the background model load finishes during a walk.
      if (charactersReady()) { this.walkerBody = this.makePlayerBody(); this.walker = this.walkerBody.root; }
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
      this.helicopter.position.copy(this.airport?.position??entry).setY(clearance);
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

  private blocked(x:number,z:number,y=1.7,radius=0):boolean {
    if(radius>0&&this.dynamicCollision?.(x,z,radius))return true;
    const indices=new Set<number>();
    for(let cx=Math.floor((x-radius)/40);cx<=Math.floor((x+radius)/40);cx++)
      for(let cz=Math.floor((z-radius)/40);cz<=Math.floor((z+radius)/40);cz++)
        for(const index of this.footprintCells.get(`${cx}:${cz}`)??[])indices.add(index);
    for(const index of indices){
      const {ring,height}=this.footprints[index];
      if(radius>0?height<.2:y>height+1)continue;
      let inside=false;
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const a=ring[i],b=ring[j];
        if((a.y>z)!==(b.y>z)&&x<(b.x-a.x)*(z-a.y)/(b.y-a.y)+a.x)inside=!inside;
        if(radius>0){
          const dx=b.x-a.x,dz=b.y-a.y,t=THREE.MathUtils.clamp(((x-a.x)*dx+(z-a.y)*dz)/(dx*dx+dz*dz||1),0,1);
          if((x-a.x-dx*t)**2+(z-a.y-dz*t)**2<=radius*radius)return true;
        }
      }
      if(inside)return true;
    }
    return false;
  }

  private chase(position: THREE.Vector3, yaw: number, distance: number, height: number, dt: number, snap=false) {
    distance *= this.zoomScale; // wheel/pinch dolly, damped in update()
    const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    const desired=position.clone().addScaledVector(forward,-distance).add(new THREE.Vector3(0,height,0));
    const anchor=position.clone().add(new THREE.Vector3(0,2,0));
    let clear=anchor.clone();
    for(let i=1;i<=16;i++){
      const p=anchor.clone().lerp(desired,i/16);
      if(this.blocked(p.x,p.z,p.y))break;
      clear.copy(p);
    }
    this.camera.position.lerp(clear,snap?1:1-Math.exp(-5*dt));
    if(this.blocked(this.camera.position.x,this.camera.position.z,this.camera.position.y))this.camera.position.copy(clear);
    this.controls.target.copy(position).addScaledVector(forward,distance*.55).add(new THREE.Vector3(0,1,0));
    this.camera.lookAt(this.controls.target);
  }

  private updateHelicopter(dt:number,snap=false) {
    const h=this.helicopter!,vehicle=this.vehicle!;
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    const previous=h.position.clone();
    let boundary=false;
    h.update(dt,{forward:THREE.MathUtils.clamp(this.cyclic.forward+k('KeyW')-k('KeyS'),-1,1),lateral:THREE.MathUtils.clamp(this.cyclic.lateral+k('KeyD')-k('KeyA'),-1,1),yaw:k('KeyQ','ArrowLeft')-k('KeyE','ArrowRight'),lift:k('ArrowUp','Space')-k('ArrowDown'),boost:!!k('ShiftLeft','ShiftRight')});
    if(!h.crashed) {
      if(this.worldReady&&!this.worldReady(h.position.x,h.position.z)){h.position.copy(previous);h.velocity.set(0,0,0);this.waitingForWorld=true;}
      const samples=Math.max(1,Math.ceil(previous.distanceTo(h.position)/1.5));
      for(let i=1;i<=samples;i++){
        const p=previous.clone().lerp(h.position,i/samples);
        // Rotor/body clearance, with several samples along the swept movement.
        if([[0,0],[2,0],[-2,0],[0,2],[0,-2]].some(([x,z])=>this.blocked(p.x+x,p.z+z,p.y))){h.position.copy(previous);h.crash('Building impact');break;}
      }
      if(this.worldInside&&!this.worldInside(h.position.x,h.position.z)){h.position.copy(previous);h.velocity.set(0,0,0);boundary=true;}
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
      const desired=flight.position.clone().addScaledVector(direction,-24*this.zoomScale).add(new THREE.Vector3(0,6,0));
      this.camera.position.lerp(desired,snap?1:1-Math.exp(-4*dt));
      this.controls.target.copy(flight.position).addScaledVector(direction,25);
      this.camera.lookAt(this.controls.target);
      const fov=THREE.MathUtils.damp(this.camera.fov,62+Math.min(14,flight.speed*.13)+(boost?3:0),3,dt);
      if(Math.abs(fov-this.camera.fov)>.01){this.camera.fov=fov;this.camera.updateProjectionMatrix();}
    } else this.chase(flight.position,flight.yaw,17,6,dt,snap);
    const edge=this.worldInside ? !this.worldInside(flight.position.x-Math.sin(flight.yaw)*300,flight.position.z-Math.cos(flight.yaw)*300) : Math.abs(flight.position.x)>this.halfX*2.3||Math.abs(flight.position.z)>this.halfZ*2.3;
    this.status=this.crashed?'Flight stopped · collision or map boundary · Restart to try again':flight.kind==='jet'?`Jet · ${Math.round(flight.speed*3.6)} km/h · ${Math.round(flight.position.y)} m · Throttle ${Math.round(flight.throttle*100)}% · ${flight.verticalSpeed>=0?'+':''}${flight.verticalSpeed.toFixed(1)} m/s${flight.stalled?' · STALL: lower nose, increase throttle':''}${edge?' · Map edge: turn back':''}`:`Helicopter · ${Math.round(flight.speed*3.6)} km/h · ${Math.round(flight.position.y)} m altitude`;
  }

  private roadSurface(position: THREE.Vector3) {
    let distance=Infinity, height=0, width=6;
    for(const s of this.roadSegments) {
      const dx=s.b.x-s.a.x,dz=s.b.z-s.a.z;
      const t=THREE.MathUtils.clamp(((position.x-s.a.x)*dx+(position.z-s.a.z)*dz)/(dx*dx+dz*dz||1),0,1);
      const d=Math.hypot(position.x-s.a.x-dx*t,position.z-s.a.z-dz*t);
      if(d<distance){distance=d;height=THREE.MathUtils.lerp(s.a.y,s.b.y,t);width=s.width;}
    }
    return {onRoad:distance<width/2, height:distance<width/2+1?height:0};
  }

  private updateCar(dt:number, throttle:number, steering:number, handbrake=false, snap=false) {
    if(!this.vehicle || !this.car || this.route.length<2) return;
    const car=this.car, previous=car.position.clone();
    const surface=this.roadSurface(car.position);
    if(!this.finished) {
      if(throttle>0 || car.velocity.lengthSq()>.1)this.raceStarted=true;
      if(this.raceStarted)this.elapsed+=dt;
      car.update(dt,{throttle,steer:steering,handbrake},surface.onRoad?'road':'offroad',(x,z)=>{
        if(this.worldInside ? !this.worldInside(x,z) : Math.abs(x)>this.halfX-2 || Math.abs(z)>this.halfZ-2)return true;
        if(this.worldReady && !this.worldReady(x,z)){this.waitingForWorld=true;return true;}
        const y=car.position.y+1;
        return this.blocked(x,z,y,1) || this.blocked(x+1,z,y) || this.blocked(x-1,z,y) || this.blocked(x,z+1,y) || this.blocked(x,z-1,y);
      });
      car.position.y=THREE.MathUtils.damp(car.position.y,this.roadSurface(car.position).height+.25,12,dt);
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
    this.chase(car.position,car.yaw,8+Math.min(4,Math.abs(car.speed)*.1),3.5,dt,snap);
    const target=this.routePoint(Math.min((this.checkpointIndex+1)*80,this.routeLength)).position;
    const targetYaw=Math.atan2(-(target.x-car.position.x),-(target.z-car.position.z));
    const angle=THREE.MathUtils.euclideanModulo(targetYaw-car.yaw+Math.PI,Math.PI*2)-Math.PI;
    const direction=Math.abs(angle)<.35?'↑':angle>0?'←':'→';
    this.status=this.finished?`Finished · ${this.elapsed.toFixed(1)} s · Restart for another run`:`Road race · ${Math.round(Math.abs(car.speed)*3.6)} km/h · ${this.checkpointIndex}/${Math.ceil(this.routeLength/80)} gates · ${direction} ${Math.round(target.distanceTo(car.position))} m · ${this.elapsed.toFixed(1)} s${surface.onRoad?'':' · Off-road'}`;
  }

  private updateRide(dt:number,snap=false){
    const ride=this.ride!,vehicle=this.vehicle!;
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    const surface=this.roadSurface(ride.position),kind=this.mode as RideKind;
    ride.update(dt,{throttle:THREE.MathUtils.clamp(this.rideAxes.forward+k('KeyW','ArrowUp')-k('KeyS','ArrowDown'),-1,1),steer:THREE.MathUtils.clamp(this.rideAxes.lateral+k('KeyD','ArrowRight')-k('KeyA','ArrowLeft'),-1,1),brake:!!k('Space')},surface.onRoad?'road':'offroad',(x,z)=>{
      const front=kind==='tuktuk'?.7:.68,radius=kind==='tuktuk'?.88:.43;
      for(const offset of [0,front,-front]){
        const px=x-Math.sin(ride.yaw)*offset,pz=z-Math.cos(ride.yaw)*offset;
        if(this.worldInside?!this.worldInside(px,pz):Math.abs(px)>this.halfX-1||Math.abs(pz)>this.halfZ-1)return true;
        if(this.worldReady&&!this.worldReady(px,pz)){this.waitingForWorld=true;return true;}
        if(this.blocked(px,pz,1.7,radius))return true;
      }
      if(kind==='bike'){
        const shift=-Math.sin(ride.lean)*1.3;
        if(this.blocked(x+Math.cos(ride.yaw)*shift,z-Math.sin(ride.yaw)*shift,1.7,.3))return true;
      }
      return false;
    });
    ride.position.y=THREE.MathUtils.damp(ride.position.y,this.roadSurface(ride.position).height+.03,12,dt);
    vehicle.position.copy(ride.position);vehicle.rotation.set(0,ride.yaw,ride.lean,'YXZ');
    const steering=vehicle.getObjectByName('steering');if(steering)steering.rotation.y=-ride.steering;
    vehicle.traverse(o=>{if(o.type==='Group'&&o.name.startsWith('wheel-'))o.rotation.x-=ride.speed*dt/(Number(vehicle.userData.wheelRadius)||(kind==='bike'?.32:.29));});
    this.chase(ride.position,ride.yaw,kind==='bike'?5.5:7,kind==='bike'?2.7:3.7,dt,snap);
    this.status=`${kind==='bike'?'Motorbike':'Tuk-tuk'} · ${Math.round(Math.abs(ride.speed)*3.6)} km/h${ride.speed<-.1?' · Reverse':''}${surface.onRoad?'':' · Off-road'}${ride.collided?' · Barrier: brake or reverse':''}${this.waitingForWorld?' · Loading nearby streets…':''}`;
  }

  update(dt: number) {
    if(this.mode==='map')return;
    this.waitingForWorld=false;
    if(document.querySelector('dialog[open]')||document.hidden){this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkMove.set(0,0,0);return;}
    this.zoomScale=THREE.MathUtils.damp(this.zoomScale,this.zoomTarget,ZOOM_DAMPING,dt);
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    if(this.ride){this.updateRide(dt);return;}
    if(this.mode==='race'){this.updateCar(dt,k('KeyW','ArrowUp')-k('KeyS','ArrowDown'),k('KeyD','ArrowRight')-k('KeyA','ArrowLeft'),!!k('Space'));if(this.waitingForWorld)this.status+=' · Loading nearby streets…';return;}
    if(this.helicopter){this.updateHelicopter(dt);return;}
    if(this.flight){this.updateAircraft(dt,k('KeyW')-k('KeyS'),k('KeyA','ArrowLeft')-k('KeyD','ArrowRight'),k('ArrowUp')-k('ArrowDown'),k('KeyE')-k('KeyQ'),!!k('ShiftLeft','ShiftRight'));if(this.waitingForWorld)this.status+=' · Loading nearby world…';return;}
    this.lookYaw+=(k('ArrowLeft')-k('ArrowRight'))*dt*1.3;
    this.lookPitch=clampPitch(this.lookPitch+(k('ArrowUp')-k('ArrowDown'))*dt*.8);
    this.yaw=dampAngle(this.yaw,this.lookYaw,LOOK_DAMPING,dt);
    this.pitch=THREE.MathUtils.damp(this.pitch,this.lookPitch,LOOK_DAMPING,dt);
    const forward=new THREE.Vector3(-Math.sin(this.yaw),0,-Math.cos(this.yaw));
    const right=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    const move=forward.multiplyScalar(THREE.MathUtils.clamp(this.walkAxes.forward+k('KeyW')-k('KeyS'),-1,1)).addScaledVector(right,THREE.MathUtils.clamp(this.walkAxes.lateral+k('KeyD')-k('KeyA'),-1,1));
    if(move.lengthSq()>1)move.normalize();
    const running=!!k('ShiftLeft','ShiftRight')&&!this.crouched;
    // First person drives the camera itself (the original contract); in
    // third person the chase camera is detached, so the eye is tracked.
    const base=this.walkView==='third'&&this.walkEye?this.walkEye:this.camera.position;
    const previous=base.clone();
    const seconds=THREE.MathUtils.clamp(dt,0,.25);
    // Smooth starts/stops: velocity ramps toward the input instead of
    // snapping, and slides along walls via moveWalking's axis split.
    // Zoomed-in inspection also slows the pace (lookScale < 1 up close).
    const pace=(running?5:this.crouched?0.9:2)*this.lookScale();
    this.walkMove.x=THREE.MathUtils.damp(this.walkMove.x,move.x*pace,10,seconds);
    this.walkMove.z=THREE.MathUtils.damp(this.walkMove.z,move.z*pace,10,seconds);
    const result=moveWalking({x:previous.x,z:previous.z},{x:this.walkMove.x*seconds,z:this.walkMove.z*seconds},(x,z,radius)=>{
      if(this.worldInside?!this.worldInside(x,z):Math.abs(x)>this.halfX||Math.abs(z)>this.halfZ)return true;
      if(this.worldReady&&!this.worldReady(x,z)){this.waitingForWorld=true;return true;}
      return this.blocked(x,z,1.7,radius);
    },.32);
    // OVERHAUL PHASE 2: grounded jump (Space) + crouch (X) + real
    // eye height with breathing/stride bob. Head movement is a
    // visual offset; never integrate it into ground movement.
    this.walkTime+=seconds;
    if(k('Space')&&this.jumpY===0&&!this.crouched)this.jumpVy=JUMP_VELOCITY;
    [this.jumpY,this.jumpVy]=jumpStep(this.jumpY,this.jumpVy,seconds);
    const eyeY=eyeHeightFor({time:this.walkTime,speed:Math.hypot(this.walkMove.x,this.walkMove.z),phase:this.walkPhase,crouched:this.crouched,jumpY:this.jumpY});
    const next=new THREE.Vector3(result.x,eyeY,result.z);
    this.walkVelocity.copy(next).sub(previous).divideScalar(dt>0?dt:1);this.walkVelocity.y=0;
    (this.walkEye??(this.walkEye=new THREE.Vector3())).copy(next);
    const eye=this.walkEye;
    const speedNow=Math.hypot(this.walkVelocity.x,this.walkVelocity.z);
    const moving=speedNow>.05;
    if(moving) this.walkPhase+=dt*(running?13:9)*Math.min(1,speedNow/Math.max(pace,.1));
    this.walkerBlend=THREE.MathUtils.damp(this.walkerBlend,moving?1:0,10,dt);
    if(this.walker){
      this.walker.position.set(eye.x,this.jumpY,eye.z);
      this.walker.scale.y=THREE.MathUtils.damp(this.walker.scale.y,this.crouched?0.82:1,10,dt);
      this.walker.rotation.y=this.yaw;
      if (this.walkerBody) this.walkerBody.update(dt, Math.hypot(this.walkVelocity.x, this.walkVelocity.z));
      else animateWalker(this.walker,this.walkPhase,this.walkerBlend,running?1:0);
      this.walker.visible=this.walkView==='third';
    }
    const snap=this.walkSnap;this.walkSnap=false;
    if(this.walkView==='third'&&this.walker){
      // Third-person follow, the same chase the helicopter's outside view uses.
      // Pitch tilts the camera height so look input still answers here:
      // mouse up lowers the camera (view tilts up), mouse down raises it.
      if(Math.abs(this.camera.fov-WALK_FOV)>.01){this.camera.fov=THREE.MathUtils.damp(this.camera.fov,WALK_FOV,ZOOM_DAMPING,dt);this.camera.updateProjectionMatrix();}
      this.chase(eye.clone().add(new THREE.Vector3(0,-0.5,0)),this.yaw,4.2,THREE.MathUtils.clamp(2.0-this.pitch*1.4,.5,4.2),dt,snap);
    } else {
      // Lens zoom for close inspection, eased like the dolly.
      if(Math.abs(this.camera.fov-this.fovTarget)>.01){this.camera.fov=THREE.MathUtils.damp(this.camera.fov,this.fovTarget,ZOOM_DAMPING,dt);this.camera.updateProjectionMatrix();}
      this.camera.position.copy(eye);
      // Subtle head movement gives walking a sense of motion without rotating the horizon.
      // (stride bob + breathing already ride in eye.y via eyeHeightFor)
      this.controls.target.copy(eye).add(new THREE.Vector3(-Math.sin(this.yaw)*Math.cos(this.pitch),Math.sin(this.pitch),-Math.cos(this.yaw)*Math.cos(this.pitch)));
      this.camera.lookAt(this.controls.target);
    }
    this.talkMessageT=Math.max(0,this.talkMessageT-dt);
    this.status=this.waitingForWorld?'Loading nearby streets…'
      :this.talkMessageT>0?this.talkMessage
      :this.talkPromptText?this.talkPromptText
      :`Walking · WASD move · Shift run · Space jump · X crouch · E greet · C ${this.walkView==='third'?'first':'third'} person · Esc exit`;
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
        ground=new THREE.Vector3(x,EYE_HEIGHT,z);break;
      }
      if(ground)break;
    }
    if(!ground){this.status='No clear ground nearby · move away from buildings before exiting';return;}
    this.start('walk',this.latestWorld,this.latestPaths,{position:ground,yaw});
  }

  /** OVERHAUL PHASE 2: the player wears a Nepali cast archetype
   * matching the chosen character (hoodie/kurta/topi/...). */
  private makePlayerBody(): CharacterBody {
    const byModel: Partial<Record<CharacterModel, NepaliArchetypeId>> = {
      hoodie: 'hoodieYouth', casual: 'studentBoy', businessman: 'shopkeeper',
      farmer: 'elderTopi', worker: 'worker', adventurer: 'worker',
      'woman-casual': 'kurtaWoman', 'woman-dress': 'kurtaWoman', anne: 'kurtaWoman',
    };
    const arch = ARCHETYPE_BY_ID.get(byModel[this.playerModel] ?? 'hoodieYouth');
    return createCharacterBody(this.playerModel, PLAYER_HEIGHT, this.playerTint, arch);
  }

  refreshWalkerModel() {
    if (this.mode !== 'walk' || this.walkerBody || !this.walker || !charactersReady()) return;
    this.replaceWalkerBody();
  }

  /** Swap the visible walker for a fresh body built from
   * the current player customisation, keeping position,
   * facing and visibility. No-op outside walk mode. */
  private replaceWalkerBody() {
    if (this.mode !== 'walk' || !this.walker || !charactersReady()) return;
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
    this.walkerBody = this.makePlayerBody();
    this.walker = this.walkerBody.root;
    this.walker.position.copy(position);
    this.walker.rotation.copy(rotation);
    this.walker.visible = visible;
    this.objects.add(this.walker);
  }

  /** Settings panel: switch the player's character live. */
  setPlayerCharacter(model: CharacterModel) {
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
    this.keys.clear();this.cyclic={forward:0,lateral:0};this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.mode='map';
    this.walkerBody?.dispose();
    this.walkerBody=null;
    const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
    this.objects.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)geometries.add(m.geometry);if(m.material){if(Array.isArray(m.material))m.material.forEach(x=>materials.add(x));else materials.add(m.material);}});
    this.cockpit?.userData.dispose?.();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());this.objects.clear();
    this.talkPromptText='';this.talkMessage='';this.talkMessageT=0;this.jumpY=0;this.jumpVy=0;this.crouched=false;
    this.vehicle=null;this.cockpit=null;this.helicopter=null;this.flight=null;this.car=null;this.ride=null;this.walker=null;this.walkEye=null;this.route=[];this.distances=[];this.roadSegments=[];this.footprintCells.clear();
    if(this.saved){this.camera.position.copy(this.saved.position);this.controls.target.copy(this.saved.target);this.camera.near=this.saved.near;this.camera.fov=this.saved.fov;this.camera.updateProjectionMatrix();this.saved=null;}
    this.controls.enabled=true;this.controls.update();
  }
  dispose(){this.stop();this.abort.abort();this.scene.remove(this.objects);}
}
