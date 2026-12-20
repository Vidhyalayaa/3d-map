import * as THREE from 'three';
import type { AircraftClass } from './aircraftPhysics';

/**
 * Round 77 — fixed-wing cockpit (camera-local, windscreen -Z,
 * instruments face the pilot +Z), following the helicopter
 * cockpit pattern: physical gauges with live needles, attitude
 * horizon, compass, gear/stall/warning lamps, and one canvas
 * flight-data display (10 Hz, redrawn only when values change).
 * Every value is the real simulation state — no fabricated
 * radio/navigation data.
 */

export interface AircraftCockpitState {
  airspeedMs: number;
  altitudeM: number;
  verticalSpeedMs: number;
  headingDeg: number;
  pitch: number;
  roll: number;
  throttle: number;
  spool: number;
  gearTransit: number;
  gearDown: boolean;
  stallWarning: boolean;
  stalled: boolean;
  warning: boolean;
  elevator: number;
  aileron: number;
  /** FIGHTER HUD extras (optional; trainer ignores them). */
  mach?: number;
  loadFactor?: number;
  afterburner?: number;
}

interface Display {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  lastDraw: number;
  lastKey: string;
}

const finite = (n: number) => (Number.isFinite(n) ? n : 0);
/** FIGHTER HUD combiner: width, centre height and distance (m, camera-local). */
const HUD_W = 0.6, HUD_Y = -0.02, HUD_Z = 1.06;

/** Bounded display-ready readings (pure, unit-tested). */
export function aircraftReadings(s: AircraftCockpitState) {
  return {
    iasKmh: Math.round(Math.max(0, finite(s.airspeedMs)) * 3.6),
    altitudeM: Math.round(Math.max(0, finite(s.altitudeM))),
    vsiMs: Math.round(finite(s.verticalSpeedMs) * 10) / 10,
    headingDeg: Math.round(((finite(s.headingDeg) % 360) + 360) % 360) % 360,
    throttlePct: Math.round(THREE.MathUtils.clamp(finite(s.throttle), 0, 1) * 100),
    spoolPct: Math.round(THREE.MathUtils.clamp(finite(s.spool), 0, 1) * 100),
    gear: s.gearTransit > 0.92 ? 'DOWN' : s.gearTransit < 0.08 ? 'UP' : 'TRANSIT',
  };
}

