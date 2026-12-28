import * as THREE from 'three';
import { loftBody } from './traffic';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { APP_ROOT } from '../config';
import { applyVehicleFinish } from './vehicleFinish';
import { patchCarPaintFlakes } from './carPaint';
import { ensureVertexNormals } from './gltfSafety';
import { PAINT_PARAMS, GLASS_PARAMS, CHROME_PARAMS, RUBBER_PARAMS, addContactShadow } from './vehicleRealism';

export type RideVehicleKind='tuktuk'|'bike';

/**
 * Real tuk-tuk body (user-supplied STL, Dec 2026). The source was one
 * connected 610k-triangle shell (no separate wheels), so it is painted
 * by height bands (black tyres / blue body / yellow canopy), decimated
 * with gltfpack to ~18k triangles and 65 KB at public/models/taxi.glb.
 * It replaces the procedural model for ride mode; physics constants
 * (wheelRadius/wheelbase) still come from the group userData below.
 */
let tukTukTemplate: THREE.Group | null = null;
let tukTukLoad: Promise<void> | null = null;

export function loadRideTukTuk(): Promise<void> {
  if (!tukTukLoad) {
    tukTukLoad = (async () => {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(new URL('models/taxi.glb', APP_ROOT).href);
      // taxi.glb ships without normals; lit + bloom then blanked the whole frame.
      ensureVertexNormals(gltf.scene);
      tukTukTemplate = gltf.scene as THREE.Group;
    })().catch((error: unknown) => {
      tukTukLoad = null;
      throw error;
    });
  }
  return tukTukLoad;
}

