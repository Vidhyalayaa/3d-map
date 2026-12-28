/**
 * Lobby wardrobe preview: the real in-game character (same rigged model,
 * archetype clothing, accessories and colours the player gets in the
 * world) on a slow turntable. Drag to turn it; Idle / Walk / Run play the
 * gait in place on a scrolling floor so the cloth and hair physics show. A small canvas of its own
 * with no shadows, post-processing or MSAA, so it stays light; the lobby
 * keeps its drawn figure until the models are loaded, and low-tier devices
 * never create this preview at all.
 */

import * as THREE from 'three';
import { charactersReady, createCharacterBody, loadCharacters, type CharacterBody } from '../scene/humanModel';
import { ARCHETYPE_BY_ID, PLAYER_HEIGHT, type NepaliArchetypeId } from '../scene/nepaliCast';
import { ARCHETYPE_MODEL } from '../scene/gameSystems';
import { createRideVehicle } from '../scene/rideVehicles';
import { createPlayerVehicle } from '../scene/playerVehicles';
import { createRiderSeat, type RiderSeat } from '../scene/riderSeat';
import { DamageFx } from '../scene/damageFx';

export interface LobbyPreview {
  /** Host element; the lobby moves it into its stage after each repaint. */
  element: HTMLElement;
  set: (characterId: string, top: string | null, trousers: string | null) => void;
  /** 'walk' stands on the floor; 'bike' / 'helicopter' sit on that vehicle. */
  setMode: (mode: string) => void;
  /** Motorbike settings shown in the preview (headlight, exhaust smoke, tyre speed). */
  setBike?: (opts: { headlight: boolean; smoke: boolean; tyreSpeed: number }) => void;
  dispose: () => void;
}