export function createAircraftCockpit(kind: AircraftClass): THREE.Group {
  const root = new THREE.Group();
  root.name = 'aircraft-cockpit';
  const textures: THREE.Texture[] = [];
  const mat = (color: string) => new THREE.MeshBasicMaterial({ color, fog: false, toneMapped: false });
  const shell = mat('#2c3844'), trim = mat('#667480'), rubber = mat('#141e28');
  const steel = mat('#b8c8d1'), white = mat('#f0f3e9'), amber = mat('#e6b85d');
  function mesh(g: THREE.BufferGeometry, m: THREE.Material,
    x = 0, y = 0, z = 0, parent: THREE.Object3D = root) {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z); o.frustumCulled = false; parent.add(o);
    return o;
  }
  const box = (w: number, h: number, d: number, m: THREE.Material,
    x: number, y: number, z: number, parent: THREE.Object3D = root) =>
    mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z, parent);
  function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
    const d = b.clone().sub(a);
    const o = mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), m);
    o.position.copy(a).add(b).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return o;
  }
  function text(value: string, w: number, h: number, x: number, y: number, z: number,
    color = '#d7dfdc', parent: THREE.Object3D = root) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 512, 96);
    ctx.fillStyle = color; ctx.font = '500 64px monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const measured = ctx.measureText(value).width;
    ctx.translate(256, 48); ctx.scale(440 / Math.max(1, measured), 1);
    ctx.fillText(value, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = 8;
    textures.push(texture);
    mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, fog: false, toneMapped: false }),
      x, y, z, parent);
  }

  // Glareshield + instrument panel + centre pedestal.
  box(2.05, 0.5, 0.2, shell, 0, -0.52, -1.08);
  box(2.12, 0.06, 0.3, rubber, 0, -0.26, -1.05);
  box(1.9, 0.42, 0.03, trim, 0, -0.52, -0.97);
  box(0.44, 0.5, 0.42, shell, 0, -0.88, -0.82);
  text(kind === 'prop' ? 'VNMN  /  LIGHT PROP' : 'VNMN  /  FIGHTER',
    0.6, 0.035, 0, -0.31, -0.9, '#9eadb6');
  if (kind === 'prop') {
    // Windscreen pillars + roof bar (centre stays open to the world).
    for (const side of [-1, 1]) {
      tube(new THREE.Vector3(side * 1.02, -0.28, -1.0), new THREE.Vector3(side * 1.3, 0.82, -1.04), 0.04, shell);
      box(0.09, 1.15, 0.13, shell, side * 1.42, 0.02, -0.62);
      box(0.26, 0.11, 0.6, rubber, side * 1.06, -0.68, -0.5);
    }
    box(2.7, 0.1, 0.2, shell, 0, 0.84, -1.02);
  } else {
    // FIGHTER: frameless bubble canopy — no pillars; only the canopy
    // rails low at the sides and consoles beside the seat.
    for (const side of [-1, 1]) {
      box(0.06, 0.05, 1.6, rubber, side * 0.74, -0.3, -0.4);
      box(0.26, 0.1, 0.6, shell, side * 0.66, -0.74, -0.32); // side console
    }
    // HUD: combiner glass on a frame above the glareshield, drawn as a
    // conformal canvas (pitch ladder, speed/alt boxes, heading tape).
    const hudFrame = new THREE.Group();
    hudFrame.name = 'fighter-hud-frame';
    root.add(hudFrame);
    for (const side of [-1, 1]) box(0.016, 0.3, 0.016, rubber, side * HUD_W / 2 + side * 0.01, -0.2, -1.07, hudFrame);
    box(HUD_W * 0.7, 0.03, 0.1, shell, 0, -0.36, -1.06, hudFrame);
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 560;
      const context = canvas.getContext('2d');
      if (context) {
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.minFilter = THREE.LinearFilter;
        textures.push(texture);
        const hud = mesh(new THREE.PlaneGeometry(HUD_W, HUD_W * 560 / 640), new THREE.MeshBasicMaterial({
          // Normal blending + a dark halo drawn under each symbol: additive
          // green vanished against the bright hazy sky.
          map: texture, transparent: true, depthWrite: false, depthTest: false,
          fog: false, toneMapped: false,
        }), 0, HUD_Y, -HUD_Z);
        hud.name = 'fighter-hud';
        hud.renderOrder = 10;
        hud.userData.hud = { canvas, context, texture, lastDraw: -Infinity, lastKey: '' } satisfies Display;
      }
    }
  }

  function gauge(name: string, label: string, x: number, y: number,
    min: number, max: number, r = 0.115) {
    const group = new THREE.Group();
    group.name = name; group.position.set(x, y, -0.945); root.add(group);
    mesh(new THREE.CircleGeometry(r, 40), rubber, 0, 0, 0, group);
    mesh(new THREE.RingGeometry(r - 0.007, r + 0.003, 40), steel, 0, 0, 0.002, group);
    mesh(new THREE.CircleGeometry(r - 0.013, 40), mat('#111e25'), 0, 0, 0.003, group);
    for (let i = 0; i <= 10; i++) {
      const angle = ((-130 + i * 26) * Math.PI) / 180;
      const tick = box(i % 5 === 0 ? 0.006 : 0.003, i % 5 === 0 ? 0.022 : 0.012, 0.002,
        white, -Math.sin(angle) * (r - 0.029), Math.cos(angle) * (r - 0.029), 0.006, group);
      tick.rotation.z = angle;
    }
    const needle = new THREE.Group();
    needle.name = `${name}-needle`;
    needle.userData.range = [min, max];
    group.add(needle);
    box(0.006, r - 0.04, 0.003, white, 0, (r - 0.04) / 2 - 0.006, 0.012, needle);
    mesh(new THREE.CircleGeometry(0.011, 12), amber, 0, 0, 0.017, group);
    text(label, 0.15, 0.023, 0, -r * 0.46, 0.02, '#a8b9bc', group);
    return group;
  }
  gauge('airspeed', 'IAS KM/H', -0.68, -0.5, 0, kind === 'prop' ? 260 : 1300);
  gauge('altitude', 'ALT M', -0.38, -0.5, 0, 900);
  gauge('vertical-speed', 'VSI M/S', -0.92, -0.5, -15, 15, 0.085);
  gauge('throttle', 'THR %', -0.92, -0.74, 0, 100, 0.085);
  gauge('compass', 'HDG', 0.62, -0.34, 0, 360, 0.085);

  // Attitude indicator: moving horizon + fixed aircraft symbol.
  const attitude = new THREE.Group();
  attitude.name = 'attitude'; attitude.position.set(-0.08, -0.5, -0.945); root.add(attitude);
  mesh(new THREE.CircleGeometry(0.12, 40), rubber, 0, 0, 0, attitude);
  const horizon = new THREE.Group();
  horizon.name = 'attitude-horizon'; attitude.add(horizon);
  mesh(new THREE.CircleGeometry(0.106, 40, 0, Math.PI), mat('#5b8f9e'), 0, 0, 0.006, horizon);
  mesh(new THREE.CircleGeometry(0.106, 40, Math.PI, Math.PI), mat('#94724f'), 0, 0, 0.006, horizon);
  box(0.208, 0.003, 0.002, white, 0, 0, 0.009, horizon);
  for (const y of [-0.05, -0.025, 0.025, 0.05]) {
    box(y === 0.025 || y === -0.025 ? 0.06 : 0.035, 0.002, 0.003, white, 0, y, 0.01, horizon);
  }
  const pitchbar = box(0.07, 0.004, 0.004, amber, 0, 0, 0.025, attitude);
  pitchbar.name = 'attitude-pitch';
  box(0.04, 0.006, 0.004, amber, -0.055, 0, 0.025, attitude);
  box(0.04, 0.006, 0.004, amber, 0.055, 0, 0.025, attitude);
  mesh(new THREE.RingGeometry(0.108, 0.12, 40), steel, 0, 0, 0.03, attitude);

  // Lamps: stall (red), warning (amber/red), gear three-greens.
  const lamp = (name: string, x: number, y: number, label: string) => {
    const o = mesh(new THREE.CircleGeometry(0.03, 18), mat('#3a2d28'), x, y, -0.94);
    o.name = name;
    mesh(new THREE.RingGeometry(0.03, 0.036, 18), steel, x, y, -0.939);
    text(label, 0.13, 0.02, x, y - 0.052, -0.935, '#a8b9bc');
    return o;
  };
  lamp('stall-lamp', -0.68, -0.32, 'STALL');
  lamp('cockpit-warning', -0.38, -0.32, 'WARN');
  for (let i = 0; i < 3; i++) lamp(`gear-lamp-${i}`, 0.3 + i * 0.11, -0.74, i === 1 ? 'GEAR' : '');

  // Canvas flight-data display.
  box(0.72, 0.3, 0.03, rubber, 0.55, -0.52, -0.94);
  const screenMat = new THREE.MeshBasicMaterial({ color: '#07151c', fog: false, toneMapped: false });
  const screen = mesh(new THREE.PlaneGeometry(0.66, 0.25), screenMat, 0.55, -0.52, -0.92);
  screen.name = 'aircraft-live-monitor';
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 384;
    const context = canvas.getContext('2d');
    if (context) {
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = 8;
      screenMat.color.set('#ffffff'); screenMat.map = texture;
      screen.userData.telemetryDisplay = {
        canvas, context, texture, lastDraw: -Infinity, lastKey: '',
      } satisfies Display;
      textures.push(texture);
    }
  }

  // Yoke (trainer) / right side-stick (fighter) + throttle (move with the controls).
  const yoke = new THREE.Group();
  yoke.name = 'cockpit-yoke';
  root.add(yoke);
  if (kind === 'prop') {
    yoke.position.set(-0.42, -0.72, -0.78);
    tube(new THREE.Vector3(-0.42, -0.78, -0.95), new THREE.Vector3(-0.42, -0.72, -0.8), 0.022, steel);
    box(0.34, 0.045, 0.05, rubber, 0, 0.05, 0, yoke);
    box(0.05, 0.16, 0.05, rubber, -0.15, -0.02, 0, yoke);
    box(0.05, 0.16, 0.05, rubber, 0.15, -0.02, 0, yoke);
  } else {
    yoke.position.set(0.5, -0.62, -0.42);
    box(0.06, 0.2, 0.07, rubber, 0, 0.1, 0, yoke); // side-stick grip
    box(0.07, 0.04, 0.09, shell, 0, 0.21, -0.01, yoke);
    box(0.02, 0.02, 0.02, mat('#a53e34'), 0, 0.235, -0.03, yoke); // trigger/button
  }
  const quadrant = new THREE.Group();
  quadrant.name = 'cockpit-throttle';
  quadrant.position.set(kind === 'prop' ? 0 : -0.5, kind === 'prop' ? -0.8 : -0.6, kind === 'prop' ? -0.78 : -0.4);
  root.add(quadrant);
  box(0.2, 0.06, 0.34, rubber, 0, -0.06, 0, quadrant);
  const lever = box(0.035, 0.2, 0.05, steel, 0, 0.05, 0, quadrant);
  lever.name = 'throttle-lever';
  box(0.09, 0.05, 0.07, mat('#a53e34'), 0, 0.16, 0, quadrant).name = 'throttle-knob';

  if (kind === 'jet') {
    // Fighter seating: the panel sits well below the HUD for the long
    // over-the-nose view; the HUD stays on the boresight.
    for (const child of root.children) {
      if (child.name !== 'fighter-hud' && child.name !== 'fighter-hud-frame') child.position.y -= 0.16;
    }
  }
  root.userData.dispose = () => { textures.forEach((t) => t.dispose()); };
  return root;
}