/** Local ride models in metres, forward -Z, up +Y, wheel contact at ground Y=0. */
export function createRideVehicle(kind:RideVehicleKind):THREE.Group {
  const root=new THREE.Group();root.name=`player-${kind}`;root.userData.wheelRadius=kind==='tuktuk'?.29:.32;root.userData.wheelbase=kind==='tuktuk'?1.86:1.56;
  const material=(color:string,roughness=.5,metalness=.15)=>new THREE.MeshStandardMaterial({color,roughness,metalness,envMapIntensity:.9});
  // R104: real clearcoat paint + chrome/rubber params (matte read dull).
  const paint=(color:string)=>new THREE.MeshPhysicalMaterial({color,...PAINT_PARAMS});
  const green=paint('#258d65'),yellow=paint('#edc455'),red=paint('#ba3d3b');
  const frame=material('#26313b',.5,.45),rubber=new THREE.MeshStandardMaterial({...RUBBER_PARAMS}),chrome=new THREE.MeshStandardMaterial({...CHROME_PARAMS});
  const seat=material('#332e2b',.9,0),shirt=material('#375b91',.8,0),pants=material('#293640',.9,0),skin=material('#ba855f',.85,0);
  const lamp=new THREE.MeshStandardMaterial({color:'#f7eed1',emissive:'#f5d89a',emissiveIntensity:.6});
  const tailLamp=new THREE.MeshStandardMaterial({color:'#d53939',emissive:'#ab1f25',emissiveIntensity:.45});
  const glass=new THREE.MeshPhysicalMaterial({...GLASS_PARAMS}); // R104 dark sharp glazing
  // R103 close-up finish seeded per ride kind.
  const finSeed=kind==='tuktuk'?97:103;
  applyVehicleFinish(green,'paint',finSeed);applyVehicleFinish(yellow,'paint',finSeed+1);
  applyVehicleFinish(red,'paint',finSeed+2);applyVehicleFinish(rubber,'rubber',finSeed+3);
  patchCarPaintFlakes(green,finSeed);patchCarPaintFlakes(yellow,finSeed+1);patchCarPaintFlakes(red,finSeed+2); // REALISM item 2
  applyVehicleFinish(chrome,'metal',finSeed+4);applyVehicleFinish(glass,'glass',finSeed+5);
  applyVehicleFinish(seat,'fabric',finSeed+6);applyVehicleFinish(frame,'plastic',finSeed+7);
  function mesh(g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=root){const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o;}
  const box=(w:number,h:number,d:number,m:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=root)=>mesh(new THREE.BoxGeometry(w,h,d),m,x,y,z,parent);
  function sphere(sx:number,sy:number,sz:number,m:THREE.Material,x:number,y:number,z:number,parent:THREE.Object3D=root,seg=14,rings=9){const o=mesh(new THREE.SphereGeometry(1,seg,rings),m,x,y,z,parent);o.scale.set(sx,sy,sz);return o;}
  function strut(a:[number,number,number],b:[number,number,number],radius:number,m:THREE.Material,parent:THREE.Object3D=root){const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),d=end.clone().sub(start);const o=mesh(new THREE.CylinderGeometry(radius,radius,d.length(),8),m,0,0,0,parent);o.position.copy(start).add(end).multiplyScalar(.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());return o;}
  function wheel(name:string,x:number,y:number,z:number,radius:number,width:number,parent:THREE.Object3D=root,fixedParent:THREE.Object3D=parent){
    const group=new THREE.Group();group.name=name;group.position.set(x,y,z);parent.add(group);
    // R90: lathe-profile tyre (rounded shoulders) + dished rim.
    const tirePts=[[.58,-.5],[.85,-.52],[.98,-.36],[1,-.14],[1,.14],[.98,.36],[.85,.52],[.58,.5]].map(([r,y])=>new THREE.Vector2(r*radius,y*width));
    const tire=mesh(new THREE.LatheGeometry(tirePts,20),rubber,0,0,0,group);tire.rotation.z=Math.PI/2;
    const rimPts=[[.16,-.42],[.5,-.5],[.58,-.28],[.58,.28],[.5,.5],[.16,.42]].map(([r,y])=>new THREE.Vector2(r*radius,y*width));
    const hub=mesh(new THREE.LatheGeometry(rimPts,16),chrome,0,0,0,group);hub.rotation.z=Math.PI/2;
    // R125: five alloy spokes, a hub cap and a valve stem give the spinning
    // wheel a readable, asymmetric pattern (the old 6-spoke wheel looked static).
    for(let i=0;i<5;i++){const a=i*Math.PI*2/5;strut([0,0,0],[0,Math.cos(a)*radius*.73,Math.sin(a)*radius*.73],.014,chrome,group);}
    const hubCap=mesh(new THREE.CylinderGeometry(radius*.17,radius*.17,width*.92,10),chrome,0,0,0,group);hubCap.rotation.z=Math.PI/2;hubCap.name='r125-hub-cap';
    const valve=mesh(new THREE.CylinderGeometry(.011,.011,.05,6),chrome,width*.22,radius*.66,0,group);valve.rotation.x=Math.PI/2;valve.name='r125-valve-stem';
    // R85: tread blocks, sidewall rings, brake disc + caliper.
    for(let i=0;i<12;i++){const a=i/12*Math.PI*2;const tb=box(width+.01,.022,.06,rubber,0,Math.cos(a)*(radius-.03),Math.sin(a)*(radius-.03),group);tb.name='r85-tread-block';tb.rotation.x=-a+(i%2?.16:-.16);}
    for(const fx of [-width/2,width/2]){const ring=mesh(new THREE.TorusGeometry(radius*.8,.01,6,24),rubber,fx,0,0,group);ring.name='r85-sidewall-ring';ring.rotation.y=Math.PI/2;}
    const disc=mesh(new THREE.CylinderGeometry(radius*.42,radius*.42,.018,18),chrome,width/2+.012,0,0,group);disc.name='r85-brake-disc';disc.rotation.z=Math.PI/2;
    // R125: dark dust spots on the disc make the spin visible, while the
    // caliper stays on the fork / frame (it must not turn with the wheel).
    for(let i=0;i<4;i++){const a=i/4*Math.PI*2;box(.022,.033,.033,frame,width/2+.022,Math.cos(a)*radius*.3,Math.sin(a)*radius*.3,group).name='r125-brake-hole';}
    const cal=box(.05,.09,.07,red,x+width/2+.02,y+radius*.34,z-radius*.2,fixedParent);cal.name='r85-brake-caliper';
    return group;
  }
  function rider(helmet:boolean,parent:THREE.Object3D,x:number,y:number,z:number){
    // R86 character uplift: face shading, helmet shell/visor/strap
    // or hair, jacket zip/collar/pocket, gripping fingers, boot
    // toe/sole. Plain colours only — no logos or text invented.
    const person=new THREE.Group();person.name='rider';person.userData.helmeted=helmet;person.position.set(x,y,z);parent.add(person);
    const torso=sphere(.19,.29,.14,shirt,0,.39,-.02,person);torso.rotation.x=-.12;
    const zip=box(.018,.42,.012,frame,0,.4,-.155,person);zip.name='r86-jacket-zip';zip.rotation.x=-.12;
    const collar=mesh(new THREE.TorusGeometry(.085,.022,6,14),frame,0,.64,-.05,person);collar.name='r86-collar';collar.rotation.x=Math.PI/2-.25;
    box(.09,.1,.014,material('#2c4a73',.85,0),-.1,.48,-.145,person).name='r86-chest-pocket';
    sphere(.105,.13,.1,skin,0,.77,-.06,person);
    const dark=material('#241a12',.9,0),lip=material('#8a5548',.85,0);
    sphere(.016,.02,.014,skin,0,.755,-.158,person).name='r86-nose';
    box(.04,.011,.01,lip,0,.705,-.15,person).name='r86-mouth';
    for(const side of [-1,1]){
      sphere(.013,.016,.008,dark,side*.04,.795,-.152,person).name='r86-eye';
      const brow=box(.04,.009,.008,dark,side*.04,.832,-.15,person);brow.name='r86-brow';brow.rotation.z=-side*.12;
      sphere(.02,.032,.014,skin,side*.105,.77,-.055,person).name='r86-ear';
    }
    if(helmet){
      sphere(.167,.17,.165,yellow,0,.80,-.05,person).name='r86-helmet-shell';
      const visor=sphere(.14,.075,.045,glass,0,.81,-.185,person);visor.name='r86-visor';
      box(.05,.014,.2,red,0,.965,-.05,person).name='r86-helmet-stripe';
      box(.2,.05,.06,yellow,0,.68,-.17,person).name='r86-chin-bar';
      for(const side of [-1,1]){
        box(.014,.16,.03,frame,side*.13,.7,-.08,person).name='r86-helmet-strap';
        box(.03,.012,.05,frame,side*.07,.945,-.13,person).name='r86-helmet-vent';
      }
    } else {
      sphere(.112,.06,.112,dark,0,.875,-.05,person).name='r86-hair';
      box(.15,.04,.03,dark,0,.86,-.145,person).name='r86-fringe';
      for(const side of [-1,1])box(.028,.12,.09,dark,side*.1,.82,-.04,person).name='r86-hair-side';
    }
    for(const side of [-1,1]){
      strut([side*.15,.57,-.03],[side*.22,.38,-.31],.058,shirt,person);
      const cuff=mesh(new THREE.TorusGeometry(.052,.016,6,12),frame,side*.235,.365,-.36,person);cuff.name='r86-cuff';cuff.rotation.x=1.1;
      strut([side*.22,.38,-.31],[side*.27,.33,-.56],.047,skin,person);
      sphere(.055,.047,.05,skin,side*.27,.33,-.56,person);
      for(let f=0;f<4;f++)sphere(.016,.02,.016,skin,side*.27+(f-1.5)*.024,.305,-.585,person).name='r86-finger';
      strut([side*.1,.12,.04],[side*.23,-.08,-.25],.075,pants,person);
      strut([side*.23,-.08,-.25],[side*.22,-.29,-.05],.061,pants,person);
      box(.13,.08,.23,rubber,side*.22,-.31,-.11,person);
      box(.135,.025,.24,frame,side*.22,-.355,-.11,person).name='r86-boot-sole';
      sphere(.062,.04,.07,rubber,side*.22,-.32,-.21,person).name='r86-boot-toe';
    }
    return person;
  }

  if(kind==='tuktuk'){
    if(tukTukTemplate){
      const body=tukTukTemplate.clone(true);
      body.traverse(o=>{if((o as THREE.Mesh).isMesh){o.castShadow=true;o.receiveShadow=true;
        // R104: GLB clone got no finish/env response — clone material,
        // satin paint response + seeded finish so it matches the world.
        const src=(o as THREE.Mesh).material as THREE.MeshStandardMaterial;
        if(src&&'roughness' in src){const m=src.clone();m.roughness=.38;m.metalness=.12;m.envMapIntensity=1.25;applyVehicleFinish(m,'paint',97);patchCarPaintFlakes(m as THREE.MeshPhysicalMaterial,97);(o as THREE.Mesh).material=m;}}});
      root.add(body);
      addContactShadow(root,1.45,2.65,.46);
      return root;
    }
    void loadRideTukTuk().catch(()=>undefined);
    box(1.26,.15,2.35,frame,0,.4,.08);
    // R90: lofted rear body + front cowl (rolled shoulders, tapered
    // nose) instead of stacked boxes; loft forward +Z, ride -Z.
    const rearBody=mesh(loftBody([[-.68,.58,.45,.9,.5],[0,.655,.44,.92,.56],[.68,.62,.46,.88,.52]],null),green,0,0,.54);
    rearBody.rotation.y=Math.PI;rearBody.name='r90-body-loft';
    const cowl=mesh(loftBody([[0,.6,.48,.72,.52],[.45,.55,.5,.85,.46],[.85,.4,.55,.95,.32],[1.05,.3,.62,.88,.22]],null),green,0,0,-.18);
    cowl.rotation.y=Math.PI;cowl.name='r90-cowl-loft';
    box(1.08,.11,.14,chrome,0,.45,-1.24);
    box(1.22,.12,.12,frame,0,.44,1.27);
    for(const side of [-1,1]){
      box(.09,.47,1.14,green,side*.63,.9,.63);
      box(.12,.18,.32,green,side*.64,.57,.86);
      box(.035,.09,1.38,yellow,side*.68,.84,.54);
      strut([side*.62,.95,-.78],[side*.62,1.89,-.6],.035,frame);
      strut([side*.64,.91,1.15],[side*.64,1.91,1.14],.038,frame);
      strut([side*.62,1.89,-.6],[side*.64,1.91,1.14],.03,frame);
      box(.14,.045,.45,chrome,side*.7,.43,.06);
      sphere(.09,.07,.04,lamp,side*.28,.85,-1.25);
      box(.16,.12,.04,tailLamp,side*.47,.67,1.246);
      strut([side*.57,1.34,-.75],[side*.78,1.43,-.84],.018,chrome);
      box(.14,.12,.035,frame,side*.78,1.45,-.85);
    }
    const canopy=mesh(loftBody([[-.98,.66,1.84,1.92,.56],[0,.715,1.86,1.97,.6],[.98,.66,1.84,1.92,.56]],null),yellow,0,0,.29);
    canopy.rotation.y=Math.PI;canopy.name='canopy';
    box(1.24,.08,.12,yellow,0,1.81,-.69);
    const windscreen=box(1.15,.68,.025,glass,0,1.45,-.73);windscreen.rotation.x=-.13;windscreen.name='windscreen';
    box(.026,.72,.025,frame,0,1.46,-.738);
    strut([-.05,1.18,-.8],[.32,1.42,-.8],.012,frame);
    box(1.14,.11,.49,seat,0,.9,.68);box(1.14,.37,.12,seat,0,1.1,.95);
    box(.47,.1,.43,seat,0,.86,-.32);box(.44,.37,.1,seat,0,1.05,-.07);
    box(1.16,.19,.07,green,0,1.53,1.21);
    box(.54,.19,.04,chrome,0,.62,1.29);
    wheel('wheel-rear-left',-.62,.29,.84,.29,.17);wheel('wheel-rear-right',.62,.29,.84,.29,.17);
    const steering=new THREE.Group();steering.name='steering';steering.position.set(0,.29,-1.02);root.add(steering);
    wheel('wheel-front',0,0,0,.29,.18,steering);
    for(const side of [-1,1])strut([side*.105,0,0],[side*.105,.65,.12],.026,chrome,steering);
    strut([0,.56,.11],[0,.86,.21],.026,frame,steering);
    strut([-.28,.86,.21],[.28,.86,.21],.023,chrome,steering);
    // R85 tempu: indicators, plain plates, mudflaps, bench seams,
    // canopy drip trim, exhaust tip.
    for(const side of [-1,1]){
      const ind=box(.1,.07,.04,material('#c77414',.4,.1),side*.52,.82,-1.24);ind.name='r85-indicator-front';
      const indR=box(.1,.07,.04,material('#c77414',.4,.1),side*.6,.67,1.25);indR.name='r85-indicator-rear';
      const mf=box(.2,.26,.025,frame,side*.62,.2,1.18);mf.name='r85-mudflap';
      box(.015,.02,.42,frame,side*.28,.965,.68).name='r85-bench-seam';
      box(.04,.04,1.96,yellow,side*.71,1.89,.29).name='r85-canopy-trim';
    }
    box(.44,.13,.025,chrome,0,.5,-1.26).name='r85-plate-front-plain';
    const ex=mesh(new THREE.CylinderGeometry(.035,.04,.16,10),chrome,.42,.3,1.24);ex.name='r85-exhaust';ex.rotation.x=Math.PI/2;
    rider(false,root,0,.72,-.35);
  }else{
    wheel('wheel-rear',0,.32,.77,.32,.16);
    const steering=new THREE.Group();steering.name='steering';steering.position.set(0,.32,-.79);root.add(steering);
    wheel('wheel-front',0,0,0,.32,.13,steering);
    for(const side of [-1,1]){
      // Telescopic fork: chrome lower leg, slimmer upper tube, triple clamp.
      strut([side*.09,0,0],[side*.09,.30,.097],.033,chrome,steering);
      strut([side*.09,.30,.097],[side*.09,.62,.2],.023,chrome,steering);
      strut([side*.10,.62,.2],[side*.34,.7,.34],.022,chrome,steering);
      box(.14,.045,.05,rubber,side*.32,.71,.34,steering);
      strut([side*.28,.72,.34],[side*.37,.89,.38],.012,chrome,steering);
      sphere(.065,.045,.018,frame,side*.37,.91,.38,steering);
      strut([side*.11,.38,-.37],[side*.14,.42,.7],.036,frame);
      strut([side*.12,.42,.65],[side*.13,.77,.34],.028,chrome);
      box(.23,.075,.13,frame,side*.21,.42,.13);
    }
    for(let y=.48;y<.7;y+=.045)box(.38,.016,.3,chrome,0,y,.03).name='r125-engine-fin';
    box(.24,.05,.075,frame,0,.60,.195,steering).name='r125-triple-clamp';
    strut([0,.82,-.5],[0,.61,.38],.045,frame);strut([0,.61,.38],[0,.9,.26],.04,frame);
    sphere(.235,.185,.36,red,0,.83,-.23);
    box(.34,.11,.68,seat,0,.91,.36);box(.29,.11,.24,red,0,.84,.78);
    const fender=sphere(.12,.045,.28,red,0,.66,-.79,steering);fender.position.y=.36;fender.position.z=0;
    sphere(.12,.09,.31,red,0,.68,.75);
    const engine=mesh(new THREE.CylinderGeometry(.17,.17,.33,14),frame,0,.54,.03);engine.rotation.z=Math.PI/2;
    strut([.16,.49,-.2],[.25,.37,.49],.026,chrome);
    const exhaust=mesh(new THREE.CylinderGeometry(.055,.075,.92,12),chrome,.26,.4,.5);exhaust.rotation.x=Math.PI/2;exhaust.name='r126-exhaust-muffler';
    const tankCap=mesh(new THREE.CylinderGeometry(.042,.042,.028,14),chrome,0,1.015,-.23);tankCap.name='r126-tank-cap';
    // R125 bike head: round headlamp in a dark bucket with a chrome bezel,
    // a glowing lens and a real SpotLight beam. Explore switches the lens, the
    // glow and the beam on/off (L key or the lobby bike settings).
    const bucket=sphere(.13,.13,.105,frame,0,.565,.06,steering,10,8);bucket.name='r125-headlight-bucket';
    const bezel=mesh(new THREE.TorusGeometry(.115,.013,6,20),chrome,0,.565,-.025,steering);bezel.name='r125-headlight-bezel';
    const headlamp=new THREE.MeshStandardMaterial({color:'#f7eed1',emissive:'#ffe9b0',emissiveIntensity:2.4});
    const lens=sphere(.1,.1,.04,headlamp,0,.565,-.04,steering,10,6);lens.name='r125-headlight-lens';
    const glow=sphere(.115,.115,.014,new THREE.MeshBasicMaterial({color:'#fff3c4',transparent:true,opacity:.55,depthWrite:false,blending:THREE.AdditiveBlending}),0,.565,-.082,steering,10,6);glow.name='r125-headlight-glow';
    const beam=new THREE.SpotLight('#fff1c9',0,26,.48,.6,1.1);
    beam.name='r125-headlight-beam';beam.position.set(0,.565,-.07);beam.castShadow=false;steering.add(beam);
    const beamTarget=new THREE.Object3D();beamTarget.name='r125-headlight-target';beamTarget.position.set(0,-.25,-14);steering.add(beamTarget);beam.target=beamTarget;
    root.userData.headlamp=headlamp;root.userData.headlightGlow=glow;root.userData.headlight=beam;
    box(.17,.055,.07,frame,0,.7,.075,steering).name='r125-instrument-pod';
    box(.12,.03,.012,material('#9fe8ff',.25,.1),0,.705,.038,steering).name='r125-instrument-glass';
    box(.17,.08,.045,tailLamp,0,.84,1.0);
    box(.18,.14,.028,chrome,0,.65,1.0);
    // R85 moto: indicators, chain run, plain front plate, tank pad,
    // seat stitching, exhaust bore.
    const amber=material('#c77414',.4,.1);
    for(const side of [-1,1]){
      // Front indicators sit on short stalks beside the headlamp (were floating
      // in front of the bike in the old coordinates).
      box(.07,.016,.016,chrome,side*.145,.55,.015,steering).name='r125-indicator-stalk';
      const ind=sphere(.03,.027,.03,amber,side*.188,.55,0,steering,8,6);ind.name='r85-indicator-front';
      const indR=box(.09,.06,.04,amber,side*.2,.82,.98);indR.name='r85-indicator-rear';
      box(.015,.02,.6,frame,side*.1,.97,.36).name='r85-seat-stitch';
    }
    strut([-.14,.36,.72],[-.14,.4,.05],.022,frame).name='r85-chain';
    strut([-.14,.28,.72],[-.14,.3,.05],.022,frame).name='r85-chain';
    box(.205,.13,.014,frame,0,.46,-.182,steering).name='r125-plate-front-rim';
    box(.19,.115,.022,material('#e5e7eb',.45,.1),0,.46,-.19,steering).name='r85-plate-front-plain';
    sphere(.13,.05,.2,frame,0,.96,-.18).name='r85-tank-pad';
    const bore=mesh(new THREE.CylinderGeometry(.04,.04,.02,12),frame,.26,.4,.965);bore.name='r85-exhaust-bore';bore.rotation.x=Math.PI/2;
    rider(true,root,0,.77,.22);
    // R104 bike close-up: tank knee pads, fork gaiters, chain guard,
    // exhaust heat shield, rear shock springs.
    for(const side of [-1,1]){
      const pad=sphere(.035,.09,.16,rubber,side*.225,.82,-.2);pad.name='r104-knee-pad';
      for(let i=0;i<4;i++){const tt=.18+i*.09;const g=mesh(new THREE.TorusGeometry(.04,.013,6,12),rubber,side*.09,.62*tt,.2*tt,steering);g.name='r104-fork-gaiter';g.rotation.x=-Math.atan2(.62,.2);}
      for(let i=0;i<5;i++){const sp=mesh(new THREE.TorusGeometry(.045,.011,6,12),red,side*.135,.48+i*.07,.6-i*.055);sp.name='r104-shock-spring';sp.rotation.x=.65;}
    }
    box(.03,.13,.62,frame,-.16,.36,.38).name='r104-chain-guard';
    box(.02,.09,.5,chrome,.335,.43,.58).name='r104-heat-shield';
  }
  addContactShadow(root,kind==='tuktuk'?1.45:.55,kind==='tuktuk'?2.65:2.15,.44);
  return root;
}