export function createLobbyPreview(): LobbyPreview {
  const element = document.createElement('div');
  element.className = 'lobby-3d';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Character preview: drag to turn');
  // Motion picker: watch the gait, cloth and hair before playing.
  const motionBar = document.createElement('div');
  motionBar.className = 'lobby-motion';
  motionBar.setAttribute('role', 'group');
  motionBar.setAttribute('aria-label', 'Preview motion');
  const MOTIONS = [['idle', 'Idle', 0], ['walk', 'Walk', 1.4], ['run', 'Run', 4.6]] as const;
  for (const [id, label] of MOTIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.motion = id;
    b.textContent = label;
    b.setAttribute('aria-pressed', String(id === 'idle'));
    motionBar.append(b);
  }
  element.append(canvas, motionBar);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#fff4ea', '#3a1f28', 1.6));
  const key = new THREE.DirectionalLight('#fff1e0', 2.4);
  key.position.set(2.5, 4, 3.5);
  const rim = new THREE.DirectionalLight('#ff4d6d', 2.2);
  rim.position.set(-3, 2.5, -3);
  const fill = new THREE.DirectionalLight('#7aa2ff', 0.8);
  fill.position.set(-3, 1.5, 3);
  // Soft light from the camera side so faces and eyes read in close-up.
  const face = new THREE.DirectionalLight('#ffe9d6', 0.9);
  face.position.set(0.4, 1.8, 4);
  scene.add(key, rim, fill, face);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  const turntable = new THREE.Group();
  scene.add(turntable);

  // Floor: a faded gold grid that scrolls under the feet while walking, a
  // ring at its rim, and a soft contact shadow. Two tiny canvas textures.
  const gridTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.strokeStyle = 'rgba(245, 185, 66, 0.55)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(245, 185, 66, 0.18)';
    g.fillRect(30, 30, 4, 4);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(9, 9);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const radial = (stops: [number, string][]) => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  };
  const fadeTex = radial([[0, '#fff'], [0.55, '#aaa'], [0.86, '#222'], [0.9, '#fff'], [0.93, '#555'], [1, '#000']]);
  const floorMat = new THREE.MeshBasicMaterial({ color: '#ffffff', map: gridTex, alphaMap: fadeTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.15, 48).rotateX(-Math.PI / 2), floorMat);
  floor.position.y = 0.002;
  floor.renderOrder = -2;
  const shadowTex = radial([[0, 'rgba(0,0,0,0.6)'], [0.5, 'rgba(0,0,0,0.3)'], [1, 'rgba(0,0,0,0)']]);
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.7).rotateX(-Math.PI / 2), shadowMat);
  shadow.position.y = 0.004;
  shadow.renderOrder = -1;
  turntable.add(floor, shadow);
  /** Preview gait: target speed (m/s) and the eased speed actually played. */
  let motionSpeed = 0, shownSpeed = 0;
  const setMotion = (id: string) => {
    const m = MOTIONS.find((x) => x[0] === id) ?? MOTIONS[0];
    motionSpeed = m[2];
    for (const b of motionBar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.motion === m[0]));
    element.dataset.motion = m[0];
  };
  motionBar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.motion) setMotion(b.dataset.motion);
  });

  let body: CharacterBody | null = null;
  let builtKey = '';
  let wanted = { id: 'hoodieYouth', top: null as string | null, trousers: null as string | null };
  let rebuildTimer = 0;
  let disposed = false;
  let raf = 0;
  let last = performance.now();
  /** Facing the camera, a little turned; idle sways around it, drag turns freely. */
  let baseYaw = Math.PI - 0.3;
  let swayT = 0;
  let drag: { x: number; yaw: number } | null = null;
  /** 0 = whole figure, 1 = face close-up (scroll, pinch or double-click). */
  let zoom = 0, zoomShown = 0;
  let fullDist = 4;
  /** Framing per travel mode: visible height (m), look-at height, camera height. */
  const FRAMING: Record<string, { fit: number; look: number; cam: number; yaw: number; floor: number }> = {
    walk: { fit: 1.18, look: 0.47, cam: 0.8, yaw: Math.PI - 0.3, floor: 1 },
    bike: { fit: 1.55, look: 0.44, cam: 0.95, yaw: Math.PI - 0.95, floor: 1.35 },
    // Right (pilot) side toward the camera, nose to the right.
    helicopter: { fit: 2.45, look: 0.55, cam: 1.0, yaw: -2.2, floor: 2.6 },
  };
  let framing = FRAMING.walk!;
  const pointers = new Map<number, number>();
  let pinch: { d: number; zoom: number } | null = null;

  let placeCamera = () => {
    const h = PLAYER_HEIGHT;
    const t = zoomShown * zoomShown * (3 - 2 * zoomShown); // smoothstep
    const dist = THREE.MathUtils.lerp(fullDist, 0.62, t);
    // Whole figure: a little above eye level, looking down onto the floor.
    const lookY = THREE.MathUtils.lerp(h * framing.look, h * 0.92, t);
    camera.position.set(0, THREE.MathUtils.lerp(h * framing.cam, h * 0.93, t), dist);
    camera.lookAt(0, lookY, 0);
  };

  const frame = () => {
    const h = PLAYER_HEIGHT;
    const w = Math.max(1, element.clientWidth), hh = Math.max(1, element.clientHeight);
    renderer.setSize(w, hh, false);
    camera.aspect = w / hh;
    // Fit the full figure with a little headroom.
    const fitH = h * framing.fit;
    const dist = (fitH / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.min(1, camera.aspect * 1.6);
    fullDist = dist;
    placeCamera();
    camera.updateProjectionMatrix();
  };
  // Dev only: aim the preview camera anywhere (hand / cloth close-up probes).
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__lobbyCam = (x: number, y: number, z: number, lx: number, ly: number, lz: number, yaw?: number) => {
      camera.position.set(x, y, z); camera.lookAt(lx, ly, lz);
      if (yaw !== undefined) { baseYaw = yaw; swayT = 0; }
      zoom = zoomShown = 0; camera.updateProjectionMatrix();
      placeCamera = () => { camera.position.set(x, y, z); camera.lookAt(lx, ly, lz); };
    };
  }
  const resizeObserver = new ResizeObserver(frame);
  resizeObserver.observe(element);

  // ---- Vehicle modes: the character sits on the game's own motorbike /
  // helicopter in the real riding pose (riderSeat.ts, shared with the game).
  let mode = 'walk';
  let vehicle: THREE.Group | null = null;
  let riderSeat: RiderSeat | null = null;
  let steering: THREE.Object3D | null = null;
  const bikeOptions = { headlight: true, smoke: true, tyreSpeed: 1 };
  // Pooled exhaust particles for the rolling bike preview.
  const fx = new DamageFx();
  scene.add(fx.group);
  const applyBikeOptions = () => {
    if (!vehicle) return;
    const lens = vehicle.getObjectByName('r125-headlight-lens') as THREE.Mesh | undefined;
    const mat = lens?.material as THREE.MeshStandardMaterial | undefined;
    if (mat) mat.emissiveIntensity = bikeOptions.headlight ? 2.4 : 0.05;
    const glow = vehicle.getObjectByName('r125-headlight-glow') as THREE.Mesh | undefined;
    if (glow) {
      glow.visible = bikeOptions.headlight;
      (glow.material as THREE.MeshBasicMaterial).opacity = bikeOptions.headlight ? 0.55 : 0;
    }
    const beam = vehicle.getObjectByName('r125-headlight-beam') as THREE.SpotLight | undefined;
    if (beam) beam.intensity = 0;
  };
  const disposeVehicle = () => {
    if (!vehicle) return;
    riderSeat?.dispose();
    riderSeat = null;
    if (body) { body.root.position.set(0, 0, 0); body.root.quaternion.identity(); }
    turntable.remove(vehicle);
    vehicle.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
    });
    vehicle = null; steering = null;
  };
  const buildVehicle = (m: 'bike' | 'helicopter'): THREE.Group => {
    const holder = new THREE.Group();
    if (m === 'bike') {
      const v = createRideVehicle('bike');
      holder.add(v);
      steering = v.getObjectByName('steering') ?? null;
      riderSeat = createRiderSeat(v, 'bike');
    } else {
      const v = createPlayerVehicle('helicopter');
      v.position.y = 1.2; // skid tubes on the floor
      holder.add(v);
      riderSeat = createRiderSeat(v, 'heli');
    }
    return holder;
  };
  const seatBody = () => {
    if (!body) return;
    if (riderSeat) riderSeat.place(body);
    else { body.setRidePose(null); body.root.position.set(0, 0, 0); body.root.quaternion.identity(); }
  };
  const applyMode = (m: string) => {
    const next = m === 'bike' || m === 'helicopter' ? m : 'walk';
    if (next === mode && (next === 'walk' || vehicle)) return;
    mode = next;
    disposeVehicle();
    if (mode === 'bike' || mode === 'helicopter') { vehicle = buildVehicle(mode); turntable.add(vehicle); applyBikeOptions(); }
    framing = FRAMING[mode] ?? FRAMING.walk!;
    baseYaw = framing.yaw;
    floor.scale.setScalar(framing.floor);
    shadow.visible = mode === 'walk';
    element.dataset.vehicle = mode;
    if (mode !== 'walk') setMotion('idle');
    seatBody();
    frame();
  };

  const build = () => {
    if (disposed || !charactersReady()) return;
    const arch = ARCHETYPE_BY_ID.get(wanted.id as NepaliArchetypeId) ?? ARCHETYPE_BY_ID.get('hoodieYouth')!;
    const k = `${arch.id}|${wanted.top}|${wanted.trousers}`;
    if (k === builtKey) return;
    const next = createCharacterBody(ARCHETYPE_MODEL[arch.id], PLAYER_HEIGHT, { top: wanted.top, trousers: wanted.trousers }, arch, 7, true);
    if (body) { body.root.removeFromParent(); body.dispose(); }
    body = next;
    builtKey = k;
    body.setTreadmill(true);
    turntable.add(body.root);
    seatBody();
    element.dataset.ready = '1';
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!element.isConnected || document.hidden || !body) return;
    if (!drag) swayT += dt;
    // Close up, the idle sway calms down so the face can be studied; while
    // walking/running it calms too, so the gait reads from a steady angle.
    shownSpeed = THREE.MathUtils.damp(shownSpeed, motionSpeed, 2.2, dt);
    const calm = (1 - zoomShown * 0.8) * (1 - Math.min(1, shownSpeed / 2) * 0.6);
    turntable.rotation.y = baseYaw + Math.sin(swayT * 0.6) * 0.45 * calm;
    if (Math.abs(zoom - zoomShown) > 0.001) { zoomShown += (zoom - zoomShown) * Math.min(1, dt * 8); placeCamera(); }
    // The floor slides backward under the feet (body faces turntable -Z).
    gridTex.offset.y += (shownSpeed * dt * gridTex.repeat.y) / 2.3;
    // On the bike the bars sway a little, so the hands visibly hold them, and
    // the wheels roll with the scrolling floor like a treadmill.
    if (steering && mode === 'bike') steering.rotation.y = Math.sin(swayT * 0.9) * 0.1;
    if (vehicle && mode === 'bike') {
      const wheelR = Number(vehicle.children[0]?.userData.wheelRadius) || 0.32;
      // Tyre speed setting: 1× = 2.2 m/s showcase pace, 0 = stopped.
      const roll = 2.2 * bikeOptions.tyreSpeed;
      if (roll > 0) {
        vehicle.traverse((o) => {
          if (o.type === 'Group' && o.name.startsWith('wheel-')) o.rotation.x -= (roll * dt) / wheelR;
        });
        gridTex.offset.y += (roll * dt * gridTex.repeat.y) / 2.3;
        // Bullet-style exhaust puffs from the muffler while the preview rolls.
        if (bikeOptions.smoke) {
          const pos = new THREE.Vector3(0.26, 0.4, 0.98);
          vehicle.updateWorldMatrix(true, false);
          vehicle.localToWorld(pos);
          const back = new THREE.Vector3(0, 0, 1).transformDirection(vehicle.matrixWorld);
          fx.emitBikeSmoke(pos.x, pos.y, pos.z, back.x * roll, 0.28, back.z * roll,
            12 + 8 * bikeOptions.tyreSpeed, 0.65 + 0.25 * bikeOptions.tyreSpeed, dt);
        }
      }
    }
    fx.update(dt);
    if (riderSeat) riderSeat.place(body);
    body.update(dt, mode !== 'walk' || shownSpeed < 0.05 ? 0 : shownSpeed);
    renderer.render(scene, camera);
  };

  const pinchDist = () => { const [a, b] = [...pointers.values()]; return Math.abs((a ?? 0) - (b ?? 0)); };
  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, e.clientX + e.clientY);
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size === 2) { drag = null; pinch = { d: pinchDist(), zoom }; return; }
    drag = { x: e.clientX, yaw: baseYaw };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e.clientX + e.clientY);
    if (pinch && pointers.size === 2) { zoom = THREE.MathUtils.clamp(pinch.zoom + (pinchDist() - pinch.d) / 220, 0, 1); return; }
    if (!drag) return;
    baseYaw = drag.yaw + (e.clientX - drag.x) * 0.012;
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom - e.deltaY * 0.0016, 0, 1);
  }, { passive: false });
  canvas.addEventListener('dblclick', () => { zoom = zoom > 0.5 ? 0 : 1; });
  const endDrag = (e: PointerEvent) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; drag = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  void loadCharacters().then(() => { build(); }).catch(() => { /* keep the drawn figure */ });
  frame();
  raf = requestAnimationFrame(loop);

  return {
    element,
    set: (id, top, trousers) => {
      const archChanged = id !== wanted.id;
      wanted = { id, top, trousers };
      if (!body) return;
      // Instant dye on the body; the accessories (kurta, shawl, vest) are
      // coloured at build time, so rebuild once the picks settle.
      if (!archChanged) {
        body.setTint('top', top);
        body.setTint('trousers', trousers);
      }
      window.clearTimeout(rebuildTimer);
      rebuildTimer = window.setTimeout(build, archChanged ? 0 : 160);
    },
    setMode: applyMode,
    setBike: (next) => {
      bikeOptions.headlight = next.headlight;
      bikeOptions.smoke = next.smoke;
      bikeOptions.tyreSpeed = next.tyreSpeed;
      applyBikeOptions();
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(rebuildTimer);
      resizeObserver.disconnect();
      disposeVehicle();
      fx.dispose();
      if (body) { turntable.remove(body.root); body.dispose(); body = null; }
      floor.geometry.dispose(); floorMat.dispose(); gridTex.dispose(); fadeTex.dispose();
      shadow.geometry.dispose(); shadowMat.dispose(); shadowTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      element.remove();
    },
  };
}