export function updateAircraftCockpit(root: THREE.Group, s: AircraftCockpitState): void {
  const readings = aircraftReadings(s);
  const values: Record<string, number> = {
    airspeed: readings.iasKmh, altitude: readings.altitudeM,
    'vertical-speed': readings.vsiMs, throttle: readings.throttlePct,
  };
  for (const [name, value] of Object.entries(values)) {
    const needle = root.getObjectByName(`${name}-needle`);
    if (!needle) continue;
    const [min, max] = needle.userData.range as [number, number];
    needle.rotation.z =
      ((130 - THREE.MathUtils.clamp((value - min) / (max - min), 0, 1) * 260) * Math.PI) / 180;
  }
  const compass = root.getObjectByName('compass-needle');
  if (compass) compass.rotation.z = -(readings.headingDeg * Math.PI) / 180;
  const horizon = root.getObjectByName('attitude-horizon');
  if (horizon) horizon.rotation.z = -s.roll;
  const pitchbar = root.getObjectByName('attitude-pitch');
  if (pitchbar) pitchbar.position.y = THREE.MathUtils.clamp(-s.pitch * 0.1, -0.065, 0.065);
  const stall = root.getObjectByName('stall-lamp') as THREE.Mesh | undefined;
  if (stall) {
    (stall.material as THREE.MeshBasicMaterial).color.set(
      s.stalled ? '#ff2d20' : s.stallWarning ? '#e6b85d' : '#3a2d28');
  }
  const warn = root.getObjectByName('cockpit-warning') as THREE.Mesh | undefined;
  if (warn) (warn.material as THREE.MeshBasicMaterial).color.set(s.warning ? '#ff5347' : '#3a2d28');
  for (let i = 0; i < 3; i++) {
    const gearLamp = root.getObjectByName(`gear-lamp-${i}`) as THREE.Mesh | undefined;
    if (!gearLamp) continue;
    (gearLamp.material as THREE.MeshBasicMaterial).color.set(
      readings.gear === 'DOWN' ? '#2ee66b' : readings.gear === 'TRANSIT' ? '#e6b85d' : '#232a30');
  }
  const yoke = root.getObjectByName('cockpit-yoke');
  if (yoke) {
    if (root.getObjectByName('fighter-hud-frame')) {
      yoke.rotation.z = -s.aileron * 0.18; // force-sensing stick: tiny travel
      yoke.rotation.x = s.elevator * 0.12;
    } else {
      yoke.rotation.z = -s.aileron * 0.5;
      yoke.position.z = -0.78 + s.elevator * 0.07;
    }
  }
  drawFighterHud(root, s, readings);
  const quadrant = root.getObjectByName('cockpit-throttle');
  if (quadrant) quadrant.rotation.x = 0.45 - THREE.MathUtils.clamp(s.throttle, 0, 1) * 0.9;

  const screen = root.getObjectByName('aircraft-live-monitor') as THREE.Mesh | undefined;
  const display = screen?.userData.telemetryDisplay as Display | undefined;
  if (!display) return;
  const key = JSON.stringify(readings);
  const now = performance.now();
  if (key === display.lastKey || now - display.lastDraw < 100) return;
  display.lastKey = key; display.lastDraw = now;
  const c = display.context;
  c.fillStyle = '#061519'; c.fillRect(0, 0, 1024, 384);
  c.textBaseline = 'middle'; c.textAlign = 'center';
  const cells: [string, string][] = [
    ['IAS km/h', String(readings.iasKmh)],
    ['ALT m', String(readings.altitudeM)],
    ['VSI m/s', `${readings.vsiMs >= 0 ? '+' : ''}${readings.vsiMs.toFixed(1)}`],
    ['HDG', String(readings.headingDeg).padStart(3, '0')],
    ['THR %', String(readings.throttlePct)],
    ['GEAR', readings.gear],
  ];
  cells.forEach(([label, value], i) => {
    const x = 174 + (i % 3) * 338, row = Math.floor(i / 3);
    c.fillStyle = '#b9d9df'; c.font = '600 46px sans-serif';
    c.fillText(label, x, row === 0 ? 42 : 216);
    c.fillStyle = label === 'GEAR' && value === 'TRANSIT' ? '#ffdc8b' : '#ffffff';
    c.font = '700 84px monospace';
    c.fillText(value, x, row === 0 ? 118 : 292);
  });
  display.texture.needsUpdate = true;
}


