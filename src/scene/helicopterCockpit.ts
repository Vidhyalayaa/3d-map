import * as THREE from 'three';
import { createCockpitTelemetry, updateCockpitTelemetry } from './cockpitTelemetry';

export interface HelicopterCockpitState {
  speed: number; altitude: number; verticalSpeed: number; rotorSpeed: number;
  pitch: number; roll: number; yaw: number;
  forward: number; lateral: number; lift: number;
  /** OVERHAUL PHASE 7 (§13): compass heading + warning state. */
  heading?: number; warning?: boolean; damage?: number;
}

/** Camera-local cockpit. The clear windscreen faces -Z; instruments face the pilot (+Z). */
export function createHelicopterCockpit(): THREE.Group {
  const root=new THREE.Group();root.name='helicopter-cockpit';
  const textures:THREE.Texture[]=[];
  const mat=(color:string)=>new THREE.MeshBasicMaterial({color,fog:false,toneMapped:false});
  const shell=mat('#2b3945'),trim=mat('#667480'),rubber=mat('#16212b'),steel=mat('#b8c8d1'),white=mat('#f0f3e9'),amber=mat('#e6b85d');
  function mesh(g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=root){
    const object=new THREE.Mesh(g,m);object.position.set(x,y,z);object.frustumCulled=false;parent.add(object);return object;
  }
  const box=(w:number,h:number,d:number,m:THREE.Material,x:number,y:number,z:number,parent:THREE.Object3D=root)=>mesh(new THREE.BoxGeometry(w,h,d),m,x,y,z,parent);
  function roundedPanel(w:number,h:number,d:number,m:THREE.Material,x:number,y:number,z:number){
    const r=Math.min(.035,h/4),a=-w/2,b=-h/2,shape=new THREE.Shape();
    shape.moveTo(a+r,b);shape.lineTo(a+w-r,b);shape.quadraticCurveTo(a+w,b,a+w,b+r);
    shape.lineTo(a+w,b+h-r);shape.quadraticCurveTo(a+w,b+h,a+w-r,b+h);
    shape.lineTo(a+r,b+h);shape.quadraticCurveTo(a,b+h,a,b+h-r);
    shape.lineTo(a,b+r);shape.quadraticCurveTo(a,b,a+r,b);
    const geo=new THREE.ExtrudeGeometry(shape,{depth:Math.max(.005,d-.02),bevelEnabled:true,bevelThickness:.01,bevelSize:.01,bevelSegments:2,curveSegments:4});
    geo.translate(0,0,-d/2+.01);return mesh(geo,m,x,y,z);
  }
  function tube(a:THREE.Vector3,b:THREE.Vector3,r:number,m:THREE.Material,parent:THREE.Object3D=root){
    const d=b.clone().sub(a),object=mesh(new THREE.CylinderGeometry(r,r,d.length(),10),m,0,0,0,parent);
    object.position.copy(a).add(b).multiplyScalar(.5);object.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());return object;
  }
  function text(value:string,w:number,h:number,x:number,y:number,z:number,color='#d7dfdc',parent:THREE.Object3D=root){
    if(typeof document==='undefined'||typeof document.createElement!=='function')return;
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    ctx.clearRect(0,0,512,96);ctx.fillStyle=color;ctx.font='500 64px monospace';ctx.textAlign='center';ctx.textBaseline='middle';
    const measured=ctx.measureText(value).width;ctx.translate(256,48);ctx.scale(440/Math.max(1,measured),1);ctx.fillText(value,0,0);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.anisotropy=8;textures.push(texture);
    mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,fog:false,toneMapped:false}),x,y,z,parent);
  }

  const panelStart=root.children.length;
  // Glareshield, contoured instrument binnacle, and the lower radio pedestal.
  roundedPanel(2.12,.46,.22,shell,0,-.71,-1.13);
  roundedPanel(2.18,.06,.28,rubber,0,-.459,-1.1);
  roundedPanel(1.84,.335,.026,trim,0,-.655,-.998);
  // Narrow seams and fasteners define removable instrument plates.
  for(const x of [-.9,.12,.9])box(.006,.295,.004,rubber,x,-.655,-.977);
  for(const x of [-.88,.88])for(const y of [-.51,-.795]){
    mesh(new THREE.CircleGeometry(.009,10),steel,x,y,-.975);box(.011,.002,.002,rubber,x,y,-.972);
  }
  box(.47,.45,.38,shell,0,-1.0,-.89);
  box(.39,.32,.028,rubber,0,-.95,-.685);
  text('VNMN  /  LIGHT TURBINE',.55,.035,0,-.44,-.925,'#9eadb6');

  const dashboardParts=root.children.slice(panelStart);
  for(const object of dashboardParts){object.position.y+=.21;object.position.z-=.19;}

  // Thin real geometry leaves the centre of the windshield open to the world.
  for(const side of [-1,1]){
    tube(new THREE.Vector3(side*1.11,-.49,-1.02),new THREE.Vector3(side*1.36,.79,-1.07),.041,shell);
    tube(new THREE.Vector3(side*1.18,-.49,-.87),new THREE.Vector3(side*1.58,.74,-.65),.025,trim);
    box(.08,1.12,.12,shell,side*1.51,.0,-.68);
    box(.4,.13,.1,shell,side*.98,.78,-1.05);
    // Door armrest and handle, visible at the edge without blocking the windshield.
    box(.24,.11,.64,rubber,side*1.13,-.72,-.56);
    tube(new THREE.Vector3(side*1.08,-.53,-.85),new THREE.Vector3(side*1.08,-.53,-.55),.016,steel);
  }
  tube(new THREE.Vector3(0,-.41,-1.2),new THREE.Vector3(0,.82,-1.22),.009,trim);
  box(2.8,.105,.2,shell,0,.82,-1.08);
  box(.36,.1,.08,rubber,0,.745,-1.03);
  // Wiper parked across the lower windscreen.
  tube(new THREE.Vector3(.05,-.4,-1.23),new THREE.Vector3(.36,-.27,-1.23),.009,trim);
  tube(new THREE.Vector3(.36,-.27,-1.23),new THREE.Vector3(.73,-.25,-1.23),.007,rubber);

  const instrumentsStart=root.children.length;
  function gauge(name:string,label:string,x:number,y:number,min:number,max:number,r=.118){
    const group=new THREE.Group();group.name=name;group.position.set(x,y,-.96);root.add(group);
    mesh(new THREE.CircleGeometry(r,48),rubber,0,0,0,group);
    const ring=mesh(new THREE.RingGeometry(r-.007,r+.003,48),steel,0,0,.002,group);ring.name='gauge-bezel';
    mesh(new THREE.CircleGeometry(r-.013,48),mat('#111e25'),0,0,.003,group);
    const reflection=new THREE.MeshBasicMaterial({color:'#d8f2ff',transparent:true,opacity:.13,depthWrite:false,fog:false,toneMapped:false});
    mesh(new THREE.RingGeometry(r-.024,r-.02,24,.45,1.1),reflection,0,0,.034,group);
    for(const sx of [-1,1])for(const sy of [-1,1]){
      mesh(new THREE.CircleGeometry(.004,8),steel,sx*(r-.035),sy*(r-.035),.006,group);
      box(.005,.001,.001,rubber,sx*(r-.035),sy*(r-.035),.007,group);
    }
    for(let i=0;i<=10;i++){
      const angle=(-130+i*26)*Math.PI/180;
      const tick=box(i%5===0?.006:.003,i%5===0?.022:.012,.002,white,-Math.sin(angle)*(r-.029),Math.cos(angle)*(r-.029),.006,group);tick.rotation.z=angle;
    }
    const needle=new THREE.Group();needle.name=`${name}-needle`;needle.userData.range=[min,max];group.add(needle);
    box(.006,r-.041,.003,white,0,(r-.041)/2-.006,.012,needle);
    mesh(new THREE.CircleGeometry(.012,12),amber,0,0,.017,group);
    text(label,.14,.023,0,-r*.44,.02,'#a8b9bc',group);
    for(let i=0;i<4;i++){const a=(130-i*260/3)*Math.PI/180;const value=Math.round(min+(max-min)*i/3);text(String(value),.045,.02,-Math.sin(a)*(r-.052),Math.cos(a)*(r-.052),.021,'#b5c2c3',group);}
    return group;
  }
  gauge('airspeed','KM/H',-.66,-.615,0,180);
  gauge('altitude','METRES',-.36,-.615,0,900);
  // Phase 7: vertical speed + rotor RPM small gauges at the panel
  // edge, compass card above the copilot display, warning lamp
  // above the airspeed gauge (damage / vortex-ring / engine fail).
  gauge('vertical-speed','M/S',-.93,-.615,-10,10,.085);
  gauge('rotor-rpm','ROTOR %',-.93,-.85,0,110,.085);
  const compass=gauge('compass','HDG',.51,-.355,0,360,.085);
  compass.name='compass';
  const warnLamp=mesh(new THREE.CircleGeometry(.032,20),mat('#5a2d28'),-.66,-.355,-.955);
  warnLamp.name='cockpit-warning';
  mesh(new THREE.RingGeometry(.032,.038,20),steel,-.66,-.355,-.954);
  text('WARN',.12,.022,-.66,-.405,-.95,'#a8b9bc');
  // Compact copilot display shows exact simulated flight and pilot-input values.
  roundedPanel(.77,.28,.03,rubber,.51,-.615,-.95);
  for(const x of [.145,.875])for(const y of [-.735,-.495])mesh(new THREE.CircleGeometry(.004,8),steel,x,y,-.929);
  const monitor=createCockpitTelemetry();monitor.name='cockpit-live-monitor';monitor.position.set(.51,-.615,-.92);root.add(monitor);

  // Attitude indicator: moving horizon, roll card and fixed aircraft reference.
  const attitude=new THREE.Group();attitude.name='attitude';attitude.position.set(0,-.615,-.96);root.add(attitude);
  mesh(new THREE.CircleGeometry(.12,48),rubber,0,0,0,attitude);
  const horizon=new THREE.Group();horizon.name='attitude-horizon';attitude.add(horizon);
  mesh(new THREE.CircleGeometry(.106,48,0,Math.PI),mat('#5b8f9e'),0,0,.006,horizon);
  mesh(new THREE.CircleGeometry(.106,48,Math.PI,Math.PI),mat('#94724f'),0,0,.006,horizon);
  box(.208,.003,.002,white,0,0,.009,horizon);
  for(const y of [-.05,-.025,.025,.05])box(y===.025||y===-.025?.06:.035,.002,.003,white,0,y,.01,horizon);
  const pitchbar=box(.07,.004,.004,amber,0,0,.025,attitude);pitchbar.name='attitude-pitch';
  box(.04,.006,.004,amber,-.055,0,.025,attitude);box(.04,.006,.004,amber,.055,0,.025,attitude);
  mesh(new THREE.RingGeometry(.108,.12,48),steel,0,0,.03,attitude);

  // Avionics stack and guarded switches along the bottom of the panel.
  box(.62,.055,.014,rubber,0,-.812,-.97);
  text('FLIGHT DATA  /  LIVE',.45,.025,0,-.812,-.955,'#83c4a5');
  for(let i=0;i<7;i++){
    const x=-.75+i*.25;
    box(.083,.05,.012,rubber,x,-.825,-.963);
    const toggle=box(.01,.032,.025,steel,x,-.825,-.943);toggle.rotation.x=.35;
    text(['BATT','GEN','FUEL','LIGHT','PITOT','RADIO','AUX'][i],.14,.018,x,-.872,-.944,'#9cabb2');
  }
  // Ribbed trim knobs below the display and analog instruments.
  for(const x of [-.69,-.36,.19,.81]){
    const knob=mesh(new THREE.CylinderGeometry(.021,.024,.028,12),rubber,x,-.785,-.923);knob.rotation.x=Math.PI/2;
    mesh(new THREE.CircleGeometry(.016,12),trim,x,-.785,-.906);
    box(.003,.014,.002,white,x,-.780,-.903);
  }
  text('MASTER',.21,.027,0,-.916,-.66,'#9cabb2');
  box(.08,.075,.035,mat('#a53e34'),0,-.98,-.65);

  for(const object of root.children.slice(instrumentsStart)){object.position.y+=.21;object.position.z-=.19;}

  // Reduce the panel footprint without scaling the windshield or world view.
  const dashboardObjects=[...dashboardParts,...root.children.slice(instrumentsStart)];
  const dashboard=new THREE.Group();dashboard.name='cockpit-dashboard';root.add(dashboard);
  for(const object of dashboardObjects)dashboard.add(object);
  dashboard.scale.set(.67,.67,1);dashboard.position.y=-.15;

  // A cyclic grip in front of the pilot, plus the collective at the left side.
  const cyclic=new THREE.Group();cyclic.name='cockpit-cyclic';cyclic.position.set(.76,-.91,-.91);root.add(cyclic);
  tube(new THREE.Vector3(0,0,0),new THREE.Vector3(0,.34,-.13),.023,steel,cyclic);
  const grip=box(.065,.12,.07,rubber,0,.36,-.13,cyclic);grip.rotation.x=-.2;
  box(.023,.017,.008,mat('#a74635'),.02,.403,-.17,cyclic);
  for(const y of [.325,.345,.365])box(.07,.004,.073,trim,0,y,-.13,cyclic);
  box(.018,.018,.012,steel,-.022,.39,-.17,cyclic);
  const collective=new THREE.Group();collective.name='cockpit-collective';collective.position.set(-.67,-.80,-.93);root.add(collective);
  tube(new THREE.Vector3(0,0,0),new THREE.Vector3(0,.13,-.25),.025,steel,collective);
  tube(new THREE.Vector3(0,.13,-.21),new THREE.Vector3(0,.13,-.36),.041,rubber,collective);
  // Root owns the canvas textures; Explore disposes geometries/materials separately.
  root.userData.dispose=()=>{textures.forEach(texture=>texture.dispose());monitor.userData.dispose?.();};
  return root;
}

