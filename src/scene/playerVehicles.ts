import * as THREE from 'three';

export type PlayerVehicleKind = 'helicopter' | 'jet' | 'car';

/** Lightweight player models in metres. Local forward is -Z and up is +Y. */
export function createPlayerVehicle(kind: PlayerVehicleKind): THREE.Group {
  const root = new THREE.Group();
  root.name = `player-${kind}`;
  const paint = new THREE.MeshStandardMaterial({ color: kind === 'helicopter' ? '#f2b34d' : kind === 'jet' ? '#e8edf5' : '#36c8c0', roughness: .38, metalness: .25 });
  const dark = new THREE.MeshStandardMaterial({ color: '#202b40', roughness: .65, metalness: .25 });
  const glass = new THREE.MeshStandardMaterial({ color: '#79b3d1', roughness: .13, metalness: .65, emissive: '#18374a', emissiveIntensity: .25 });
  const trim = new THREE.MeshStandardMaterial({ color: '#cbd4df', roughness: .35, metalness: .65 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#111722', roughness: .95 });
  const red = new THREE.MeshStandardMaterial({ color: '#ef5365', emissive: '#e32543', emissiveIntensity: .7 });
  const white = new THREE.MeshStandardMaterial({ color: '#e1f9ff', emissive: '#d7f5ff', emissiveIntensity: 1.2 });

  function mesh(geo: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], x=0, y=0, z=0, parent: THREE.Object3D=root) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true; parent.add(m);
    return m;
  }
  const box = (w:number,h:number,d:number,mat:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=root) => mesh(new THREE.BoxGeometry(w,h,d),mat,x,y,z,parent);
  const ellipsoid = (r:number,sx:number,sy:number,sz:number,mat:THREE.Material,x=0,y=0,z=0) => {
    const m=mesh(new THREE.SphereGeometry(r,16,10),mat,x,y,z); m.scale.set(sx,sy,sz); return m;
  };
  function strut(a:THREE.Vector3,b:THREE.Vector3,r:number,mat:THREE.Material,parent:THREE.Object3D=root) {
    const delta=b.clone().sub(a);
    const m=mesh(new THREE.CylinderGeometry(r,r,delta.length(),8),mat,0,0,0,parent);
    m.position.copy(a).add(b).multiplyScalar(.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
    return m;
  }
  /** Horizontal polygon with its thin side along Y. */
  function wing(points:[number,number][], thickness:number,mat:THREE.Material,y:number) {
    const shape=new THREE.Shape(); shape.moveTo(...points[0]); points.slice(1).forEach(p=>shape.lineTo(...p)); shape.closePath();
    const g=new THREE.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false,steps:1});
    g.rotateX(Math.PI/2); g.translate(0,thickness/2,0);
    return mesh(g,mat,0,y,0);
  }

  if(kind==='helicopter') {
    // A light turbine helicopter, authored in metres. Glazing is part of the
    // cabin shell rather than an overlapping glass sphere.
    const ivory=new THREE.MeshPhysicalMaterial({color:'#e7e6df',roughness:.28,metalness:.18,clearcoat:.75,clearcoatRoughness:.2});
    const graphite=new THREE.MeshStandardMaterial({color:'#26323c',roughness:.4,metalness:.32});
    const accent=new THREE.MeshStandardMaterial({color:'#dfad41',roughness:.32,metalness:.25});
    const glazing=new THREE.MeshPhysicalMaterial({color:'#254555',roughness:.1,metalness:.38,clearcoat:1,clearcoatRoughness:.08});
    const green=new THREE.MeshStandardMaterial({color:'#7cd6b8',emissive:'#37b68d',emissiveIntensity:.8});
    // z, half-width, half-height, centre-Y. The nose sweeps into a tapered cabin.
    const stations=[[-2.35,.06,.1,-.24],[-2.04,.57,.43,-.14],[-1.45,.91,.75,-.02],[-.5,1.02,.86,0],[.55,.94,.79,.02],[1.25,.66,.57,.08],[1.8,.3,.29,.14]];
    const segments=40,vertices:number[]=[],indices:number[]=[],surfaceIndices:number[][]=[[],[],[]];
    for(const [z,w,h,cy] of stations)for(let j=0;j<=segments;j++){
      const angle=j/segments*Math.PI*2;vertices.push(Math.sin(angle)*w,cy+Math.cos(angle)*h,z);
    }
    const cabinGeometry=new THREE.BufferGeometry();
    cabinGeometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    for(let i=0;i<stations.length-1;i++)for(let j=0;j<segments;j++){
      const a=i*(segments+1)+j,b=a+segments+1;
      // Elliptic loft winding faces outward; paint forms the roof and window pillars.
      const faces=[a,b,a+1,b,b+1,a+1];
      const angle=(j+.5)/segments*Math.PI*2;
      const upper=Math.cos(angle)>.12;
      const windshield=i===1&&upper&&Math.abs(Math.sin(angle))>.1;
      const windows=(i===2||i===3)&&upper&&Math.abs(Math.sin(angle))>.42;
      surfaceIndices[windshield||windows?2:Math.cos(angle)<-.42?1:0].push(...faces);
    }
    surfaceIndices.forEach((faces,material)=>{cabinGeometry.addGroup(indices.length,faces.length,material);indices.push(...faces);});
    cabinGeometry.setIndex(indices);cabinGeometry.computeVertexNormals();
    mesh(cabinGeometry,[ivory,graphite,glazing]);
    function tube(points:number[][],radius:number,material:THREE.Material,parent:THREE.Object3D=root){
      return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p as [number,number,number]))),Math.max(8,points.length*3),radius,6,false),material,0,0,0,parent);
    }
    // Rubber window seals and narrow painted pillars make the glazing read as panels.
    for(const side of [-1,1]){
      tube([[side*.59,.25,-2.03],[side*.83,.52,-1.45],[side*.91,.59,-.5],[side*.84,.56,.55]],.026,graphite);
      tube([[side*.58,-.1,-2.04],[side*.91,.08,-1.45],[side*1.025,.12,-.5],[side*.95,.13,.55]],.025,graphite);
      tube([[side*.91,.12,-.5],[side*.94,.42,-.5],[side*.91,.59,-.5],[side*.69,.68,-.5]],.037,ivory);
      // Rear cabin door and lower equipment access seam.
      tube([[side*.84,.56,.55],[side*.95,.13,.55],[side*.88,-.36,.59],[side*.74,-.48,1.0]],.019,graphite);
      box(.035,.045,.24,trim,side*.97,-.05,.15);
      tube([[side*.81,-.37,-1.3],[side*.94,-.4,-.4],[side*.85,-.35,.7],[side*.6,-.21,1.3]],.045,accent);
      // Tubular gear with upward swept skid noses; rubber steps stay close to cabin.
      strut(new THREE.Vector3(side*.65,-.5,-1.0),new THREE.Vector3(side*1.12,-1.1,-.82),.052,trim);
      strut(new THREE.Vector3(side*.61,-.42,.78),new THREE.Vector3(side*1.12,-1.1,.72),.052,trim);
      tube([[side*1.12,-.9,-2.05],[side*1.12,-1.1,-1.72],[side*1.12,-1.12,-.8],[side*1.12,-1.12,.8],[side*1.12,-1.1,1.45]],.075,graphite);
      box(.16,.055,.6,rubber,side*1.13,-1.02,-.25);
      // Engine air intake and cooling louvres above the rear cabin.
      const intake=ellipsoid(1,.17,.19,.46,graphite,side*.46,.88,.58);
      intake.name='engine-intake';
      for(let z=.38;z<.91;z+=.12)box(.05,.16,.022,trim,side*.59,.91,z);
      mesh(new THREE.SphereGeometry(.075,10,8),side<0?red:green,side*.96,.12,.74);
    }
    tube([[0,.61,-1.83],[0,.77,-1.45],[0,.89,-.5]],.035,ivory);
    // Turbine cowling and an open, dark exhaust outlet.
    ellipsoid(1,.61,.39,.94,ivory,0,.75,.7);
    const exhaust=mesh(new THREE.CylinderGeometry(.18,.21,.53,16,1,true),trim,0,.91,1.56);exhaust.rotation.x=Math.PI/2;
    mesh(new THREE.CircleGeometry(.155,16),rubber,0,.91,1.82);
    // Thin tapered boom rises toward the tail; its narrow end is aft.
    const boomStart=new THREE.Vector3(0,.18,1.38),boomEnd=new THREE.Vector3(0,.52,5.68),delta=boomEnd.clone().sub(boomStart);
    const boom=mesh(new THREE.CylinderGeometry(.115,.3,delta.length(),18),ivory);
    boom.position.copy(boomStart).add(boomEnd).multiplyScalar(.5);boom.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
    const band=mesh(new THREE.CylinderGeometry(.145,.16,.4,18),accent,0,.48,5.15);band.rotation.x=Math.PI/2;
    wing([[-.1,4.18],[-1.45,4.65],[-1.4,5.0],[-.1,4.75]],.065,graphite,.44);
    wing([[.1,4.18],[1.45,4.65],[1.4,5.0],[.1,4.75]],.065,graphite,.44);
    const finShape=new THREE.Shape();finShape.moveTo(4.85,.46);finShape.lineTo(5.35,1.65);finShape.lineTo(5.8,1.73);finShape.lineTo(5.65,.34);finShape.lineTo(5.89,-.3);finShape.lineTo(5.5,-.3);finShape.closePath();
    const finGeometry=new THREE.ExtrudeGeometry(finShape,{depth:.09,bevelEnabled:false});finGeometry.rotateY(-Math.PI/2);finGeometry.translate(.045,0,0);mesh(finGeometry,ivory);
    box(.1,.12,.34,accent,0,1.55,5.57);
    // Mast, swashplate and articulated hub, with four tapered aerofoil blades.
    strut(new THREE.Vector3(0,.84,0),new THREE.Vector3(0,1.62,0),.075,trim);
    mesh(new THREE.CylinderGeometry(.25,.22,.09,16),graphite,0,1.26,0);
    for(const side of [-1,1])strut(new THREE.Vector3(side*.26,1.04,.18),new THREE.Vector3(side*.13,1.51,-.02),.023,trim);
    const rotor=new THREE.Group();rotor.name='main-rotor';rotor.position.set(0,1.65,0);root.add(rotor);
    mesh(new THREE.CylinderGeometry(.2,.24,.12,16),trim,0,0,0,rotor);
    for(let i=0;i<4;i++){
      const blade=new THREE.Group();blade.rotation.y=i*Math.PI/2;rotor.add(blade);
      strut(new THREE.Vector3(.1,0,0),new THREE.Vector3(.6,0,.03),.04,trim,blade);
      const shape=new THREE.Shape();shape.moveTo(.5,-.08);shape.lineTo(1.15,-.13);shape.lineTo(4.55,-.06);shape.lineTo(4.58,.1);shape.lineTo(1.1,.17);shape.lineTo(.5,.08);shape.closePath();
      const geo=new THREE.ExtrudeGeometry(shape,{depth:.026,bevelEnabled:false});geo.rotateX(Math.PI/2);
      mesh(geo,graphite,0,0,0,blade);box(.22,.033,.17,accent,4.35,-.003,.02,blade);
    }
    const rotorBlur=mesh(new THREE.RingGeometry(.45,4.58,64),new THREE.MeshBasicMaterial({color:'#c3c7c7',transparent:true,opacity:.08,side:THREE.DoubleSide,depthWrite:false}),0,.014,0,rotor);
    rotorBlur.name='rotor-blur';rotorBlur.rotation.x=-Math.PI/2;rotorBlur.castShadow=false;rotorBlur.receiveShadow=false;rotorBlur.visible=false;
    const tail=new THREE.Group();tail.name='tail-rotor';tail.position.set(.22,.57,5.6);root.add(tail);
    for(let i=0;i<4;i++){
      const blade=box(.04,.69,.11,graphite,0,0,0,tail);blade.geometry.translate(0,.38,0);blade.rotation.x=i*Math.PI/2+.3;
    }
    const tailBlur=mesh(new THREE.RingGeometry(.13,.82,32),new THREE.MeshBasicMaterial({color:'#c3c7c7',transparent:true,opacity:.08,side:THREE.DoubleSide,depthWrite:false}),.015,0,0,tail);
    tailBlur.name='rotor-blur';tailBlur.rotation.y=Math.PI/2;tailBlur.castShadow=false;tailBlur.receiveShadow=false;tailBlur.visible=false;
    const tailHub=mesh(new THREE.CylinderGeometry(.1,.1,.18,12),trim,0,0,0,tail);tailHub.rotation.z=Math.PI/2;
    mesh(new THREE.SphereGeometry(.07,10,8),red,0,1.75,5.62);
    // Phase 7 (§13): cabin interior visible through the glazing —
    // four seats, instrument panel, cyclic sticks, collective.
    const seatMat=new THREE.MeshStandardMaterial({color:'#4a4238',roughness:.9});
    const panelMat=new THREE.MeshStandardMaterial({color:'#222c34',roughness:.6});
    for(const sx of [-.45,.45])for(const sz of [-.95,.35]){
      box(.52,.12,.5,seatMat,sx,-.32,sz);
      const back=box(.52,.78,.12,seatMat,sx,.05,sz+.28);back.rotation.x=.12;
      box(.3,.18,.08,seatMat,sx,.52,sz+.34);
    }
    box(1.5,.55,.18,panelMat,0,.05,-1.62);
    box(1.5,.1,.3,panelMat,0,.38,-1.55);
    for(const sx of [-.45,.45]){
      strut(new THREE.Vector3(sx,-.55,-1.25),new THREE.Vector3(sx,-.05,-1.38),.025,graphite);
      strut(new THREE.Vector3(sx-.38,-.5,-.8),new THREE.Vector3(sx-.38,-.18,-1.1),.03,graphite);
    }
    box(.34,1.1,.9,panelMat,0,-.1,-.1);
    // Cabin aerial and underside landing lamp.
    strut(new THREE.Vector3(0,.83,-.42),new THREE.Vector3(0,1.21,-.66),.014,graphite);
    mesh(new THREE.SphereGeometry(.09,10,8),white,0,-.42,-1.91);
  } else if(kind==='jet') {
    // Civilian sport jet: a pointed nose, swept wings and a glazed tandem canopy.
    const body=mesh(new THREE.CylinderGeometry(.68,.48,7.2,14),paint,0,0,.25); body.rotation.x=-Math.PI/2;
    const nose=mesh(new THREE.ConeGeometry(.68,2.2,14),paint,0,0,-4.45); nose.rotation.x=-Math.PI/2;
    ellipsoid(1,.56,.42,1.65,glass,0,.49,-1.45);
    box(.07,.08,2.4,dark,0,.79,-1.35);
    wing([[-.5,-1.5],[-5.4,1.5],[-5.1,2.25],[-.48,1.3]],.13,paint,-.12);
    wing([[.5,-1.5],[5.4,1.5],[5.1,2.25],[.48,1.3]],.13,paint,-.12);
    wing([[-.4,2.5],[-2.2,3.5],[-2,4.1],[-.32,3.65]],.1,dark,.23);
    wing([[.4,2.5],[2.2,3.5],[2,4.1],[.32,3.65]],.1,dark,.23);
    const tailShape=new THREE.Shape(); tailShape.moveTo(2.2,.2); tailShape.lineTo(3.4,2.15); tailShape.lineTo(4,.2); tailShape.closePath();
    const finGeo=new THREE.ExtrudeGeometry(tailShape,{depth:.12,bevelEnabled:false});
    // Shape XY maps to ZY, leaving the fin vertical.
    finGeo.rotateY(-Math.PI/2); finGeo.translate(.06,0,0);
    mesh(finGeo,paint);
    for(const s of [-1,1]) {
      const engine=mesh(new THREE.CylinderGeometry(.34,.38,1.7,12),dark,s*.61,-.25,2.95); engine.rotation.x=Math.PI/2;
      const exhaust=mesh(new THREE.CylinderGeometry(.24,.3,.1,12),new THREE.MeshStandardMaterial({color:'#ffae65',emissive:'#ff7d36',emissiveIntensity:1.8}),s*.61,-.25,3.85);
      exhaust.rotation.x=Math.PI/2; exhaust.name='exhaust';
      mesh(new THREE.SphereGeometry(.09,8,6),s<0?red:white,s*5.25,-.08,1.9);
    }
  } else {
    box(1.94,.52,4.25,paint,0,.65,0);
    box(1.85,.18,1.2,paint,0,.98,-1.37);
    box(1.87,.17,.85,paint,0,1.0,1.5);
    box(1.55,.65,1.95,glass,0,1.15,.15);
    box(1.61,.1,1.38,paint,0,1.53,.25);
    for(const s of [-1,1]) {
      box(.1,.67,.12,paint,s*.79,1.16,-.63);
      box(.1,.64,.1,paint,s*.79,1.16,.37);
      box(.1,.62,.12,paint,s*.79,1.16,1.04);
      box(.24,.16,.35,paint,s*1.02,1.17,-.5);
      box(.58,.16,.08,white,s*.6,.83,-2.17);
      box(.62,.15,.08,red,s*.6,.83,2.17);
      box(.07,.09,.24,trim,s*.99,.98,.5);
      for(const z of [-1.33,1.35]) {
        const wheel=new THREE.Group(); wheel.name=`wheel-${s<0?'left':'right'}-${z<0?'front':'rear'}`; wheel.position.set(s*1.0,.4,z); root.add(wheel);
        const tire=mesh(new THREE.CylinderGeometry(.4,.4,.28,12),rubber,0,0,0,wheel); tire.rotation.z=Math.PI/2;
        const hub=mesh(new THREE.CylinderGeometry(.22,.22,.3,8),trim,0,0,0,wheel); hub.rotation.z=Math.PI/2;
        box(.32,.045,.045,dark,s*.16,0,0,wheel).rotation.z=Math.PI/2;
      }
    }
    box(1.2,.18,.08,dark,0,.48,-2.18);
    box(1.6,.1,.28,dark,0,.36,2.08);
    box(1.62,.1,.23,dark,0,1.14,1.91);
  }
  return root;
}
