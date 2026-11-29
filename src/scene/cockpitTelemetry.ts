import * as THREE from 'three';

export interface CockpitTelemetryState {
  speed: number; altitude: number; verticalSpeed: number; rotorSpeed: number;
  pitch: number; roll: number; yaw: number;
  forward: number; lateral: number; lift: number;
}

const finite = (n: number) => Number.isFinite(n) ? n : 0;
const decimal = (n: number) => Math.round(n * 10) / 10 || 0;
const percent = (n: number) => Math.round(THREE.MathUtils.clamp(finite(n), -1, 1) * 100) || 0;

/** Convert the actual simulation state to bounded, display-ready units. */
export function cockpitReadings(state: CockpitTelemetryState) {
  const heading = THREE.MathUtils.euclideanModulo(-finite(state.yaw) * 180 / Math.PI, 360);
  return {
    speedKmh: decimal(Math.max(0, finite(state.speed)) * 3.6),
    altitudeM: decimal(Math.max(0, finite(state.altitude))),
    verticalSpeedMs: decimal(finite(state.verticalSpeed)),
    headingDegrees: Math.round(heading) % 360,
    rotorPercent: Math.round(THREE.MathUtils.clamp(finite(state.rotorSpeed), 0, 1) * 100),
    forwardPercent: percent(state.forward), lateralPercent: percent(state.lateral), liftPercent: percent(state.lift),
    pitchDegrees: decimal(finite(state.pitch) * 180 / Math.PI),
    rollDegrees: decimal(finite(state.roll) * 180 / Math.PI),
  };
}

type Readings = ReturnType<typeof cockpitReadings>;
interface Display {
  canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; texture: THREE.CanvasTexture;
  lastDraw: number; lastKey: string;
}
const signed = (value: number, decimals = 0) => `${value > 0 ? '+' : ''}${value.toFixed(decimals)}`;

/** One small physical avionics screen; no fabricated radio or navigation values. */
export function createCockpitTelemetry(): THREE.Mesh {
  const material = new THREE.MeshBasicMaterial({ color: '#07151c', fog: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(.72, .24), material);
  mesh.name = 'cockpit-live-monitor';
  mesh.frustumCulled = false;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 384;
    const context = canvas.getContext('2d');
    if (context) {
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;texture.generateMipmaps=true;texture.anisotropy=4;
      material.color.set('#ffffff'); material.map = texture;
      mesh.userData.telemetryDisplay = { canvas, context, texture, lastDraw: -Infinity, lastKey: '' } satisfies Display;
      mesh.userData.dispose = () => texture.dispose();
    }
  }
  return mesh;
}

function draw(display: Display, r: Readings) {
  const c = display.context;
  c.fillStyle = '#061519'; c.fillRect(0, 0, 1024, 384);
  c.textBaseline = 'middle';c.textAlign='center';
  // Spend the limited screen area on large values rather than decorative headers.
  const values=[
    ['SPEED km/h',r.speedKmh.toFixed(1)],['HEIGHT m',r.altitudeM.toFixed(1)],['CLIMB m/s',signed(r.verticalSpeedMs,1)],
    ['HEADING',String(r.headingDegrees).padStart(3,'0')],['ROTOR %',String(r.rotorPercent)],['LIFT %',signed(r.liftPercent)],
  ];
  values.forEach(([label,value],i)=>{
    const x=174+i%3*338,row=Math.floor(i/3);
    c.fillStyle='#b9d9df';c.font='600 48px sans-serif';c.fillText(label,x,row===0?35:174);
    c.fillStyle=i===5?'#ffdc8b':'#ffffff';c.font=`700 ${row===0?90:76}px monospace`;c.fillText(value,x,row===0?101:240);
  });
  c.fillStyle='#36545e';c.fillRect(24,287,976,2);
  c.fillStyle='#c1dedf';c.font='600 46px monospace';
  c.fillText(`FWD ${signed(r.forwardPercent)}%   RIGHT ${signed(r.lateralPercent)}%`,512,321);
  c.fillStyle='#91afb8';c.font='500 34px monospace';
  c.fillText(`PITCH ${signed(r.pitchDegrees,1)}°   ROLL ${signed(r.rollDegrees,1)}°`,512,366);
  display.texture.needsUpdate = true;
}

/** Canvas uploads at most 10 Hz, with no uploads when displayed values are unchanged. */
export function updateCockpitTelemetry(mesh: THREE.Mesh, state: CockpitTelemetryState): void {
  const readings = cockpitReadings(state);
  mesh.userData.readings = readings;
  const display = mesh.userData.telemetryDisplay as Display | undefined;
  if (!display) return;
  const key = JSON.stringify(readings), now = performance.now();
  if (key === display.lastKey || now - display.lastDraw < 100) return;
  draw(display, readings); display.lastDraw = now; display.lastKey = key;
}