export function updateHelicopterCockpit(root:THREE.Group,state:HelicopterCockpitState):void {
  const monitor=root.getObjectByName('cockpit-live-monitor') as THREE.Mesh|undefined;
  if(monitor)updateCockpitTelemetry(monitor,state);
  const values:Record<string,number>={airspeed:state.speed*3.6,altitude:state.altitude,'vertical-speed':state.verticalSpeed,'rotor-rpm':state.rotorSpeed*100};
  for(const [name,value] of Object.entries(values)){
    const needle=root.getObjectByName(`${name}-needle`);if(!needle)continue;
    const [min,max]=needle.userData.range as [number,number];
    needle.rotation.z=(130-THREE.MathUtils.clamp((value-min)/(max-min),0,1)*260)*Math.PI/180;
  }
  const compassNeedle=root.getObjectByName('compass-needle');
  if(compassNeedle)compassNeedle.rotation.z=-((state.heading??0)*Math.PI/180);
  const warn=root.getObjectByName('cockpit-warning') as THREE.Mesh|undefined;
  if(warn){const m=warn.material as THREE.MeshBasicMaterial;m.color.set(state.warning?'#ff5347':'#5a2d28');}
  const horizon=root.getObjectByName('attitude-horizon');if(horizon)horizon.rotation.z=-state.roll;
  const pitch=root.getObjectByName('attitude-pitch');if(pitch)pitch.position.y=THREE.MathUtils.clamp(-state.pitch*.1,-.065,.065);
  const cyclic=root.getObjectByName('cockpit-cyclic');if(cyclic){cyclic.rotation.x=state.forward*.16;cyclic.rotation.z=-state.lateral*.16;}
  const collective=root.getObjectByName('cockpit-collective');if(collective)collective.rotation.x=-state.lift*.2;
}