/** FIGHTER HUD: conformal green symbology on the combiner (≈ 20 Hz,
 *  redrawn only when a rounded value changes). Every number is the
 *  live simulation state. */
function drawFighterHud(root: THREE.Group, s: AircraftCockpitState, readings: ReturnType<typeof aircraftReadings>): void {
  const hud = root.getObjectByName('fighter-hud') as THREE.Mesh | undefined;
  const d = hud?.userData.hud as Display | undefined;
  if (!d) return;
  const pitchDeg = finite(s.pitch) * 180 / Math.PI;
  const rollRad = finite(s.roll);
  const g = finite(s.loadFactor ?? 1), mach = finite(s.mach ?? 0), ab = finite(s.afterburner ?? 0);
  const key = [Math.round(pitchDeg * 4), Math.round(rollRad * 200), readings.iasKmh, readings.altitudeM,
    Math.round(readings.vsiMs), readings.headingDeg, Math.round(g * 10), Math.round(mach * 100),
    ab > 0.05, readings.throttlePct, readings.gear, s.stallWarning, s.stalled].join('|');
  const now = performance.now();
  if (key === d.lastKey || now - d.lastDraw < 50) return;
  d.lastKey = key; d.lastDraw = now;
  const c = d.context, W = 640, H = 560, cx = W / 2;
  // Conformal: px per degree across the combiner; the canvas centre is
  // HUD_Y below the eye, so the boresight sits that many degrees above it.
  const ppd = W / (2 * Math.atan(HUD_W / 2 / HUD_Z) * 180 / Math.PI);
  // (The cockpit camera looks 0.04 rad below the nose → boresight is higher.)
  const cy = H / 2 + (Math.atan(HUD_Y / HUD_Z) - 0.04) * 180 / Math.PI * ppd;
  c.clearRect(0, 0, W, H);
  const green = '#66ff88';
  c.strokeStyle = green; c.fillStyle = green; c.lineWidth = 4;
  // Dark halo under every stroke/glyph keeps it legible on sky and ground.
  c.shadowColor = 'rgba(0, 28, 8, 0.95)'; c.shadowBlur = 5;
  c.font = '700 28px monospace'; c.textBaseline = 'middle';
  // Pitch ladder (every 5°), rotated with bank.
  c.save();
  c.beginPath(); c.rect(70, 70, W - 140, H - 130); c.clip();
  c.translate(cx, cy); c.rotate(rollRad);
  for (let p = -90; p <= 90; p += 5) {
    const y = (pitchDeg - p) * ppd;
    if (Math.abs(y) > H) continue;
    const half = p === 0 ? 230 : 95, gap = 40;
    c.setLineDash(p < 0 ? [14, 10] : []);
    c.beginPath();
    c.moveTo(-half, y); c.lineTo(-gap, y);
    c.moveTo(gap, y); c.lineTo(half, y);
    if (p !== 0) { c.moveTo(-half, y); c.lineTo(-half, y + (p > 0 ? 14 : -14)); c.moveTo(half, y); c.lineTo(half, y + (p > 0 ? 14 : -14)); }
    c.stroke();
    if (p !== 0) { c.textAlign = 'right'; c.fillText(String(Math.abs(p)), -half - 8, y); c.textAlign = 'left'; c.fillText(String(Math.abs(p)), half + 8, y); }
  }
  c.setLineDash([]);
  c.restore();
  // Waterline / boresight "W".
  c.beginPath();
  c.moveTo(cx - 46, cy); c.lineTo(cx - 24, cy); c.lineTo(cx - 12, cy + 16); c.lineTo(cx, cy);
  c.lineTo(cx + 12, cy + 16); c.lineTo(cx + 24, cy); c.lineTo(cx + 46, cy); c.stroke();
  // Speed (left) and altitude (right) boxes.
  const boxed = (x: number, text: string, align: CanvasTextAlign) => {
    c.strokeRect(x, cy - 22, 120, 44);
    c.textAlign = align; c.font = '800 36px monospace';
    c.fillText(text, align === 'right' ? x + 112 : x + 8, cy);
  };
  boxed(18, String(readings.iasKmh), 'right');
  boxed(W - 138, String(readings.altitudeM), 'right');
  c.font = '700 24px monospace'; c.textAlign = 'left';
  c.fillText('KM/H', 22, cy + 40);
  c.fillText('R  M', W - 134, cy + 40);
  c.fillText(`${readings.vsiMs >= 0 ? '+' : ''}${readings.vsiMs.toFixed(0)} VS`, W - 134, cy + 66);
  // Heading tape (top).
  c.save();
  c.beginPath(); c.rect(150, 8, W - 300, 62); c.clip();
  const hdg = readings.headingDeg;
  for (let h = Math.floor(hdg / 5) * 5 - 30; h <= hdg + 30; h += 5) {
    const x = cx + (h - hdg) * 8;
    c.beginPath(); c.moveTo(x, 60); c.lineTo(x, h % 10 === 0 ? 44 : 52); c.stroke();
    if (h % 10 === 0) { c.textAlign = 'center'; c.font = '600 20px monospace'; c.fillText(String(((h % 360) + 360) % 360 / 10).padStart(2, '0'), x, 28); }
  }
  c.restore();
  c.beginPath(); c.moveTo(cx, 64); c.lineTo(cx - 8, 76); c.lineTo(cx + 8, 76); c.closePath(); c.fill();
  // Bottom data: G, Mach, throttle / AB, gear, stall.
  c.font = '800 32px monospace'; c.textAlign = 'left';
  c.fillText(`G ${g.toFixed(1)}`, 22, H - 70);
  c.fillText(`M ${mach.toFixed(2)}`, 22, H - 36);
  c.textAlign = 'right';
  c.fillText(ab > 0.05 ? `AB ${readings.throttlePct}` : `THR ${readings.throttlePct}`, W - 22, H - 70);
  if (readings.gear !== 'UP') c.fillText(readings.gear === 'DOWN' ? 'GEAR' : 'GEAR ~', W - 22, H - 36);
  if (s.stalled || s.stallWarning) {
    c.textAlign = 'center'; c.font = '800 34px monospace';
    if (!s.stalled || Math.floor(now / 250) % 2 === 0) c.fillText(s.stalled ? 'STALL' : 'AOA', cx, H - 52);
  }
  d.texture.needsUpdate = true;
}
